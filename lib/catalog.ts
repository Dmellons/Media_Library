// lib/catalog.ts — keeps title rows and their availability in step with the
// sources (TMDB, IGDB, BoardGameGeek, Open Library, Metron, the Game Pass catalogue).
//
// Titles are created the first time anyone adds them, refreshed when a title
// page is opened with stale data, and refreshed in bulk by the daily job
// (app/api/jobs/refresh). Every availability difference a refresh finds is
// written to availability_events, which is what "Changes on your services"
// reads.
import "server-only";
import { after } from "next/server";
import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { GAME_PASS_TIERS, gamePassCatalogue, tiersFor } from "./gamepass";
import { BGG_BATCH, bggConfigured, boardGame, boardGamesByIds } from "./bgg";
import type { BoardGame } from "./bgg-parse";
import { isComplete, type SeasonSummary } from "./about";
import { gameDetails, type GameDetails } from "./igdb";
import { isReading, type Kind, type Source } from "./labels";
import { isFinishedAt, isOver, showProgress, type ShowFacts } from "./progress";
import { refreshLegoSets } from "./lego-sets";
import { issueDetails, metronConfigured } from "./metron";
import { rottenTomatoes } from "./omdb";
import { bookDetails } from "./openlibrary";
import { runPlexSync } from "./plex-sync";
import { tmdbDetails, tmdbEpisodes, tmdbProviderList, type ProviderRef, type RegionalAvailability } from "./tmdb";

export type TitleKey = { kind: Kind; source: Source; sourceId: string };

type AvailabilityType = (typeof schema.availabilityType.enumValues)[number];
type ProviderSource = (typeof schema.providerSource.enumValues)[number];
type Wanted = { region: string; providerId: string; type: AvailabilityType };

/** A title's data is re-read when it is older than this. */
export const STALE_HOURS = 24;
/** A board game hardly changes, and BoardGameGeek asks for few requests. */
const BOARD_GAME_STALE_HOURS = 7 * 24;
/** Nor does a book, and its sources allow few requests too. */
const READING_STALE_HOURS = 30 * 24;
/** Nor does a video game once it is out, and there are hundreds of them. Game Pass is checked every day whatever this says. */
const GAME_STALE_HOURS = 7 * 24;
/** Two reads a game at four a second: about a minute and a half. */
const GAMES_A_RUN = 150;
const staleHours = (kind: Kind) => (kind === "board_game" ? BOARD_GAME_STALE_HOURS : isReading(kind) ? READING_STALE_HOURS : kind === "video_game" ? GAME_STALE_HOURS : STALE_HOURS);

export function parseTitleKey(kind: unknown, source: unknown, sourceId: unknown): TitleKey | null {
    if (typeof sourceId !== "string") return null;
    if (source === "openlibrary") return (kind === "book" || kind === "comic") && /^OL\d{1,12}W$/.test(sourceId) ? { kind, source, sourceId } : null;
    if (!/^\d{1,12}$/.test(sourceId)) return null;
    if (source === "metron" && kind === "comic") return { kind, source, sourceId };
    if (source === "tmdb" && (kind === "movie" || kind === "tv")) return { kind, source, sourceId };
    if (source === "igdb" && kind === "video_game") return { kind, source, sourceId };
    if (source === "bgg" && kind === "board_game") return { kind, source, sourceId };
    return null;
}

/** Every region some household is in; availability is kept for each. */
export async function householdRegions(): Promise<string[]> {
    const rows = await db.selectDistinct({ region: schema.households.region }).from(schema.households);
    const regions = rows.map((r) => r.region).filter((r) => /^[A-Z]{2}$/.test(r));
    return regions.length ? regions : ["US"];
}

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

/**
 * PlayStation Plus tiers, so a household can say which it pays for. Nothing
 * fills in which games each tier includes yet: Sony publishes no catalogue
 * feed (see docs/plan.md).
 */
export const PS_PLUS_TIERS = [
    { sourceId: "essential", name: "PS Plus Essential" },
    { sourceId: "extra", name: "PS Plus Extra" },
    { sourceId: "premium", name: "PS Plus Premium" },
] as const;

/** Creates the game subscription rows (Game Pass and PS Plus tiers) if they are missing. */
export async function ensureGameSubscriptions(): Promise<void> {
    await gamePassProviderIds();
    await db
        .insert(schema.providers)
        .values(PS_PLUS_TIERS.map((t) => ({ source: "playstation" as const, sourceId: t.sourceId, name: t.name })))
        .onConflictDoNothing();
}

/** Finds or creates the provider rows for TMDB services, keeping names and logos current. */
async function tmdbProviderIds(refs: ProviderRef[]): Promise<Map<number, string>> {
    // Always in the same order: suggestions read several titles at once, and two
    // writes taking the same rows in different orders would deadlock.
    const unique = [...new Map(refs.map((r) => [r.tmdbId, r])).values()].sort((a, b) => a.tmdbId - b.tmdbId);
    const out = new Map<number, string>();
    if (unique.length === 0) return out;
    const rows = await db
        .insert(schema.providers)
        .values(unique.map((r) => ({ source: "tmdb" as const, sourceId: String(r.tmdbId), name: r.name, logoUrl: r.logoUrl })))
        .onConflictDoUpdate({
            target: [schema.providers.source, schema.providers.sourceId],
            set: { name: sql`excluded.name`, logoUrl: sql`excluded.logo_url` },
        })
        .returning({ id: schema.providers.id, sourceId: schema.providers.sourceId });
    for (const row of rows) out.set(Number(row.sourceId), row.id);
    return out;
}

/** The Game Pass tiers as provider rows, created on first use. */
export async function gamePassProviderIds(): Promise<Record<string, string>> {
    await db
        .insert(schema.providers)
        .values(GAME_PASS_TIERS.map((t) => ({ source: "xbox" as const, sourceId: t.sourceId, name: t.name })))
        .onConflictDoNothing();
    const rows = await db
        .select({ id: schema.providers.id, sourceId: schema.providers.sourceId })
        .from(schema.providers)
        .where(eq(schema.providers.source, "xbox"));
    return Object.fromEntries(rows.map((r) => [r.sourceId, r.id]));
}

/**
 * Adds a region's streaming services to the providers table so households can
 * pick the ones they pay for. Returns how many TMDB listed.
 */
export async function syncProviderList(region: string): Promise<number> {
    const list = await tmdbProviderList(region);
    await tmdbProviderIds(list);
    await ensureGameSubscriptions();
    return list.length;
}

// ---------------------------------------------------------------------------
// Availability
// ---------------------------------------------------------------------------

/**
 * Makes one title's availability rows, for one kind of provider, match
 * `wanted`. Differences are recorded as events unless `silent` (used the first
 * time a title is read, when everything would otherwise look newly added).
 */
async function syncAvailability(
    titleId: string,
    source: ProviderSource,
    regions: string[],
    wanted: Wanted[],
    silent: boolean,
): Promise<{ added: number; removed: number }> {
    const key = (w: Wanted) => `${w.region}|${w.providerId}|${w.type}`;
    const wantedByKey = new Map(wanted.filter((w) => regions.includes(w.region)).map((w) => [key(w), w]));

    return db.transaction(async (tx) => {
        const existing = await tx
            .select({ region: schema.availability.region, providerId: schema.availability.providerId, type: schema.availability.type })
            .from(schema.availability)
            .innerJoin(schema.providers, eq(schema.providers.id, schema.availability.providerId))
            .where(and(eq(schema.availability.titleId, titleId), eq(schema.providers.source, source), inArray(schema.availability.region, regions)));
        const existingKeys = new Set(existing.map(key));

        const added = [...wantedByKey.values()].filter((w) => !existingKeys.has(key(w)));
        const removed = existing.filter((e) => !wantedByKey.has(key(e)));

        for (const r of removed) {
            await tx
                .delete(schema.availability)
                .where(and(
                    eq(schema.availability.titleId, titleId),
                    eq(schema.availability.region, r.region),
                    eq(schema.availability.providerId, r.providerId),
                    eq(schema.availability.type, r.type),
                ));
        }
        if (added.length) await tx.insert(schema.availability).values(added.map((a) => ({ titleId, ...a })));
        if (existing.length > removed.length) {
            await tx
                .update(schema.availability)
                .set({ checkedAt: new Date() })
                .where(and(eq(schema.availability.titleId, titleId), inArray(schema.availability.region, regions)));
        }
        if (!silent) {
            const events = [
                ...added.map((a) => ({ titleId, ...a, change: "added" as const })),
                ...removed.map((r) => ({ titleId, ...r, change: "removed" as const })),
            ];
            if (events.length) await tx.insert(schema.availabilityEvents).values(events);
        }
        return { added: added.length, removed: removed.length };
    });
}

async function wantedFromTmdb(rows: RegionalAvailability[]): Promise<Wanted[]> {
    const ids = await tmdbProviderIds(rows.map((r) => r.provider));
    return rows.map((r) => ({ region: r.region, providerId: ids.get(r.provider.tmdbId)!, type: r.type }));
}

/** Sets a game's "included with Game Pass" rows from the catalogue, in every region that could be read. */
async function syncGamePassFor(titleId: string, name: string, regions: string[], silent: boolean): Promise<{ added: number; removed: number }> {
    const totals = { added: 0, removed: 0 };
    for (const region of regions) {
        const catalogue = await gamePassCatalogue(region);
        if (!catalogue) continue; // Unknown is not the same as removed.
        const providerIds = await gamePassProviderIds();
        const wanted = tiersFor(catalogue, name).map((tier) => ({ region, providerId: providerIds[tier], type: "included" as const }));
        const result = await syncAvailability(titleId, "xbox", [region], wanted, silent);
        totals.added += result.added;
        totals.removed += result.removed;
    }
    return totals;
}

// ---------------------------------------------------------------------------
// Titles
// ---------------------------------------------------------------------------

/** Makes a show's seasons match TMDB's, keeping the episodes already read. */
async function syncSeasons(titleId: string, seasons: SeasonSummary[]): Promise<void> {
    if (seasons.length === 0) return;
    await db.transaction(async (tx) => {
        await tx.delete(schema.seasons).where(and(eq(schema.seasons.titleId, titleId), notInArray(schema.seasons.number, seasons.map((s) => s.number))));
        await tx
            .insert(schema.seasons)
            .values(seasons.map((s) => ({ titleId, ...s })))
            .onConflictDoUpdate({
                target: [schema.seasons.titleId, schema.seasons.number],
                set: {
                    name: sql`excluded.name`,
                    overview: sql`excluded.overview`,
                    airDate: sql`excluded.air_date`,
                    posterUrl: sql`excluded.poster_url`,
                    episodeCount: sql`excluded.episode_count`,
                },
            });
    });
}

/** Writes what BoardGameGeek says about a game to its title row. */
async function saveBoardGame(titleId: string, { posterUrl, ...game }: BoardGame): Promise<void> {
    await db
        .update(schema.titles)
        .set({ ...game, ...(posterUrl && { posterUrl }), refreshedAt: new Date() })
        .where(eq(schema.titles.id, titleId));
}

type Reading = Pick<typeof schema.titles.$inferInsert, "name" | "year" | "releaseDate" | "overview" | "posterUrl" | "genres" | "details" | "about">;

/** Writes what Open Library or Metron says about a book or comic to its title row. A cover or description the source has lost is kept. */
async function saveReading(titleId: string, { name, year, releaseDate, overview, posterUrl, genres, details, about }: Reading): Promise<void> {
    await db
        .update(schema.titles)
        .set({ name, year, releaseDate, genres, details, about, ...(overview && { overview }), ...(posterUrl && { posterUrl }), refreshedAt: new Date() })
        .where(eq(schema.titles.id, titleId));
}

/** Once a show is over, finishes it for everyone who was up to date and waiting for more. */
async function finishEndedShow(titleId: string, show: ShowFacts): Promise<void> {
    if (!isOver(show.showStatus)) return;
    const watching = await db
        .select({ id: schema.entries.id, season: schema.entries.season, episode: schema.entries.episode, timesFinished: schema.entries.timesFinished })
        .from(schema.entries)
        .where(and(eq(schema.entries.titleId, titleId), eq(schema.entries.status, "in_progress")));
    for (const e of watching) {
        if (isFinishedAt(e, show)) await db.update(schema.entries).set({ status: "finished", finishedAt: new Date(), timesFinished: e.timesFinished + 1 }).where(eq(schema.entries.id, e.id));
    }
}

/** Reads the episodes of the seasons people are in the middle of, so Tonight knows which have aired. */
async function readCurrentSeasons(): Promise<void> {
    const watching = await db
        .selectDistinct({ id: schema.titles.id, source: schema.titles.source, sourceId: schema.titles.sourceId, details: schema.titles.details, season: schema.entries.season, episode: schema.entries.episode })
        .from(schema.entries)
        .innerJoin(schema.titles, eq(schema.titles.id, schema.entries.titleId))
        .where(and(eq(schema.titles.kind, "tv"), eq(schema.entries.status, "in_progress")));
    for (const show of watching) {
        const next = showProgress(show, show.details.seasonEpisodes)?.next;
        if (next) await seasonWithEpisodes(show, next.season);
    }
}

/** Re-reads a title from its source and brings its availability up to date. */
export async function refreshTitle(titleId: string): Promise<void> {
    const [title] = await db.select().from(schema.titles).where(eq(schema.titles.id, titleId)).limit(1);
    if (!title) return;
    const firstRead = title.refreshedAt === null;
    const regions = await householdRegions();

    if (title.source === "tmdb" && (title.kind === "movie" || title.kind === "tv")) {
        const d = await tmdbDetails(title.kind, title.sourceId, regions);
        // A score that cannot be read keeps its last value and is tried again tomorrow.
        const score = await rottenTomatoes(d.about.imdbId).catch((error) => {
            console.error(`Could not read the Rotten Tomatoes score of title ${titleId}:`, error);
            return title.about?.rottenTomatoes ?? null;
        });
        await db
            .update(schema.titles)
            .set({
                name: d.name,
                year: d.year,
                releaseDate: d.releaseDate,
                overview: d.overview,
                posterUrl: d.posterUrl ?? title.posterUrl,
                backdropUrl: d.backdropUrl ?? title.backdropUrl,
                genres: d.genres,
                runtimeMinutes: d.runtimeMinutes,
                details: { ...title.details, ...d.details },
                about: { ...d.about, rottenTomatoes: score },
                refreshedAt: new Date(),
            })
            .where(eq(schema.titles.id, titleId));
        if (title.kind === "tv") {
            await syncSeasons(titleId, d.seasons);
            await finishEndedShow(titleId, d.details);
        }
        await syncAvailability(titleId, "tmdb", regions, await wantedFromTmdb(d.availability), firstRead);
    } else if (title.source === "igdb") {
        const g = await gameDetails(title.sourceId);
        if (g) {
            await db
                .update(schema.titles)
                .set({
                    name: g.name,
                    year: g.year,
                    releaseDate: g.releaseDate,
                    overview: g.overview,
                    posterUrl: g.posterUrl ?? title.posterUrl,
                    genres: g.genres,
                    details: { ...title.details, platforms: g.platforms },
                    about: g.about ?? title.about,
                    refreshedAt: new Date(),
                })
                .where(eq(schema.titles.id, titleId));
        }
        // A game IGDB no longer has waits its week too, so it does not hold up the daily job.
        else await db.update(schema.titles).set({ refreshedAt: new Date() }).where(eq(schema.titles.id, titleId));
        await syncGamePassFor(titleId, g?.name ?? title.name, regions, firstRead);
    } else if (title.source === "bgg") {
        const game = await boardGame(title.sourceId);
        if (game) await saveBoardGame(titleId, game);
    } else if (title.source === "openlibrary") {
        const book = await bookDetails(title.sourceId);
        // The kind stays as it was saved: a person may have said it is a comic.
        if (book) await saveReading(titleId, { ...book, releaseDate: null });
    } else if (title.source === "metron") {
        const issue = await issueDetails(title.sourceId);
        if (issue) await saveReading(titleId, issue);
    }
}

const isStale = (readAt: Date | null, hours = STALE_HOURS) => !readAt || Date.now() - readAt.getTime() >= hours * 60 * 60 * 1000;

/**
 * Refreshes a title if its data is old, without ever failing the page that
 * asked. A title saved before its page showed something it now does is read
 * again whatever its age.
 */
export async function refreshIfStale(title: { id: string; kind: Kind; source: Source; refreshedAt: Date | null; about: schema.TitleAbout | null }): Promise<boolean> {
    const onScreen = title.kind === "movie" || title.kind === "tv";
    if (isComplete(title.about, onScreen, Boolean(process.env.OMDB_API_KEY)) && !isStale(title.refreshedAt, staleHours(title.kind))) return false;
    if (title.kind === "board_game" && !bggConfigured()) return false;
    if (title.source === "metron" && !metronConfigured()) return false;
    try {
        await refreshTitle(title.id);
        return true;
    } catch (error) {
        console.error(`Could not refresh title ${title.id}:`, error);
        return false;
    }
}

/** Titles being read again behind a page, so that opening one twice reads it once. */
const refreshing = new Set<string>();

/**
 * For a page about one title. Data that is only old is shown as it is and read
 * again once the page has been sent; a title with nothing to show yet is read
 * first. True when the row has changed.
 */
export async function refreshForPage(title: Parameters<typeof refreshIfStale>[0]): Promise<boolean> {
    if (!title.refreshedAt || !title.about) return refreshIfStale(title);
    after(async () => {
        if (refreshing.has(title.id)) return;
        refreshing.add(title.id);
        try {
            await refreshIfStale(title);
        } finally {
            refreshing.delete(title.id);
        }
    });
    return false;
}

const RETRY_MS = 60 * 60 * 1000;
/** When each title was last asked for by readDetailsLater(), so a title TMDB cannot give is not asked for on every visit. */
const asked = new Map<string, number>();

/**
 * Reads the artwork and details of titles that have only a name so far, once
 * the page has been sent. A title new to Plex is one until the daily job reaches it.
 */
export function readDetailsLater(titles: Parameters<typeof refreshIfStale>[0][]): void {
    const waiting = titles.filter((t) => !t.refreshedAt && Date.now() - (asked.get(t.id) ?? 0) > RETRY_MS);
    if (waiting.length === 0) return;
    for (const t of waiting) asked.set(t.id, Date.now());
    after(async () => {
        await Promise.all(Array.from({ length: 3 }, async () => {
            for (let t = waiting.shift(); t; t = waiting.shift()) if (await refreshIfStale(t)) asked.delete(t.id);
        }));
    });
}

/**
 * One season of a show with its episodes, reading them from TMDB if they have
 * not been read today. If TMDB cannot be reached, whatever was read last is
 * returned. Null when the show has no such season.
 */
export async function seasonWithEpisodes(title: { id: string; source: string; sourceId: string }, number: number) {
    const where = and(eq(schema.seasons.titleId, title.id), eq(schema.seasons.number, number));
    const [season] = await db.select().from(schema.seasons).where(where).limit(1);
    if (!season || title.source !== "tmdb" || !isStale(season.episodesReadAt)) return season ?? null;
    try {
        const episodes = await tmdbEpisodes(title.sourceId, number);
        const read = { episodes, episodesReadAt: new Date() };
        await db.update(schema.seasons).set(read).where(where);
        return { ...season, ...read };
    } catch (error) {
        console.error(`Could not read season ${number} of title ${title.id}:`, error);
        return season;
    }
}

/** The id of the title row for something at a source, creating and filling it if it is new. */
export async function ensureTitle(key: TitleKey, fallbackName = "Untitled"): Promise<string> {
    const where = and(eq(schema.titles.source, key.source), eq(schema.titles.kind, key.kind), eq(schema.titles.sourceId, key.sourceId));
    const [existing] = await db.select({ id: schema.titles.id, kind: schema.titles.kind, source: schema.titles.source, refreshedAt: schema.titles.refreshedAt, about: schema.titles.about }).from(schema.titles).where(where).limit(1);
    if (existing) {
        // A title that came from Plex has only a name and year until somebody wants it.
        if (!existing.refreshedAt) await refreshIfStale(existing);
        return existing.id;
    }

    await db.insert(schema.titles).values({ ...key, name: fallbackName }).onConflictDoNothing();
    const [created] = await db.select({ id: schema.titles.id, kind: schema.titles.kind, source: schema.titles.source, refreshedAt: schema.titles.refreshedAt, about: schema.titles.about }).from(schema.titles).where(where).limit(1);
    // If the source cannot be reached the row keeps the name it was added
    // under, and fills in the next time it is opened or the daily job runs.
    await refreshIfStale(created);
    return created.id;
}

/**
 * Creates the title rows for many games at once from what a list needs, and
 * says which Game Pass tiers have them. `refreshedAt` stays empty, so each
 * game's full page is read the first time somebody opens it, instead of two
 * reads a game while an import waits. Returns title ids by IGDB id.
 */
export async function ensureGames(games: GameDetails[]): Promise<Map<string, string>> {
    if (games.length === 0) return new Map();
    const created = await db
        .insert(schema.titles)
        .values(games.map(({ platforms, ...g }) => ({ ...g, kind: "video_game" as const, source: "igdb" as const, details: { platforms } })))
        .onConflictDoNothing()
        .returning({ id: schema.titles.id, name: schema.titles.name });
    if (created.length) {
        for (const region of await householdRegions()) {
            // Read once here: with the catalogue unreachable, each game would try it again.
            if (!(await gamePassCatalogue(region))) continue;
            for (const title of created) await syncGamePassFor(title.id, title.name, [region], true);
        }
    }
    const rows = await db
        .select({ id: schema.titles.id, sourceId: schema.titles.sourceId })
        .from(schema.titles)
        .where(and(eq(schema.titles.source, "igdb"), eq(schema.titles.kind, "video_game"), inArray(schema.titles.sourceId, games.map((g) => g.sourceId))));
    return new Map(rows.map((r) => [r.sourceId, r.id]));
}

// ---------------------------------------------------------------------------
// The daily job
// ---------------------------------------------------------------------------

export type RefreshReport = {
    /** When it started, and how long it took. */
    at: string;
    seconds: number;
    titlesRefreshed: number;
    gamesRefreshed: number;
    titlesFailed: number;
    gamePass: { checked: number; added: number; removed: number } | "unavailable";
    providersListed: number | "unavailable";
    boardGamesRefreshed: number | "unavailable";
    /** How many Lego sets the list had, when this run read it again. */
    legoSets: number | "recent" | "unavailable";
    plex: Awaited<ReturnType<typeof runPlexSync>>;
};

/**
 * Re-reads the board games somebody tracks or owns that are a week old, 20 to
 * a request. BoardGameGeek suggests five seconds between requests.
 */
async function refreshBoardGames(limit: number): Promise<number> {
    const due = await db
        .select({ id: schema.titles.id, sourceId: schema.titles.sourceId })
        .from(schema.titles)
        .where(and(
            eq(schema.titles.source, "bgg"),
            sql`(${schema.titles.refreshedAt} is null or ${schema.titles.refreshedAt} < now() - make_interval(hours => ${BOARD_GAME_STALE_HOURS - 4}))`,
            sql`(exists (select 1 from ${schema.entries} where ${schema.entries.titleId} = ${schema.titles.id})
              or exists (select 1 from ${schema.copies} where ${schema.copies.titleId} = ${schema.titles.id}))`,
        ))
        .orderBy(sql`${schema.titles.refreshedAt} asc nulls first`)
        .limit(limit);
    let refreshed = 0;
    for (let i = 0; i < due.length; i += BGG_BATCH) {
        if (i) await new Promise((resolve) => setTimeout(resolve, 5000));
        const batch = due.slice(i, i + BGG_BATCH);
        const games = new Map((await boardGamesByIds(batch.map((t) => t.sourceId))).map((g) => [g.sourceId, g]));
        for (const { id, sourceId } of batch) {
            const game = games.get(sourceId);
            if (!game) continue;
            await saveBoardGame(id, game);
            refreshed++;
        }
    }
    return refreshed;
}

/**
 * Syncs Plex, then refreshes the titles somebody tracks or owns, the ones only
 * on Plex, and the whole Game Pass catalogue. `limit` bounds the TMDB and IGDB calls in one run.
 */
export async function runDailyRefresh(limit = 400): Promise<RefreshReport> {
    const regions = await householdRegions();
    const report: RefreshReport = { at: new Date().toISOString(), seconds: 0, titlesRefreshed: 0, gamesRefreshed: 0, titlesFailed: 0, gamePass: "unavailable", providersListed: "unavailable", boardGamesRefreshed: "unavailable", legoSets: "unavailable", plex: await runPlexSync() };

    try {
        let listed = 0;
        for (const region of regions) listed += await syncProviderList(region);
        report.providersListed = listed;
    } catch (error) {
        console.error("Could not list streaming services:", error);
    }

    // Movies and shows that someone tracks, owns or has on Plex.
    const wanted = sql`(exists (select 1 from ${schema.entries} where ${schema.entries.titleId} = ${schema.titles.id})
              or exists (select 1 from ${schema.copies} where ${schema.copies.titleId} = ${schema.titles.id}))`;
    const due = await db
        .select({ id: schema.titles.id })
        .from(schema.titles)
        .where(and(
            eq(schema.titles.source, "tmdb"),
            sql`(${schema.titles.refreshedAt} is null or ${schema.titles.refreshedAt} < now() - interval '20 hours')`,
            sql`(${wanted} or exists (select 1 from ${schema.plexItems} where ${schema.plexItems.titleId} = ${schema.titles.id}))`,
        ))
        // A Plex library is thousands of titles, so what people track comes first and
        // the rest of the run works through the ones that are only on Plex, the newest there first.
        .orderBy(
            sql`${wanted} desc`,
            sql`${schema.titles.refreshedAt} asc nulls first`,
            sql`(select max(${schema.plexItems.addedAt}) from ${schema.plexItems} where ${schema.plexItems.titleId} = ${schema.titles.id}) desc nulls last`,
        )
        .limit(limit);
    for (const { id } of due) {
        try {
            await refreshTitle(id);
            report.titlesRefreshed++;
        } catch (error) {
            report.titlesFailed++;
            console.error(`Could not refresh title ${id}:`, error);
        }
        // TMDB allows far more than this; there is no reason to hurry.
        await new Promise((resolve) => setTimeout(resolve, 60));
    }

    await readCurrentSeasons();

    const games = await db
        .select({ id: schema.titles.id })
        .from(schema.titles)
        .where(and(eq(schema.titles.source, "igdb"), wanted, sql`(${schema.titles.refreshedAt} is null or ${schema.titles.refreshedAt} < now() - make_interval(hours => ${GAME_STALE_HOURS}))`))
        .orderBy(sql`${schema.titles.refreshedAt} asc nulls first`)
        .limit(Math.min(limit, GAMES_A_RUN));
    for (const { id } of games) {
        try {
            await refreshTitle(id);
            report.gamesRefreshed++;
        } catch (error) {
            report.titlesFailed++;
            console.error(`Could not refresh game ${id}:`, error);
        }
    }

    // Game Pass: one catalogue read covers every game, so check them all.
    const catalogues = await Promise.all(regions.map((region) => gamePassCatalogue(region, { fresh: true })));
    if (catalogues.some(Boolean)) {
        const games = await db
            .select({ id: schema.titles.id, name: schema.titles.name, refreshedAt: schema.titles.refreshedAt })
            .from(schema.titles)
            .where(eq(schema.titles.kind, "video_game"))
            .orderBy(asc(schema.titles.name));
        // The first run has nothing to compare against, so it records no changes.
        const [{ any }] = await db
            .select({ any: sql<boolean>`exists (select 1 from ${schema.availability} a join ${schema.providers} p on p.id = a.provider_id where p.source = 'xbox')` })
            .from(sql`(select 1) as one`);
        const totals = { checked: games.length, added: 0, removed: 0 };
        for (const game of games) {
            const result = await syncGamePassFor(game.id, game.name, regions, !any);
            totals.added += result.added;
            totals.removed += result.removed;
        }
        report.gamePass = totals;
    }

    if (bggConfigured()) {
        try {
            report.boardGamesRefreshed = await refreshBoardGames(200);
        } catch (error) {
            console.error("Could not refresh board games:", error);
        }
    }

    try {
        report.legoSets = (await refreshLegoSets()) ?? "recent";
    } catch (error) {
        console.error("Could not read the list of Lego sets:", error);
    }

    // Sessions that have run out are no use to anyone.
    await db.delete(schema.sessions).where(sql`${schema.sessions.expiresAt} < now()`);

    report.seconds = Math.round((Date.now() - Date.parse(report.at)) / 1000);
    return report;
}
