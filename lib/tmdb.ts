// lib/tmdb.ts — The Movie Database: search, details and where-to-watch.
import "server-only";
import type { Episode, TitleAbout } from "@/db/schema";
import { episodeFrom, seasonsFrom, tmdbAbout, type RawEpisode, type RawTmdbAbout, type SeasonSummary } from "./about";

// TMDB_BASE_URL exists so tests can point the client at a local stand-in.
const BASE = process.env.TMDB_BASE_URL || "https://api.themoviedb.org/3";
const IMG = "https://image.tmdb.org/t/p";

async function tmdb<T>(path: string): Promise<T> {
    const token = process.env.TMDB_READ_ACCESS_TOKEN;
    if (!token) throw new Error("TMDB_READ_ACCESS_TOKEN is not set");
    const res = await fetch(`${BASE}${path}`, {
        headers: { accept: "application/json", Authorization: `Bearer ${token}` },
        cache: "no-store",
    });
    if (!res.ok) throw new Error(`TMDB ${res.status} for ${path.split("?")[0]}`);
    return res.json() as Promise<T>;
}

export type TmdbKind = "movie" | "tv";

export type TmdbSearchResult = {
    kind: TmdbKind;
    sourceId: string;
    name: string;
    year: number | null;
    posterUrl: string | null;
    overview: string | null;
};

type RawSearch = {
    results: {
        id: number;
        media_type: string;
        title?: string;
        name?: string;
        release_date?: string;
        first_air_date?: string;
        poster_path?: string | null;
        overview?: string;
        popularity?: number;
    }[];
};

const yearOf = (date?: string | null) => (date && /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : null);

export async function searchTmdb(query: string): Promise<TmdbSearchResult[]> {
    const data = await tmdb<RawSearch>(`/search/multi?query=${encodeURIComponent(query)}&include_adult=false`);
    return data.results
        .filter((r) => r.media_type === "movie" || r.media_type === "tv")
        .slice(0, 12)
        .map((r) => ({
            kind: r.media_type as TmdbKind,
            sourceId: String(r.id),
            name: r.title ?? r.name ?? "Untitled",
            year: yearOf(r.release_date ?? r.first_air_date),
            posterUrl: r.poster_path ? `${IMG}/w342${r.poster_path}` : null,
            overview: r.overview || null,
        }));
}

export type ProviderRef = { tmdbId: number; name: string; logoUrl: string | null };
export type AvailabilityKind = "stream" | "free" | "ads" | "rent" | "buy";

export type RegionalAvailability = { region: string; provider: ProviderRef; type: AvailabilityKind };

export type TmdbDetails = {
    name: string;
    year: number | null;
    releaseDate: string | null;
    overview: string | null;
    posterUrl: string | null;
    backdropUrl: string | null;
    genres: string[];
    runtimeMinutes: number | null;
    details: { seasons?: number; episodes?: number; showStatus?: string; seasonEpisodes?: number[] };
    about: TitleAbout;
    /** Every season, specials included. Empty for a film. */
    seasons: SeasonSummary[];
    availability: RegionalAvailability[];
};

type RawProvider = { provider_id: number; provider_name: string; logo_path?: string | null };
type RawWatchProviders = { results?: Record<string, Partial<Record<"flatrate" | "free" | "ads" | "rent" | "buy", RawProvider[]>>> };
type RawDetails = RawTmdbAbout & {
    title?: string;
    name?: string;
    release_date?: string;
    first_air_date?: string;
    overview?: string;
    poster_path?: string | null;
    backdrop_path?: string | null;
    genres?: { name: string }[];
    runtime?: number | null;
    episode_run_time?: number[];
    last_episode_to_air?: { runtime?: number | null } | null;
    number_of_seasons?: number;
    number_of_episodes?: number;
    status?: string;
    "watch/providers"?: RawWatchProviders;
};

const GROUPS: ["flatrate" | "free" | "ads" | "rent" | "buy", AvailabilityKind][] = [
    ["flatrate", "stream"],
    ["free", "free"],
    ["ads", "ads"],
    ["rent", "rent"],
    ["buy", "buy"],
];

function regionalAvailability(raw: RawWatchProviders | undefined, regions: string[]): RegionalAvailability[] {
    const out: RegionalAvailability[] = [];
    for (const region of regions) {
        const regional = raw?.results?.[region] ?? {};
        for (const [group, type] of GROUPS) {
            for (const p of regional[group] ?? []) {
                out.push({
                    region,
                    type,
                    provider: {
                        tmdbId: p.provider_id,
                        name: p.provider_name,
                        logoUrl: p.logo_path ? `${IMG}/w92${p.logo_path}` : null,
                    },
                });
            }
        }
    }
    return out;
}

/** The extra reads TMDB will fold into one request for a title. */
const APPEND = {
    movie: "credits,images,release_dates,videos,watch/providers",
    tv: "aggregate_credits,content_ratings,external_ids,images,videos,watch/providers",
};

/** Everything we keep about a movie or show, including where it can be watched in each region asked for. */
export async function tmdbDetails(kind: TmdbKind, sourceId: string, regions: string[]): Promise<TmdbDetails> {
    const d = await tmdb<RawDetails>(`/${kind}/${encodeURIComponent(sourceId)}?append_to_response=${APPEND[kind]}&include_image_language=null`);
    const date = (kind === "movie" ? d.release_date : d.first_air_date) || null;
    const runtime = kind === "movie" ? d.runtime : (d.episode_run_time?.[0] ?? d.last_episode_to_air?.runtime);
    // Season 0 is "Specials"; progress counts the numbered seasons only.
    const seasonEpisodes = (d.seasons ?? [])
        .filter((s) => s.season_number > 0)
        .sort((a, b) => a.season_number - b.season_number)
        .map((s) => s.episode_count);

    return {
        name: d.title ?? d.name ?? "Untitled",
        year: yearOf(date),
        releaseDate: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
        overview: d.overview || null,
        posterUrl: d.poster_path ? `${IMG}/w500${d.poster_path}` : null,
        backdropUrl: d.backdrop_path ? `${IMG}/w1280${d.backdrop_path}` : null,
        genres: (d.genres ?? []).map((g) => g.name),
        runtimeMinutes: typeof runtime === "number" && runtime > 0 ? runtime : null,
        details:
            kind === "tv"
                ? { seasons: d.number_of_seasons, episodes: d.number_of_episodes, showStatus: d.status, seasonEpisodes }
                : {},
        about: tmdbAbout(kind, d, regions),
        seasons: kind === "tv" ? seasonsFrom(d.seasons) : [],
        availability: regionalAvailability(d["watch/providers"], regions),
    };
}

/** The episodes of one season, in order. */
export async function tmdbEpisodes(sourceId: string, season: number): Promise<Episode[]> {
    const d = await tmdb<{ episodes?: RawEpisode[] }>(`/tv/${encodeURIComponent(sourceId)}/season/${season}`);
    return (d.episodes ?? []).map(episodeFrom).sort((a, b) => a.number - b.number);
}

/** Where one search result can be watched, without the rest of its details. */
export async function tmdbAvailability(kind: TmdbKind, sourceId: string, region: string): Promise<RegionalAvailability[]> {
    const raw = await tmdb<RawWatchProviders>(`/${kind}/${encodeURIComponent(sourceId)}/watch/providers`);
    return regionalAvailability(raw, [region]);
}

/** The TMDB id of a film or show known only by its IMDb or TheTVDB id. Null when TMDB has no match. */
export async function tmdbFind(kind: TmdbKind, ids: { imdb?: string; tvdb?: string }): Promise<string | null> {
    for (const [id, source] of [[ids.imdb, "imdb_id"], [ids.tvdb, "tvdb_id"]]) {
        if (!id) continue;
        const found = await tmdb<{ movie_results?: { id: number }[]; tv_results?: { id: number }[] }>(`/find/${encodeURIComponent(id)}?external_source=${source}`);
        const hit = (kind === "movie" ? found.movie_results : found.tv_results)?.[0];
        if (hit) return String(hit.id);
    }
    return null;
}

/** Every streaming service TMDB knows in a region, most used first. */
export async function tmdbProviderList(region: string): Promise<ProviderRef[]> {
    const seen = new Map<number, ProviderRef & { priority: number }>();
    for (const kind of ["movie", "tv"] as const) {
        const data = await tmdb<{ results?: (RawProvider & { display_priorities?: Record<string, number> })[] }>(
            `/watch/providers/${kind}?watch_region=${encodeURIComponent(region)}`,
        );
        for (const p of data.results ?? []) {
            if (seen.has(p.provider_id)) continue;
            seen.set(p.provider_id, {
                tmdbId: p.provider_id,
                name: p.provider_name,
                logoUrl: p.logo_path ? `${IMG}/w92${p.logo_path}` : null,
                priority: p.display_priorities?.[region] ?? 999,
            });
        }
    }
    return [...seen.values()].sort((a, b) => a.priority - b.priority).map((p) => ({ tmdbId: p.tmdbId, name: p.name, logoUrl: p.logoUrl }));
}
