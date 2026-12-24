// lib/bgg.ts — BoardGameGeek (board games): search and details.
//
// BoardGameGeek asks for as few requests as possible, from the server, with
// the answers kept. So requests go one at a time, answers are remembered for
// an hour, and a saved game is read again only once a week (lib/catalog.ts).
import "server-only";
import { nearestHits, parseCollection, parsePlays, parseSearch, parseThings, rankGames, type BoardGame, type CollectionGame, type PlayedGame } from "./bgg-parse";
import { politely, wait } from "./polite";

// The address must have no "www": BoardGameGeek refuses the token there.
// BGG_BASE_URL exists so tests can point the client at a local stand-in.
const BASE = process.env.BGG_BASE_URL || "https://boardgamegeek.com/xmlapi2";

/** The most games BoardGameGeek gives in one read. */
export const BGG_BATCH = 20;

export const bggConfigured = () => Boolean(process.env.BGG_API_TOKEN);

const SPACING_MS = 1000;
/** 202 means "queued, ask again"; the others mean it is busy. */
const TRY_AGAIN = new Set([202, 429, 500, 502, 503]);
const WAITS_MS = [2000, 4000];
/** A collection is put together when it is asked for, which takes longer. In all, less than nginx's minute. */
const COLLECTION_WAITS_MS = [3000, 5000, 8000, 10_000];

/** BoardGameGeek is still putting the answer together. */
export class NotReadyError extends Error {}

const { inLine, remember } = politely(SPACING_MS);

function bgg(path: string, params: Record<string, string>, waits = WAITS_MS): Promise<string> {
    return inLine(async () => {
        const token = process.env.BGG_API_TOKEN;
        if (!token) throw new Error("BGG_API_TOKEN is not set");
        for (let attempt = 0; ; attempt++) {
            const res = await fetch(`${BASE}/${path}?${new URLSearchParams(params)}`, {
                headers: { Authorization: `Bearer ${token}`, Accept: "application/xml" },
                cache: "no-store",
                signal: AbortSignal.timeout(10_000),
            });
            if (res.status === 200) return res.text();
            await res.body?.cancel();
            if (res.status === 401 || res.status === 403) throw new Error(`BoardGameGeek refused BGG_API_TOKEN (${res.status})`);
            if (res.status === 202 && attempt >= waits.length) throw new NotReadyError(`BoardGameGeek is still preparing ${path}`);
            if (!TRY_AGAIN.has(res.status) || attempt >= waits.length) throw new Error(`BoardGameGeek ${res.status} for ${path}`);
            await wait(waits[attempt]);
        }
    });
}

/** Up to 20 games in full, by id. One that BoardGameGeek no longer has is missing from the answer. */
export async function boardGamesByIds(ids: string[]): Promise<BoardGame[]> {
    const wanted = [...new Set(ids)].filter((id) => /^\d{1,12}$/.test(id)).slice(0, BGG_BATCH);
    if (wanted.length === 0) return [];
    const games = parseThings(await bgg("thing", { id: wanted.join(","), stats: "1" }));
    // Adding a search result reads the game again a moment later.
    for (const game of games) void remember(`game:${game.sourceId}`, async () => game);
    return games;
}

export const boardGame = (sourceId: string): Promise<BoardGame | null> =>
    remember(`game:${sourceId}`, async () => {
        if (!/^\d{1,12}$/.test(sourceId)) return null;
        return parseThings(await bgg("thing", { id: sourceId, stats: "1" })).find((g) => g.sourceId === sourceId) ?? null;
    });

/** Games and expansions matching a name, the best known first. */
export function searchBoardGames(query: string): Promise<BoardGame[]> {
    const q = query.trim().replace(/\s+/g, " ");
    return remember(`search:${q.toLowerCase()}`, async () => {
        const hits = parseSearch(await bgg("search", { query: q, type: "boardgame,boardgameexpansion" }));
        return rankGames(q, await boardGamesByIds(nearestHits(q, hits, BGG_BATCH)));
    });
}

/** What somebody has marked as owned on BoardGameGeek, expansions included. */
export const collectionOf = async (username: string): Promise<CollectionGame[]> => parseCollection(await bgg("collection", { username, own: "1" }, COLLECTION_WAITS_MS));

/** How many plays BoardGameGeek gives in one read. */
export const PLAYS_PAGE = 100;

/** One page of somebody's plays, from page 1, newest first. */
export const playsBy = async (username: string, page: number): Promise<{ total: number; plays: PlayedGame[] }> => parsePlays(await bgg("plays", { username, subtype: "boardgame", page: String(page) }));
