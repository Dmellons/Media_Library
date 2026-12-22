// lib/omdb.ts — Rotten Tomatoes scores, by way of OMDb.
//
// Rotten Tomatoes has no public feed. OMDb passes on its critics' score for a
// title's IMDb id, with a free key (omdbapi.com/apikey.aspx). It has most
// films and only some shows.
import "server-only";
import { tomatometer } from "./about";

// OMDB_BASE_URL exists so tests can point the client at a local stand-in.
const BASE = process.env.OMDB_BASE_URL || "https://www.omdbapi.com";

/** The critics' score, null when there is none, or undefined when no key is set. */
export async function rottenTomatoes(imdbId: string | undefined): Promise<number | null | undefined> {
    const key = process.env.OMDB_API_KEY;
    if (!key) return undefined;
    if (!imdbId) return null;
    const res = await fetch(`${BASE}/?${new URLSearchParams({ apikey: key, i: imdbId })}`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    // The address holds the key, so it stays out of the message.
    if (!res.ok) throw new Error(`OMDb ${res.status} for ${imdbId}`);
    return tomatometer(await res.json());
}
