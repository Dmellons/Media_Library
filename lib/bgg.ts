// lib/bgg.ts — BoardGameGeek (board games): search and details.
//
// BoardGameGeek asks for as few requests as possible, from the server, with
// the answers kept. So requests go one at a time, answers are remembered for
// an hour, and a saved game is read again only once a week (lib/catalog.ts).
import "server-only";
import { nearestHits, parseSearch, parseThings, rankGames, type BoardGame } from "./bgg-parse";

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

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let line: Promise<unknown> = Promise.resolve();

/** Runs one request at a time, a second apart. */
function inLine<T>(job: () => Promise<T>): Promise<T> {
    const result = line.then(job);
    line = result.catch(() => {}).then(() => wait(SPACING_MS));
    return result;
}

function bgg(path: string, params: Record<string, string>): Promise<string> {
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
            if (!TRY_AGAIN.has(res.status) || attempt >= WAITS_MS.length) throw new Error(`BoardGameGeek ${res.status} for ${path}`);
            await wait(WAITS_MS[attempt]);
        }
    });
}

const KEPT_MS = 60 * 60 * 1000;
const KEPT_MOST = 500;
const kept = new Map<string, { at: number; value: Promise<unknown> }>();

/** Remembers an answer for an hour, and shares one that is still on its way. A failure is not kept. */
function remember<T>(key: string, read: () => Promise<T>): Promise<T> {
    const hit = kept.get(key);
    if (hit && Date.now() - hit.at < KEPT_MS) return hit.value as Promise<T>;
    const value = read();
    kept.delete(key);
    kept.set(key, { at: Date.now(), value });
    value.catch(() => {
        if (kept.get(key)?.value === value) kept.delete(key);
    });
    if (kept.size > KEPT_MOST) kept.delete(kept.keys().next().value!);
    return value;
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
