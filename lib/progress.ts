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

/** The position after watching one more episode. `finished` is true once nothing is left. */
export function advance(position: Position, seasonEpisodes: number[] | undefined): Position & { finished: boolean } {
    const progress = showProgress(position, seasonEpisodes);
    if (!progress) {
        // No episode counts: count up within the season the person says they are in.
        return { season: position.season ?? 1, episode: (position.episode ?? 0) + 1, finished: false };
    }
    if (!progress.next) return { season: position.season, episode: position.episode, finished: true };
    const after = showProgress(progress.next, seasonEpisodes);
    return { ...progress.next, finished: after?.next === null };
}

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
