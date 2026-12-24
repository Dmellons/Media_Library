// lib/progress.ts — where someone is in a show.
//
// An entry's season and episode name the last episode watched. Everything
// else (what is next, how far through) is worked out from the episode counts
// TMDB gives for each season.

export type Position = { season: number | null; episode: number | null };

export type ShowProgress = {
    /** The episode to watch next, or null when the last one has been watched. */
    next: { season: number; episode: number } | null;
    watched: number;
    total: number;
};

export function showProgress(position: Position, seasonEpisodes: number[] | undefined): ShowProgress | null {
    const counts = (seasonEpisodes ?? []).filter((n) => n > 0);
    if (counts.length === 0) return null;
    const total = counts.reduce((a, b) => a + b, 0);
    if (!position.season || !position.episode) return { next: { season: 1, episode: 1 }, watched: 0, total };

    const season = Math.min(position.season, counts.length);
    const episode = Math.min(position.episode, counts[season - 1]);
    const watched = counts.slice(0, season - 1).reduce((a, b) => a + b, 0) + episode;
    if (episode < counts[season - 1]) return { next: { season, episode: episode + 1 }, watched, total };
    if (season < counts.length) return { next: { season: season + 1, episode: 1 }, watched, total };
    return { next: null, watched, total };
}

/** Whether someone at this position has nothing left, now or later. Someone up to date with a show still being made is not finished. */
export const isFinishedAt = (position: Position, show: ShowFacts) => showProgress(position, show.seasonEpisodes)?.next === null && isOver(show.showStatus);

/**
 * True when progress can point at this episode. Positions count seasons from 1,
 * so specials, and the few shows that number seasons by year, are left out.
 */
export function canTrack(season: number, episode: number, seasonEpisodes: number[] | undefined): boolean {
    return season >= 1 && episode >= 1 && episode <= (seasonEpisodes?.[season - 1] ?? 0);
}

/** Whether the last episode watched is this one or a later one. */
export function hasWatched(position: Position, season: number, episode: number): boolean {
    if (season < 1 || !position.season || !position.episode) return false;
    return season < position.season || (season === position.season && episode <= position.episode);
}

// ---------------------------------------------------------------------------
// What has aired
// ---------------------------------------------------------------------------

export type EpisodeRef = { season: number; episode: number };

/** The parts of a show's details that say how far it has got. */
export type ShowFacts = {
    seasonEpisodes?: number[];
    showStatus?: string;
    /** The latest episode to air, and the first that has not. */
    lastEpisode?: EpisodeRef;
    nextEpisode?: EpisodeRef & { airDate?: string };
};

/** A season as stored: its own date, and its episodes' dates by number once somebody has read them. */
export type SeasonDates = { number: number; airDate: string | null; episodeDates: Record<string, string | null> | null };

const isBefore = (a: EpisodeRef, b: EpisodeRef) => a.season < b.season || (a.season === b.season && a.episode < b.episode);

/** False only for a show the source says is still being made; one it says nothing about counts as over. */
export const isOver = (showStatus: string | undefined) => !showStatus || showStatus === "Ended" || showStatus === "Canceled";

/** Whether an episode is out by `today` (YYYY-MM-DD), and its date when that is known. */
export function airing(at: EpisodeRef, show: ShowFacts, seasons: SeasonDates[], today: string): { aired: boolean; airDate: string | null } {
    const own = seasons.find((s) => s.number === at.season)?.episodeDates?.[at.episode];
    if (own) return { aired: own <= today, airDate: own };
    const { nextEpisode: next, lastEpisode: last } = show;
    if (last && !isBefore(last, at)) return { aired: true, airDate: null };
    if (next) {
        if (isBefore(at, next)) return { aired: true, airDate: null };
        if (isBefore(next, at)) return { aired: false, airDate: null };
        return { aired: Boolean(next.airDate) && next.airDate! <= today, airDate: next.airDate ?? null };
    }
    // Announced but undated when something else is known to be the latest; otherwise nobody has said.
    return { aired: !last, airDate: null };
}

export type Standing = {
    progress: ShowProgress | null;
    /** The episode to watch next, and whether it can be watched yet. */
    next: (EpisodeRef & { aired: boolean; airDate: string | null }) | null;
    /** A show the person finished has more to watch. */
    isBack: boolean;
};

/**
 * Where someone stands in a show today. A finished show normally has nothing
 * next, until an episode airs after the day it was finished.
 */
export function standing(entry: Position & { status: string | null; finishedAt: Date | null }, show: ShowFacts, seasons: SeasonDates[], today: string): Standing {
    const counts = show.seasonEpisodes;
    const finished = entry.status === "finished";
    const position = finished ? comeback(entry, show, seasons, today) : entry;
    const progress = showProgress(position ?? entry, counts);
    if (!position || !progress?.next) return { progress, next: null, isBack: false };
    return { progress, next: { ...progress.next, ...airing(progress.next, show, seasons, today) }, isBack: finished };
}

/** The position to carry on from when a finished show has aired something since, or null. */
function comeback(entry: Position & { finishedAt: Date | null }, show: ShowFacts, seasons: SeasonDates[], today: string): Position | null {
    const since = entry.finishedAt?.toLocaleDateString("en-CA");
    if (!since) return null;
    const isNew = (date: string | null | undefined) => Boolean(date) && date! > since && date! <= today;

    const next = entry.season && entry.episode ? showProgress(entry, show.seasonEpisodes)?.next : null;
    if (next && isNew(seasons.find((s) => s.number === next.season)?.episodeDates?.[next.episode])) return entry;

    const season = seasons
        .filter((s) => s.number > (entry.season ?? 0) && isNew(s.airDate) && (show.seasonEpisodes?.[s.number - 1] ?? 0) > 0)
        .sort((a, b) => a.number - b.number)[0];
    if (!season) return null;
    // As if everything before the new season had been watched.
    return season.number === 1 ? { season: null, episode: null } : { season: season.number - 1, episode: show.seasonEpisodes![season.number - 2] };
}
