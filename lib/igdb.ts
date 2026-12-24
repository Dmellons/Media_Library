// lib/igdb.ts — IGDB (video games): search and details.
import "server-only";
import type { TitleAbout } from "@/db/schema";
import { gameAbout, type RawGameAbout, type RawTimeToBeat } from "./about";
import type { Similar } from "./taste";

// IGDB_BASE_URL exists so tests can point the client at a local stand-in,
// which also answers the sign-in.
const BASE = process.env.IGDB_BASE_URL || "https://api.igdb.com/v4";
const TOKEN_URL = process.env.IGDB_BASE_URL ? `${process.env.IGDB_BASE_URL}/oauth2/token` : "https://id.twitch.tv/oauth2/token";

const TIMEOUT_MS = 8000;

let token: { value: string; expiresAt: number } | null = null;

async function accessToken(): Promise<string> {
    if (token && Date.now() < token.expiresAt - 5 * 60_000) return token.value;
    const id = process.env.IGDB_CLIENT_ID;
    const secret = process.env.IGDB_CLIENT_SECRET;
    if (!id || !secret) throw new Error("IGDB_CLIENT_ID and IGDB_CLIENT_SECRET are not set");
    const res = await fetch(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: "client_credentials" }),
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`IGDB sign-in failed: ${res.status}`);
    const data = (await res.json()) as { access_token: string; expires_in: number };
    token = { value: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
    return token.value;
}

// IGDB allows 4 requests a second. Requests queue for a slot, so an import of
// hundreds of games does not get refused, or get a search refused meanwhile.
const SPACING_MS = 260;
let nextSlot = 0;

async function slot(): Promise<void> {
    const at = Math.max(Date.now(), nextSlot);
    nextSlot = at + SPACING_MS;
    if (at > Date.now()) await new Promise((resolve) => setTimeout(resolve, at - Date.now()));
}

async function igdb<T>(endpoint: string, query: string, retry = true): Promise<T> {
    await slot();
    const res = await fetch(`${BASE}/${endpoint}`, {
        method: "POST",
        headers: {
            "Client-ID": process.env.IGDB_CLIENT_ID!,
            Authorization: `Bearer ${await accessToken()}`,
            "Content-Type": "text/plain",
        },
        body: query,
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 429 && retry) {
        nextSlot = Math.max(nextSlot, Date.now() + 1000);
        return igdb(endpoint, query, false);
    }
    if (!res.ok) throw new Error(`IGDB ${res.status} for ${endpoint}`);
    return res.json() as Promise<T>;
}

type RawGame = {
    id: number;
    name: string;
    summary?: string;
    first_release_date?: number;
    cover?: { image_id: string };
    genres?: { name: string }[];
    platforms?: { name: string }[];
};

export type GameDetails = {
    sourceId: string;
    name: string;
    year: number | null;
    releaseDate: string | null;
    overview: string | null;
    posterUrl: string | null;
    genres: string[];
    platforms: string[];
};

const BASIC_FIELDS = "name, summary, first_release_date, cover.image_id, genres.name, platforms.name";
const FIELDS = `fields ${BASIC_FIELDS};`;

function shape(g: RawGame): GameDetails {
    const date = g.first_release_date ? new Date(g.first_release_date * 1000).toISOString().slice(0, 10) : null;
    return {
        sourceId: String(g.id),
        name: g.name,
        year: date ? Number(date.slice(0, 4)) : null,
        releaseDate: date,
        overview: g.summary || null,
        posterUrl: g.cover?.image_id ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${g.cover.image_id}.jpg` : null,
        genres: (g.genres ?? []).map((x) => x.name),
        platforms: (g.platforms ?? []).map((x) => x.name),
    };
}

export async function searchGames(query: string): Promise<GameDetails[]> {
    const safe = query.replace(/["\\;]/g, " ");
    // Main games, remakes, remasters, expanded editions and ports; not DLC or bundles.
    const games = await igdb<RawGame[]>("games", `search "${safe}"; ${FIELDS} where game_type = (0,8,9,10,11); limit 8;`);
    return games.map(shape);
}

/** Up to 100 games at a time (IGDB allows 4 requests a second). */
export async function gamesByIds(ids: string[]): Promise<GameDetails[]> {
    const numeric = ids.filter((id) => /^\d+$/.test(id)).slice(0, 100);
    if (numeric.length === 0) return [];
    const games = await igdb<RawGame[]>("games", `${FIELDS} where id = (${numeric.join(",")}); limit 100;`);
    return games.map(shape);
}

/** The game types searchGames offers: main games, remakes, remasters, expanded editions and ports. */
const GAME_TYPES = new Set([0, 8, 9, 10, 11]);
const STEAM = 1;

/**
 * The IGDB id of each Steam app IGDB knows, by app id. An edition ("Deluxe
 * Edition") gives the game it is an edition of. DLC, mods and apps IGDB has
 * never linked are left out.
 */
export async function gamesBySteamApp(appIds: string[]): Promise<Map<string, string>> {
    const ids = [...new Set(appIds)].filter((id) => /^\d{1,12}$/.test(id));
    const out = new Map<string, string>();
    // 500 rows is IGDB's most for one read, and an app can have more than one row.
    for (let i = 0; i < ids.length; i += 200) {
        const batch = ids.slice(i, i + 200);
        const rows = await igdb<{ uid?: string; game?: { id: number; game_type?: number; version_parent?: number } }[]>(
            "external_games",
            `fields uid, game.id, game.game_type, game.version_parent; where external_game_source = ${STEAM} & uid = (${batch.map((id) => `"${id}"`).join(",")}); sort id asc; limit 500;`,
        );
        for (const { uid, game } of rows) {
            if (!uid || !game || out.has(uid)) continue;
            if (game.version_parent) out.set(uid, String(game.version_parent));
            else if (GAME_TYPES.has(game.game_type ?? 0)) out.set(uid, String(game.id));
        }
    }
    return out;
}

/** What IGDB calls similar to each of up to 50 games, by the game's id. One request covers them all. */
export async function similarGames(ids: string[]): Promise<Map<string, Similar[]>> {
    const numeric = ids.filter((id) => /^\d+$/.test(id)).slice(0, 50);
    if (numeric.length === 0) return new Map();
    const fields = ["name", "first_release_date", "genres.name", "total_rating", "total_rating_count"].map((f) => `similar_games.${f}`).join(", ");
    const games = await igdb<{ id: number; similar_games?: (RawGame & { total_rating?: number; total_rating_count?: number })[] }[]>(
        "games",
        `fields ${fields}; where id = (${numeric.join(",")}); limit ${numeric.length};`,
    );
    return new Map(
        games.map((g) => [
            String(g.id),
            (g.similar_games ?? []).map((raw) => {
                const { sourceId, name, releaseDate, genres } = shape(raw);
                const score = raw.total_rating === undefined ? null : raw.total_rating / 10;
                return { kind: "video_game" as const, source: "igdb" as const, sourceId, name, releaseDate, genres, score, votes: raw.total_rating_count ?? 0 };
            }),
        ]),
    );
}

const ABOUT_FIELDS = [
    "storyline",
    "total_rating",
    "total_rating_count",
    "url",
    "involved_companies.developer",
    "involved_companies.publisher",
    "involved_companies.company.name",
    "game_modes.name",
    "player_perspectives.name",
    "themes.name",
    "franchises.name",
    "collections.name",
    "game_engines.name",
    "expansions.name",
    "dlcs.name",
    "age_ratings.organization.name",
    "age_ratings.rating_category.rating",
    "release_dates.date",
    "release_dates.platform.name",
    "screenshots.image_id",
    "videos.name",
    "videos.video_id",
    "websites.url",
    "websites.type.type",
].join(", ");

/**
 * One game with everything its page shows. `about` is null when IGDB would not
 * give the longer read; the basics are still returned, so a field IGDB renames
 * one day costs the extra sections and not the whole refresh.
 */
export async function gameDetails(sourceId: string): Promise<(GameDetails & { about: TitleAbout | null }) | null> {
    if (!/^\d+$/.test(sourceId)) return null;
    let full: (RawGame & RawGameAbout) | undefined;
    try {
        [full] = await igdb<(RawGame & RawGameAbout)[]>("games", `fields ${BASIC_FIELDS}, ${ABOUT_FIELDS}; where id = ${sourceId}; limit 1;`);
    } catch (error) {
        console.error(`IGDB would not give the full details of game ${sourceId}:`, error);
        const [basic] = await gamesByIds([sourceId]);
        return basic ? { ...basic, about: null } : null;
    }
    if (!full) return null;
    // Few games have this, and none need it.
    const [time] = await igdb<RawTimeToBeat[]>("game_time_to_beats", `fields hastily, normally, completely; where game_id = ${sourceId}; limit 1;`).catch((error) => {
        console.error(`Could not read how long game ${sourceId} takes:`, error);
        return [];
    });
    return { ...shape(full), about: gameAbout(full, time) };
}
