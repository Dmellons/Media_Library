// lib/igdb.ts — IGDB (video games): search and details.
import "server-only";

let token: { value: string; expiresAt: number } | null = null;

async function accessToken(): Promise<string> {
    if (token && Date.now() < token.expiresAt - 5 * 60_000) return token.value;
    const id = process.env.IGDB_CLIENT_ID;
    const secret = process.env.IGDB_CLIENT_SECRET;
    if (!id || !secret) throw new Error("IGDB_CLIENT_ID and IGDB_CLIENT_SECRET are not set");
    const res = await fetch("https://id.twitch.tv/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: "client_credentials" }),
        cache: "no-store",
    });
    if (!res.ok) throw new Error(`IGDB sign-in failed: ${res.status}`);
    const data = (await res.json()) as { access_token: string; expires_in: number };
    token = { value: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
    return token.value;
}

async function igdb<T>(endpoint: string, query: string): Promise<T> {
    const res = await fetch(`https://api.igdb.com/v4/${endpoint}`, {
        method: "POST",
        headers: {
            "Client-ID": process.env.IGDB_CLIENT_ID!,
            Authorization: `Bearer ${await accessToken()}`,
            "Content-Type": "text/plain",
        },
        body: query,
        cache: "no-store",
    });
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

const FIELDS = "fields name, summary, first_release_date, cover.image_id, genres.name, platforms.name;";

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
