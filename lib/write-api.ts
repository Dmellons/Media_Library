// lib/write-api.ts — what POST /api/write/watchlist may ask for, and doing it.
//
// Jarvis can put a title in the queue and mark something watched, for the one
// person the read API is about. It cannot remove anything, change a rating or
// go back an episode. docs/read-api.md is the contract.
import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { CurrentUser } from "./auth";
import { ensureTitle, parseTitleKey, refreshIfStale } from "./catalog";
import { statusPatch, upsertEntry, watchedTo, watchNext } from "./entries";
import type { Kind } from "./labels";
import { canTrack, hasWatched } from "./progress";
import { findTitles, getTitle, showPosition } from "./queries";
import { KIND_WORDS, STATUS_WORDS } from "./read-api";
import { searchBoardShelf, searchEverything, searchReading } from "./search";
import { sameTitle, type WriteRequest } from "./write-request";

type Viewer = Pick<CurrentUser, "id" | "householdId">;
type Choice = { title: string; year: number | null; type: string; source: string; source_id: string };
export type WriteOutcome = { status: number; body: Record<string, unknown> };

const no = (status: number, error: string, choices?: Choice[]): WriteOutcome => ({ status, body: { error, ...(choices && { choices }) } });

/** How a title stands after the request, in the read API's words. */
async function done(user: Viewer, titleId: string, result: "queued" | "watched" | "unchanged"): Promise<WriteOutcome> {
    const title = (await getTitle(titleId))!;
    const [entry] = await db.select().from(schema.entries).where(and(eq(schema.entries.userId, user.id), eq(schema.entries.titleId, titleId))).limit(1);
    return {
        status: 200,
        body: {
            result,
            id: entry?.id ?? null,
            title: title.name,
            year: title.year,
            kind: KIND_WORDS[title.kind],
            path: `/title/${title.id}`,
            watch_status: entry?.status ? STATUS_WORDS[entry.status] : "in_library",
            last_watched: title.kind === "tv" && entry?.season && entry.episode ? { season: entry.season, episode: entry.episode } : null,
        },
    };
}

/** What the sources have for a name, in the kinds asked for. Null when a source could not be reached. */
async function lookUp(user: Viewer, name: string, kinds: Kind[]) {
    if (kinds.includes("board_game")) return searchBoardShelf(user, name, 10);
    if (kinds.includes("book") || kinds.includes("comic")) {
        const { results, failed } = await searchReading(user, name, 10, kinds.includes("book") ? "books" : "comics");
        return failed.length && !results.length ? null : results;
    }
    const { results, failed } = await searchEverything(user, name, kinds.includes("video_game") ? "games" : "screen");
    return failed.length && !results.length ? null : results.filter((r) => kinds.includes(r.kind));
}

async function queue(user: Viewer, request: Extract<WriteRequest, { action: "queue" }>): Promise<WriteOutcome> {
    let titleId: string;
    if ("key" in request) {
        const key = parseTitleKey(request.key.kind, request.key.source, request.key.sourceId);
        if (!key) return no(400, "source, source_id and type do not go together");
        titleId = await ensureTitle(key);
        // An id the source does not have, or that could not be read: there is no name to show for it.
        if (!(await getTitle(titleId))?.refreshedAt) return no(404, "That title could not be read from its source");
    } else {
        const found = await lookUp(user, request.title, request.kinds);
        if (!found) return no(502, "That could not be looked up just now");
        const pick = sameTitle(found, request.title, request.year);
        if (!pick) {
            if (found.length === 0) return no(404, "Nothing by that name was found");
            return no(409, "Which one? Ask again with one of these source, source_id and type", found.slice(0, 5).map((r) => ({ title: r.name, year: r.year, type: KIND_WORDS[r.kind], source: r.source, source_id: r.sourceId })));
        }
        titleId = await ensureTitle(pick, pick.name);
    }
    const [entry] = await db.select({ status: schema.entries.status }).from(schema.entries).where(and(eq(schema.entries.userId, user.id), eq(schema.entries.titleId, titleId))).limit(1);
    // Something under way, finished or given up on is not put back in the queue by a remark in passing.
    if (entry?.status) return done(user, titleId, "unchanged");
    await upsertEntry(user.id, titleId, { status: "queued" });
    return done(user, titleId, "queued");
}

async function watched(user: Viewer, request: Extract<WriteRequest, { action: "watched" }>): Promise<WriteOutcome> {
    let titleId: string | undefined;
    if (request.id) {
        const [entry] = await db.select({ titleId: schema.entries.titleId }).from(schema.entries).where(and(eq(schema.entries.userId, user.id), eq(schema.entries.id, request.id))).limit(1);
        titleId = entry?.titleId;
    } else {
        const found = await findTitles(user, request.title!, 10, request.kinds);
        const titles = (await Promise.all(found.map((f) => getTitle(f.id)))).filter((t) => t !== null);
        const pick = sameTitle(titles, request.title!, request.year);
        if (!pick && titles.length > 0) return no(409, "Which one? Ask again with its year or its exact title", titles.slice(0, 5).map((t) => ({ title: t.name, year: t.year, type: KIND_WORDS[t.kind], source: t.source, source_id: t.sourceId })));
        titleId = pick?.id;
    }
    let title = titleId ? await getTitle(titleId) : null;
    if (!title || (title.kind !== "movie" && title.kind !== "tv")) return no(404, "No film or show like that is in the library");
    // The episode counts and dates decide what is next, so they have to be recent.
    if (await refreshIfStale(title)) title = (await getTitle(title.id))!;

    if (title.kind === "movie") {
        const patch = await statusPatch(user.id, title.id, "finished");
        // Said twice, it was still watched once. A second viewing is recorded in the app.
        if (!patch.finishedAt) return done(user, title.id, "unchanged");
        await upsertEntry(user.id, title.id, patch);
        return done(user, title.id, "watched");
    }
    if (!request.at) return done(user, title.id, (await watchNext(user, title)) ? "watched" : "unchanged");
    const { season, episode } = request.at;
    if (!canTrack(season, episode, title.details.seasonEpisodes)) return no(400, "That show has no such episode");
    if (hasWatched(await showPosition(user, title.id), season, episode)) return done(user, title.id, "unchanged");
    await watchedTo(user, title, request.at);
    return done(user, title.id, "watched");
}

export const carryOut = (user: Viewer, request: WriteRequest): Promise<WriteOutcome> => (request.action === "queue" ? queue(user, request) : watched(user, request));
