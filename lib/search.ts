// lib/search.ts — one search across TMDB and IGDB, and others of BoardGameGeek and
// of Open Library and Metron (slower, so the page shows it when it arrives), with what the household
// already has laid over the results.
import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { CurrentUser } from "./auth";
import { searchBoardGames } from "./bgg";
import { gamePassProviderIds } from "./catalog";
import { GAME_PASS_TIERS, gamePassCatalogue, tiersFor } from "./gamepass";
import { searchGames } from "./igdb";
import { metronConfigured, searchIssues } from "./metron";
import { readIssueQuery } from "./metron-parse";
import { searchBooks } from "./openlibrary";
import { playersLabel, playTimeLabel, type Kind, type Source, type Status } from "./labels";
import { getHousehold, knownTitles, PLEX_SERVICE, subscriptionServices, type CopyBadge, type ServiceBadge } from "./queries";
import { searchTmdb, tmdbAvailability } from "./tmdb";

export type SearchResult = {
    kind: Kind;
    source: Source;
    sourceId: string;
    name: string;
    year: number | null;
    posterUrl: string | null;
    /** Set when the title is already in the app. */
    titleId: string | null;
    /** True when it is in this person's library, whatever its status. */
    tracked: boolean;
    status: Status | null;
    copies: CopyBadge[];
    onPlex: boolean;
    services: ServiceBadge[];
    /** What tells it from others: "2–4 players · 1h 30m", or a book's author. */
    note?: string;
};

export type SearchOutcome = { results: SearchResult[]; failed: ("movies and shows" | "video games")[] };

/** Which part of Discover's search to make. */
export type SearchPart = "screen" | "games" | "board" | "books" | "comics";

const SUBSCRIPTION = new Set(["stream", "free", "ads"]);

export async function searchEverything(user: Pick<CurrentUser, "id" | "householdId">, query: string, only?: SearchPart): Promise<SearchOutcome> {
    const household = await getHousehold(user.householdId);
    const failed: SearchOutcome["failed"] = [];
    const [screen, games] = await Promise.all([
        (only && only !== "screen" ? Promise.resolve([]) : searchTmdb(query)).catch((error) => {
            console.error("TMDB search failed:", error);
            failed.push("movies and shows");
            return [];
        }),
        (only && only !== "games" ? Promise.resolve([]) : searchGames(query)).catch((error) => {
            console.error("IGDB search failed:", error);
            failed.push("video games");
            return [];
        }),
    ]);

    const base: SearchResult[] = [
        ...screen.map((r) => ({ kind: r.kind as Kind, source: "tmdb" as const, sourceId: r.sourceId, name: r.name, year: r.year, posterUrl: r.posterUrl })),
        ...games.map((g) => ({ kind: "video_game" as const, source: "igdb" as const, sourceId: g.sourceId, name: g.name, year: g.year, posterUrl: g.posterUrl })),
    ].map((r) => ({ ...r, titleId: null, tracked: false, status: null, copies: [], onPlex: false, services: [] }));

    const known = await knownTitles(user, base);
    // The household's services by their id at the source, to mark live lookups as "yours".
    const mine = await db
        .select({ source: schema.providers.source, sourceId: schema.providers.sourceId })
        .from(schema.householdServices)
        .innerJoin(schema.providers, eq(schema.providers.id, schema.householdServices.providerId))
        .where(and(eq(schema.householdServices.householdId, user.householdId)));
    const isMine = (source: string, sourceId: string) => mine.some((m) => m.source === source && m.sourceId === sourceId);

    const needsCatalogue = base.some((r) => r.kind === "video_game" && !known.has(`${r.source}:${r.kind}:${r.sourceId}`));
    const catalogue = needsCatalogue ? await gamePassCatalogue(household.region) : null;
    const gamePassIds = catalogue ? await gamePassProviderIds() : {};

    const results = await Promise.all(
        base.map(async (found): Promise<SearchResult> => {
            let r = found;
            const hit = known.get(`${r.source}:${r.kind}:${r.sourceId}`);
            if (hit) {
                r = { ...r, titleId: hit.id, tracked: hit.tracked, status: hit.status, copies: hit.where.copies, onPlex: hit.where.onPlex, services: subscriptionServices(hit.where) };
                if (hit.refreshedAt) return r;
            }
            // New to the app, or saved from Plex and never read: ask the source where it is right now.
            if (r.source === "tmdb" && (r.kind === "movie" || r.kind === "tv")) {
                const rows = await tmdbAvailability(r.kind, r.sourceId, household.region).catch(() => []);
                const services = new Map<number, ServiceBadge>();
                for (const row of rows) {
                    if (!SUBSCRIPTION.has(row.type) || services.has(row.provider.tmdbId)) continue;
                    services.set(row.provider.tmdbId, {
                        providerId: `tmdb:${row.provider.tmdbId}`,
                        name: row.provider.name,
                        logoUrl: row.provider.logoUrl,
                        type: row.type,
                        mine: isMine("tmdb", String(row.provider.tmdbId)),
                    });
                }
                const listed = [...services.values()].sort((a, b) => Number(b.mine) - Number(a.mine));
                return { ...r, services: r.onPlex ? [PLEX_SERVICE, ...listed] : listed };
            }
            if (r.kind === "video_game" && catalogue) {
                const services = tiersFor(catalogue, r.name).map((tier) => ({
                    providerId: gamePassIds[tier] ?? `xbox:${tier}`,
                    name: GAME_PASS_TIERS.find((t) => t.sourceId === tier)!.name,
                    logoUrl: null,
                    type: "included" as const,
                    mine: isMine("xbox", tier),
                }));
                return { ...r, services: services.sort((a, b) => Number(b.mine) - Number(a.mine)) };
            }
            return r;
        }),
    );
    return { results, failed };
}

/** Board games matching a name, or null when BoardGameGeek could not be reached. */
export async function searchBoardShelf(user: Pick<CurrentUser, "id" | "householdId">, query: string, most: number): Promise<SearchResult[] | null> {
    let games;
    try {
        games = (await searchBoardGames(query)).slice(0, most);
    } catch (error) {
        console.error("BoardGameGeek search failed:", error);
        return null;
    }
    const keys = games.map((g) => ({ kind: "board_game" as const, source: "bgg" as const, sourceId: g.sourceId }));
    const known = await knownTitles(user, keys);
    return games.map((g, i) => {
        const hit = known.get(`bgg:board_game:${g.sourceId}`);
        return {
            ...keys[i],
            name: g.name,
            year: g.year,
            posterUrl: g.posterUrl,
            titleId: hit?.id ?? null,
            tracked: hit?.tracked ?? false,
            status: hit?.status ?? null,
            copies: hit?.where.copies ?? [],
            onPlex: false,
            services: [],
            note: [g.details.isExpansion && "Expansion", playersLabel(g.details), playTimeLabel(g)].filter(Boolean).join(" · "),
        };
    });
}

export type ReadingOutcome = { results: SearchResult[]; failed: ("Open Library" | "Metron")[] };

/**
 * Books and comics matching a title, an author or a series. `only` keeps one of
 * the two. A search of everything asks Metron only for something written like a
 * single issue ("Saga #12"), because Metron allows 20 requests a minute.
 */
export async function searchReading(user: Pick<CurrentUser, "id" | "householdId">, query: string, most: number, only?: "books" | "comics"): Promise<ReadingOutcome> {
    const failed: ReadingOutcome["failed"] = [];
    const wantsIssues = metronConfigured() && (only === "comics" || (!only && readIssueQuery(query).certain));
    const [books, issues] = await Promise.all([
        searchBooks(query).catch((error) => {
            console.error("Open Library search failed:", error);
            failed.push("Open Library");
            return [];
        }),
        (wantsIssues ? searchIssues(query) : Promise.resolve([])).catch((error) => {
            console.error("Metron search failed:", error);
            failed.push("Metron");
            return [];
        }),
    ]);
    const collected = books
        .filter((b) => !only || b.kind === (only === "books" ? "book" : "comic"))
        .map((b) => ({ kind: b.kind as Kind, source: "openlibrary" as Source, sourceId: b.sourceId, name: b.name, year: b.year, posterUrl: b.posterUrl, note: b.details.authors?.join(", ") }));
    const singles = issues.map((i) => ({ kind: "comic" as Kind, source: "metron" as Source, sourceId: i.sourceId, name: i.name, year: i.year, posterUrl: i.posterUrl, note: i.seriesYear ? `Series from ${i.seriesYear}` : undefined }));
    // Collections are few, so they keep a third of the places when there are single issues too.
    const found = [...singles.slice(0, Math.max(most - collected.length, Math.ceil((most * 2) / 3))), ...collected].slice(0, most);
    const known = await knownTitles(user, found);
    const results = found.map((r): SearchResult => {
        const hit = known.get(`${r.source}:${r.kind}:${r.sourceId}`);
        return { ...r, titleId: hit?.id ?? null, tracked: hit?.tracked ?? false, status: hit?.status ?? null, copies: hit?.where.copies ?? [], onPlex: false, services: [] };
    });
    return { results, failed };
}
