// lib/about.ts — turns what TMDB and IGDB send into what a title's page shows.
//
// Kept free of network and database code so it can be tested on its own.
// Sources leave things out, send empty strings and repeat themselves; anything
// missing is left off rather than stored empty, so a page only has to ask
// whether a field is there.
import type { Episode, Person, TitleAbout } from "@/db/schema";

const TMDB_IMG = "https://image.tmdb.org/t/p";
const IGDB_IMG = "https://images.igdb.com/igdb/image/upload";
const CAST_KEPT = 24;
const GUESTS_KEPT = 12;

type Named = { name?: string | null };

const unique = (values: (string | null | undefined)[]) => [...new Set(values.map((v) => v?.trim()).filter((v): v is string => Boolean(v)))];
const names = (rows: Named[] | null | undefined) => unique((rows ?? []).map((r) => r.name));
const photo = (path: string | null | undefined) => (path ? `${TMDB_IMG}/w185${path}` : undefined);
const isoDate = (value: string | null | undefined) => (value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : undefined);
const positive = (n: number | null | undefined) => (typeof n === "number" && n > 0 ? n : undefined);

function score(value: number | null | undefined, votes: number | null | undefined) {
    return value && votes ? { value: Math.round(value * 10) / 10, votes } : undefined;
}

/** Drops everything that is undefined or an empty list, text or object. */
function compact<T extends object>(value: T): T {
    return Object.fromEntries(
        Object.entries(value).filter(([, v]) => {
            if (v === undefined || v === null || v === "") return false;
            if (Array.isArray(v)) return v.length > 0;
            return typeof v !== "object" || Object.values(v).some((x) => x !== undefined);
        }),
    ) as T;
}

/** Links come from outside, so only web addresses are let through to the page. */
const isWebAddress = (url: string | null | undefined): url is string => /^https?:\/\//i.test(url ?? "");

// ---------------------------------------------------------------------------
// TMDB
// ---------------------------------------------------------------------------

type RawCredit = Named & { profile_path?: string | null };
type RawCast = RawCredit & {
    order?: number;
    character?: string | null;
    // aggregate_credits, which shows use
    roles?: { character?: string | null; episode_count?: number }[];
    total_episode_count?: number;
};
type RawCrew = RawCredit & { job?: string; jobs?: { job?: string; episode_count?: number }[]; total_episode_count?: number };
type RawCredits = { cast?: RawCast[]; crew?: RawCrew[] };
type RawVideo = { key?: string; site?: string; type?: string; official?: boolean };
type RawSeason = {
    season_number: number;
    episode_count: number;
    name?: string;
    overview?: string;
    air_date?: string | null;
    poster_path?: string | null;
};

export type RawTmdbAbout = {
    title?: string;
    name?: string;
    tagline?: string;
    original_title?: string;
    original_name?: string;
    original_language?: string;
    origin_country?: string[];
    production_countries?: { iso_3166_1?: string }[];
    production_companies?: Named[];
    networks?: Named[];
    created_by?: Named[];
    belongs_to_collection?: Named | null;
    budget?: number;
    revenue?: number;
    vote_average?: number;
    vote_count?: number;
    imdb_id?: string | null;
    external_ids?: { imdb_id?: string | null };
    homepage?: string | null;
    last_air_date?: string | null;
    next_episode_to_air?: { season_number: number; episode_number: number; name?: string; air_date?: string | null } | null;
    seasons?: RawSeason[];
    credits?: RawCredits;
    aggregate_credits?: RawCredits;
    videos?: { results?: RawVideo[] };
    release_dates?: { results?: { iso_3166_1: string; release_dates?: { certification?: string; type?: number }[] }[] };
    content_ratings?: { results?: { iso_3166_1: string; rating?: string }[] };
};

/** The film jobs worth naming, in the order they are shown. */
const FILM_JOBS: [label: string, jobs: string[]][] = [
    ["Director", ["Director"]],
    ["Writer", ["Screenplay", "Writer", "Story"]],
    ["Music", ["Original Music Composer"]],
    ["Cinematography", ["Director of Photography"]],
];

function castFrom(cast: RawCast[] | undefined): Person[] {
    return [...(cast ?? [])]
        .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
        .filter((c) => c.name)
        .slice(0, CAST_KEPT)
        .map((c) =>
            compact({
                name: c.name!,
                role: c.character?.trim() || unique((c.roles ?? []).map((r) => r.character)).slice(0, 2).join(", "),
                photoUrl: photo(c.profile_path),
                episodes: positive(c.total_episode_count),
            }),
        );
}

/** A YouTube trailer, an official one if there is a choice; a teaser if there is no trailer. */
function trailerFrom(videos: RawVideo[] | undefined): string | undefined {
    const youtube = (videos ?? []).filter((v) => v.site === "YouTube" && v.key);
    const trailers = youtube.filter((v) => v.type === "Trailer");
    const pick = trailers.find((v) => v.official) ?? trailers[0] ?? youtube.find((v) => v.type === "Teaser");
    return pick && `https://www.youtube.com/watch?v=${encodeURIComponent(pick.key!)}`;
}

function certificates(kind: "movie" | "tv", d: RawTmdbAbout, regions: string[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const region of regions) {
        let rating: string | undefined;
        if (kind === "tv") {
            rating = d.content_ratings?.results?.find((r) => r.iso_3166_1 === region)?.rating;
        } else {
            const releases = (d.release_dates?.results?.find((r) => r.iso_3166_1 === region)?.release_dates ?? []).filter((r) => r.certification?.trim());
            // Type 3 is the cinema release. Discs are sometimes re-rated.
            rating = (releases.find((r) => r.type === 3) ?? releases[0])?.certification;
        }
        if (rating?.trim()) out[region] = rating.trim();
    }
    return out;
}

export function tmdbAbout(kind: "movie" | "tv", d: RawTmdbAbout, regions: string[]): TitleAbout {
    const original = d.original_title ?? d.original_name;
    const imdb = d.imdb_id ?? d.external_ids?.imdb_id;
    const next = d.next_episode_to_air;
    const crew =
        kind === "tv"
            ? [{ job: "Created by", names: names(d.created_by) }]
            : FILM_JOBS.map(([job, jobs]) => ({ job, names: names((d.credits?.crew ?? []).filter((c) => jobs.includes(c.job ?? ""))).slice(0, 4) }));

    return compact<TitleAbout>({
        tagline: d.tagline?.trim(),
        originalName: original && original !== (d.title ?? d.name) ? original : undefined,
        language: d.original_language,
        countries: unique(d.production_countries?.length ? d.production_countries.map((c) => c.iso_3166_1) : (d.origin_country ?? [])),
        ageRatings: certificates(kind, d, regions),
        score: score(d.vote_average, d.vote_count),
        trailerUrl: trailerFrom(d.videos?.results),
        links: [
            ...(isWebAddress(d.homepage) ? [{ label: "Official site", url: d.homepage }] : []),
            ...(imdb && /^tt\d+$/.test(imdb) ? [{ label: "IMDb", url: `https://www.imdb.com/title/${imdb}/` }] : []),
        ],
        cast: castFrom((kind === "tv" ? d.aggregate_credits : d.credits)?.cast),
        crew: crew.filter((c) => c.names.length > 0),
        studios: names(d.production_companies),
        networks: names(d.networks),
        collection: d.belongs_to_collection?.name ?? undefined,
        budget: positive(d.budget),
        revenue: positive(d.revenue),
        lastAired: kind === "tv" ? isoDate(d.last_air_date) : undefined,
        nextEpisode: next ? compact({ season: next.season_number, episode: next.episode_number, name: next.name, airDate: isoDate(next.air_date) }) : undefined,
    });
}

export type SeasonSummary = {
    number: number;
    name: string;
    overview: string | null;
    airDate: string | null;
    posterUrl: string | null;
    episodeCount: number;
};

/** Season 1 onwards, then the specials. */
export function seasonsFrom(seasons: RawSeason[] | undefined): SeasonSummary[] {
    return (seasons ?? [])
        .map((s) => ({
            number: s.season_number,
            name: s.name?.trim() || (s.season_number === 0 ? "Specials" : `Season ${s.season_number}`),
            overview: s.overview?.trim() || null,
            airDate: isoDate(s.air_date) ?? null,
            posterUrl: s.poster_path ? `${TMDB_IMG}/w342${s.poster_path}` : null,
            episodeCount: s.episode_count ?? 0,
        }))
        .sort((a, b) => (a.number || Infinity) - (b.number || Infinity));
}

export type RawEpisode = Named & {
    episode_number: number;
    overview?: string | null;
    air_date?: string | null;
    runtime?: number | null;
    still_path?: string | null;
    episode_type?: string | null;
    vote_average?: number;
    vote_count?: number;
    crew?: RawCrew[];
    guest_stars?: RawCast[];
};

export function episodeFrom(e: RawEpisode): Episode {
    const crew = (jobs: string[]) => names((e.crew ?? []).filter((c) => jobs.includes(c.job ?? "")));
    return compact<Episode>({
        number: e.episode_number,
        name: e.name?.trim() || `Episode ${e.episode_number}`,
        overview: e.overview?.trim(),
        airDate: isoDate(e.air_date),
        runtimeMinutes: positive(e.runtime),
        stillUrl: e.still_path ? `${TMDB_IMG}/w300${e.still_path}` : undefined,
        type: e.episode_type && e.episode_type !== "standard" ? e.episode_type : undefined,
        score: score(e.vote_average, e.vote_count),
        directors: crew(["Director"]),
        writers: crew(["Writer", "Teleplay", "Screenplay", "Story"]),
        guests: castFrom(e.guest_stars).slice(0, GUESTS_KEPT),
    });
}

// ---------------------------------------------------------------------------
// IGDB
// ---------------------------------------------------------------------------

export type RawGameAbout = {
    storyline?: string;
    total_rating?: number;
    total_rating_count?: number;
    url?: string;
    involved_companies?: { developer?: boolean; publisher?: boolean; company?: Named }[];
    game_modes?: Named[];
    player_perspectives?: Named[];
    themes?: Named[];
    franchises?: Named[];
    collections?: Named[];
    game_engines?: Named[];
    expansions?: Named[];
    dlcs?: Named[];
    age_ratings?: { organization?: Named; rating_category?: { rating?: string } }[];
    release_dates?: { date?: number; platform?: Named }[];
    screenshots?: { image_id?: string }[];
    videos?: { name?: string; video_id?: string }[];
    websites?: { url?: string; type?: { type?: string } }[];
};
/** Seconds. */
export type RawTimeToBeat = { hastily?: number; normally?: number; completely?: number };

const GAME_LINKS: [label: string, type: RegExp][] = [["Official site", /^official/i], ["Steam", /^steam/i], ["GOG", /^gog/i], ["Epic", /^epic/i]];

/** The earliest release on each platform, oldest first. */
function firstReleases(rows: RawGameAbout["release_dates"]): { platform: string; date: string }[] {
    const first = new Map<string, number>();
    for (const { date, platform } of rows ?? []) {
        if (!date || !platform?.name) continue;
        first.set(platform.name, Math.min(date, first.get(platform.name) ?? Infinity));
    }
    return [...first].sort((a, b) => a[1] - b[1]).map(([platform, date]) => ({ platform, date: new Date(date * 1000).toISOString().slice(0, 10) }));
}

export function gameAbout(g: RawGameAbout, time?: RawTimeToBeat): TitleAbout {
    const companies = g.involved_companies ?? [];
    const hours = (seconds?: number) => (positive(seconds) ? Math.max(1, Math.round(seconds! / 3600)) : undefined);
    const trailer = g.videos?.find((v) => v.video_id && /trailer/i.test(v.name ?? "")) ?? g.videos?.find((v) => v.video_id);
    const links = GAME_LINKS.flatMap(([label, type]) => {
        const site = g.websites?.find((w) => type.test(w.type?.type ?? "") && isWebAddress(w.url));
        return site ? [{ label, url: site.url! }] : [];
    });
    if (isWebAddress(g.url)) links.push({ label: "IGDB", url: g.url });

    return compact<TitleAbout>({
        storyline: g.storyline?.trim(),
        // IGDB scores out of 100.
        score: score(g.total_rating && g.total_rating / 10, g.total_rating_count),
        ageRatings: Object.fromEntries((g.age_ratings ?? []).filter((r) => r.organization?.name && r.rating_category?.rating).map((r) => [r.organization!.name!, r.rating_category!.rating!])),
        trailerUrl: trailer && `https://www.youtube.com/watch?v=${encodeURIComponent(trailer.video_id!)}`,
        links,
        developers: names(companies.filter((c) => c.developer).map((c) => c.company ?? {})),
        publishers: names(companies.filter((c) => c.publisher).map((c) => c.company ?? {})),
        modes: names(g.game_modes),
        perspectives: names(g.player_perspectives),
        themes: names(g.themes),
        series: names([...(g.franchises ?? []), ...(g.collections ?? [])]),
        engines: names(g.game_engines),
        expansions: names([...(g.expansions ?? []), ...(g.dlcs ?? [])]),
        releases: firstReleases(g.release_dates),
        screenshots: unique((g.screenshots ?? []).map((s) => s.image_id)).slice(0, 10).map((id) => `${IGDB_IMG}/t_screenshot_med/${id}.jpg`),
        timeToBeat: { hastily: hours(time?.hastily), normally: hours(time?.normally), completely: hours(time?.completely) },
    });
}
