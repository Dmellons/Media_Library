// lib/suggest.ts — suggestions for one person, two ways:
//
//   - For you: what TMDB and IGDB call similar to the titles they like best
//     (lib/taste.ts does the ranking). Only title ids are sent out.
//   - Asked for: a request in words, answered by the household's own AI server
//     (lib/ai.ts). Each answer is looked up, and one that does not exist is dropped.
//
// Both are saved to `suggestions`. One press of a button saves one batch: its
// rows are a millisecond apart, best first, which is how a batch is read back.
import "server-only";
import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { askModel } from "./ai";
import type { CurrentUser } from "./auth";
import { candidatesFor } from "./barcode-lookup";
import { ensureTitle, refreshIfStale } from "./catalog";
import { gamePassCatalogue, tiersFor } from "./gamepass";
import { similarGames } from "./igdb";
import type { Kind, Source } from "./labels";
import { availableNow, getHousehold, getTitle, knownTitles, whereFor, type Where } from "./queries";
import { chooseSeeds, keyOf, matchPick, parseAiAnswer, pickMixed, rankSimilar, reasonFor, SUGGEST_FORMAT, weightOf, type Seed, type Similar, type TasteTitle } from "./taste";
import { tmdbAvailability, tmdbSimilar } from "./tmdb";

type Viewer = Pick<CurrentUser, "id" | "householdId">;
type NewSuggestion = { kind: Kind; source: Source; sourceId: string; name: string; reason: string | null };

const BATCH = 18;
/** How many of the best ranked are checked for being on the household's services. */
const CHECKED = 36;
const ASKED = 8;
/** A batch is replaced when it is this old. */
const STALE_DAYS = 7;
/** A title shown and ignored waits this long before it can come up again. */
const REST_DAYS = 30;

// ---------------------------------------------------------------------------
// What the person likes
// ---------------------------------------------------------------------------

const tasteColumns = {
    kind: schema.titles.kind,
    source: schema.titles.source,
    sourceId: schema.titles.sourceId,
    name: schema.titles.name,
    genres: schema.titles.genres,
};

/** Their library and their feedback, and the titles that must not be suggested. */
async function readTaste(userId: string) {
    const [library, given] = await Promise.all([
        db
            .select({ ...tasteColumns, status: schema.entries.status, rating: schema.entries.rating, isFavorite: schema.entries.isFavorite })
            .from(schema.entries)
            .innerJoin(schema.titles, eq(schema.titles.id, schema.entries.titleId))
            .where(eq(schema.entries.userId, userId)),
        db
            .selectDistinctOn([schema.titles.id], { ...tasteColumns, feedback: schema.suggestions.feedback })
            .from(schema.suggestions)
            .innerJoin(schema.titles, eq(schema.titles.id, schema.suggestions.titleId))
            .where(and(eq(schema.suggestions.userId, userId), inArray(schema.suggestions.feedback, ["seen_it", "not_interested", "more_like_this"])))
            .orderBy(schema.titles.id, desc(schema.suggestions.createdAt)),
    ]);
    const owned = new Set(library.map(keyOf));
    const taste: TasteTitle[] = [...library];
    for (const { feedback, ...title } of given) {
        // Once it is in the library, what they think of it there counts instead.
        if (!owned.has(keyOf(title)) && (feedback === "more_like_this" || feedback === "not_interested")) taste.push({ ...title, feedback });
    }
    return { taste, never: new Set([...owned, ...given.map(keyOf)]) };
}

// ---------------------------------------------------------------------------
// Saving a batch
// ---------------------------------------------------------------------------

/** Runs `work` over `items`, a few at a time, keeping their order. */
async function inTurn<T, R>(items: T[], width: number, work: (item: T) => Promise<R>): Promise<R[]> {
    const out: R[] = [];
    for (let i = 0; i < items.length; i += width) out.push(...(await Promise.all(items.slice(i, i + width).map(work))));
    return out;
}

async function saveBatch(userId: string, picks: NewSuggestion[], prompt: string | null): Promise<number> {
    if (picks.length === 0) return 0;
    // Each new title is read in full now, so its card can say where it is.
    // IGDB takes four requests a second and a game needs two, so games go singly.
    const ids = new Map<string, string>();
    const read = async (p: NewSuggestion) => {
        const id = await ensureTitle(p, p.name);
        ids.set(keyOf(p), id);
        // A title already here may be only a name (from Plex, say) or out of date.
        const title = await getTitle(id);
        if (title) await refreshIfStale(title);
    };
    await Promise.all([
        inTurn(picks.filter((p) => p.source === "tmdb"), 4, read),
        // The others allow few requests as well, and wait in lines of their own.
        ...(["igdb", "bgg", "openlibrary", "metron"] as const).map((source) => inTurn(picks.filter((p) => p.source === source), 1, read)),
    ]);
    const now = Date.now();
    await db.insert(schema.suggestions).values(
        picks.map((p, i) => ({ userId, titleId: ids.get(keyOf(p))!, prompt, reason: p.reason, createdAt: new Date(now - i) })),
    );
    return picks.length;
}

// ---------------------------------------------------------------------------
// For you
// ---------------------------------------------------------------------------

/** `no_taste`: nothing to go on. `nothing_new`: looked and found nothing. `unreachable`: no source answered. */
export type Outcome = "saved" | "no_taste" | "nothing_new" | "unreachable";

async function findSimilar(seeds: Seed[]) {
    let failures = 0;
    const failed = (what: string) => (error: unknown) => {
        failures++;
        console.error(`Could not read titles similar to ${what}:`, error);
        return null;
    };
    const games = seeds.filter((s) => s.source === "igdb");
    const [screen, bySeed] = await Promise.all([
        Promise.all(
            seeds
                .filter((s) => s.source === "tmdb")
                .map(async (seed) => ({ seed, similar: (await tmdbSimilar(seed.kind as "movie" | "tv", seed.sourceId).catch(failed(`TMDB ${seed.sourceId}`))) ?? [] })),
        ),
        games.length ? similarGames(games.map((s) => s.sourceId)).catch(failed("games")) : null,
    ]);
    const found = [...screen, ...games.map((seed) => ({ seed, similar: bySeed?.get(seed.sourceId) ?? [] }))];
    return { found, unreachable: failures > 0 && found.every((f) => f.similar.length === 0) };
}

/** Which candidates the household could start now: on its services, shelf or Plex. */
async function startable(viewer: Viewer, candidates: Similar[]): Promise<Set<string>> {
    const household = await getHousehold(viewer.householdId);
    const [mine, known] = await Promise.all([
        db
            .select({ source: schema.providers.source, sourceId: schema.providers.sourceId })
            .from(schema.householdServices)
            .innerJoin(schema.providers, eq(schema.providers.id, schema.householdServices.providerId))
            .where(eq(schema.householdServices.householdId, viewer.householdId)),
        knownTitles(viewer, candidates),
    ]);
    const has = (source: string, id: string) => mine.some((m) => m.source === source && m.sourceId === id);
    const catalogue = mine.some((m) => m.source === "xbox") && candidates.some((c) => c.kind === "video_game") ? await gamePassCatalogue(household.region) : null;

    const out = new Set<string>();
    await inTurn(candidates, 12, async (c) => {
        const hit = known.get(keyOf(c));
        let yes = hit ? availableNow(hit.where) : false;
        if (!yes && c.kind === "video_game") yes = catalogue !== null && tiersFor(catalogue, c.name).some((tier) => has("xbox", tier));
        else if (!yes && !hit && c.kind !== "video_game") {
            const rows = await tmdbAvailability(c.kind, c.sourceId, household.region).catch(() => []);
            yes = rows.some((r) => ["stream", "free", "ads"].includes(r.type) && has("tmdb", String(r.provider.tmdbId)));
        }
        if (yes) out.add(keyOf(c));
    });
    return out;
}

async function generate(viewer: Viewer): Promise<Outcome> {
    const { taste, never } = await readTaste(viewer.id);
    const seeds = chooseSeeds(taste);
    if (seeds.length === 0) return "no_taste";

    const [{ found, unreachable }, recent] = await Promise.all([
        findSimilar(seeds),
        db
            .select({ kind: schema.titles.kind, source: schema.titles.source, sourceId: schema.titles.sourceId })
            .from(schema.suggestions)
            .innerJoin(schema.titles, eq(schema.titles.id, schema.suggestions.titleId))
            .where(and(eq(schema.suggestions.userId, viewer.id), gt(schema.suggestions.createdAt, sql`now() - make_interval(days => ${REST_DAYS})`))),
    ]);
    if (unreachable) return "unreachable";

    const ranked = rankSimilar(found, taste, new Set([...never, ...recent.map(keyOf)]), new Date().toISOString().slice(0, 10));
    const best = pickMixed(ranked, CHECKED, 6);
    const now = await startable(viewer, best);
    // Something they can start tonight beats a slightly closer match they would have to pay for.
    const picks = pickMixed(best.map((r) => ({ ...r, value: r.value + (now.has(keyOf(r)) ? 0.5 : 0) })).sort((a, b) => b.value - a.value), BATCH);
    const saved = await saveBatch(viewer.id, picks.map((p) => ({ ...p, reason: reasonFor(p.seeds) })), null);
    return saved ? "saved" : "nothing_new";
}

// Two tabs, or a page and a press, share one run.
const running = new Map<string, Promise<Outcome>>();

export function makeSuggestions(viewer: Viewer): Promise<Outcome> {
    const going = running.get(viewer.id);
    if (going) return going;
    const run = generate(viewer).finally(() => running.delete(viewer.id));
    running.set(viewer.id, run);
    return run;
}

// ---------------------------------------------------------------------------
// Asked for
// ---------------------------------------------------------------------------

function systemPrompt(taste: TasteTitle[]): string {
    const liked = taste.filter((t) => weightOf(t) > 0).sort((a, b) => weightOf(b) - weightOf(a));
    const disliked = taste.filter((t) => weightOf(t) < 0);
    const list = (titles: TasteTitle[], most: number) =>
        titles.slice(0, most).map((t) => `"${t.name}"${t.rating ? ` (${t.rating}/10)` : ""}`).join(", ") || "nothing yet";
    return `You suggest movies, TV shows, video games, board games, books and comics to one person. Answer their request, using their taste to choose between things that fit it.

Their taste, strongest first: ${list(liked, 30)}
Did not like: ${list(disliked, 20)}
Already in their library, so never suggest these: ${list(taste, 250)}

Only suggest real, released titles. Give the exact title and year. If the request names or implies a kind, suggest only that kind. If it does not, suggest movies, shows and video games.
Write each reason to them as "you", in one plain sentence of at most 20 words, saying how it fits the request.

Answer with JSON only, in this form, with 12 suggestions, best first:
{"suggestions": [{"title": "Exact title", "type": "movie" | "tv" | "game" | "board_game" | "book" | "comic", "year": 1999, "reason": "One sentence."}]}`;
}

/** Answers a request in words and saves what it finds under that request. Throws when the AI server cannot answer. */
export async function askForSuggestions(viewer: Viewer, prompt: string): Promise<"saved" | "nothing_new"> {
    const { taste, never } = await readTaste(viewer.id);
    const answer = parseAiAnswer(await askModel(systemPrompt(taste), prompt, { format: SUGGEST_FORMAT }));
    if (!answer) throw new Error("The AI server's answer could not be read");

    const wanted = answer.slice(0, 12);
    const lookUp = async (pick: (typeof wanted)[number]) => {
        try {
            const hint = pick.kind === "movie" || pick.kind === "tv" ? "screen" : pick.kind;
            const { candidates: results, failed } = await candidatesFor(pick.name, hint);
            if (failed) return [];
            const match = matchPick(pick, results);
            return match ? [{ kind: match.kind, source: match.source, sourceId: match.sourceId, name: match.name, reason: pick.reason }] : [];
        } catch (error) {
            console.error("Could not look up a suggested title:", error);
            return [];
        }
    };
    const matched = (await inTurn(wanted, 3, lookUp)).flat();
    const fresh = [...new Map(matched.map((m) => [keyOf(m), m])).values()].filter((m) => !never.has(keyOf(m))).slice(0, ASKED);
    return (await saveBatch(viewer.id, fresh, prompt)) ? "saved" : "nothing_new";
}

// ---------------------------------------------------------------------------
// Reading them back
// ---------------------------------------------------------------------------

/** When looking last found nothing new for a person, so that opening the page does not look again every time. */
const cameUpEmpty = new Map<string, number>();
const RETRY_MS = 60 * 60 * 1000;

export type SuggestionCard = {
    titleId: string;
    kind: Kind;
    name: string;
    year: number | null;
    posterUrl: string | null;
    runtimeMinutes: number | null;
    details: schema.TitleDetails;
    reason: string | null;
    moreLikeThis: boolean;
    where: Where;
};

/** The newest batch, for a request or (with null) for them in general, without what they have dealt with. */
export async function latestBatch(viewer: Viewer, prompt: string | null): Promise<{ cards: SuggestionCard[]; madeAt: Date | null }> {
    const s = schema.suggestions;
    const batch = and(eq(s.userId, viewer.id), prompt === null ? isNull(s.prompt) : eq(s.prompt, prompt));
    const [newest] = await db.select({ at: s.createdAt }).from(s).where(batch).orderBy(desc(s.createdAt)).limit(1);
    if (!newest) return { cards: [], madeAt: null };
    const rows = await db
        .select({
            titleId: schema.titles.id,
            kind: schema.titles.kind,
            name: schema.titles.name,
            year: schema.titles.year,
            posterUrl: schema.titles.posterUrl,
            runtimeMinutes: schema.titles.runtimeMinutes,
            details: schema.titles.details,
            reason: s.reason,
            feedback: s.feedback,
        })
        .from(s)
        .innerJoin(schema.titles, eq(schema.titles.id, s.titleId))
        .leftJoin(schema.entries, and(eq(schema.entries.titleId, s.titleId), eq(schema.entries.userId, viewer.id)))
        .where(and(batch, gt(s.createdAt, new Date(newest.at.getTime() - 500)), inArray(s.feedback, ["none", "more_like_this"]), isNull(schema.entries.id)))
        .orderBy(desc(s.createdAt));
    const where = await whereFor(viewer, rows.map((r) => r.titleId));
    return {
        madeAt: newest.at,
        cards: rows.map(({ feedback, ...r }) => ({
            ...r,
            moreLikeThis: feedback === "more_like_this",
            where: where.get(r.titleId) ?? { services: [], copies: [], onPlex: false },
        })),
    };
}

/** The suggestions to show, making a batch first when there is none, it is old, or it has been worked through. */
export async function suggestionsFor(viewer: Viewer): Promise<{ cards: SuggestionCard[]; outcome: Outcome }> {
    const current = await latestBatch(viewer, null);
    const old = !current.madeAt || Date.now() - current.madeAt.getTime() > STALE_DAYS * 24 * 60 * 60 * 1000;
    if (current.cards.length > 0 && !old) return { cards: current.cards, outcome: "saved" };
    if (Date.now() - (cameUpEmpty.get(viewer.id) ?? 0) < RETRY_MS) return { cards: current.cards, outcome: "nothing_new" };
    const outcome = await makeSuggestions(viewer).catch((error): Outcome => {
        console.error("Could not make suggestions:", error);
        return "unreachable";
    });
    if (outcome === "nothing_new") cameUpEmpty.set(viewer.id, Date.now());
    return { cards: outcome === "saved" ? (await latestBatch(viewer, null)).cards : current.cards, outcome };
}

/** The title they turned down in the last few minutes, so a slip of the thumb can be undone. */
export async function lastTurnedDown(viewer: Viewer): Promise<{ titleId: string; name: string } | null> {
    const [row] = await db
        .select({ titleId: schema.titles.id, name: schema.titles.name })
        .from(schema.suggestions)
        .innerJoin(schema.titles, eq(schema.titles.id, schema.suggestions.titleId))
        .where(and(
            eq(schema.suggestions.userId, viewer.id),
            eq(schema.suggestions.feedback, "not_interested"),
            gt(schema.suggestions.feedbackAt, sql`now() - interval '10 minutes'`),
        ))
        .orderBy(desc(schema.suggestions.feedbackAt))
        .limit(1);
    return row ?? null;
}
