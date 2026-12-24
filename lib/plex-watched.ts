// lib/plex-watched.ts — what a person's watching on Plex means for their library.
//
// Plex only ever moves somebody forward. It never lowers a position, changes a
// rating, or brings back something they dropped.
import { isFinishedAt, showProgress, standing, type EpisodeRef, type Position, type SeasonDates, type ShowFacts } from "./progress";

/** One thing Plex says an account watched. `key` is the server's number for the film, or for the episode's show. */
export type Watch = { key: string; at: Date; episode: EpisodeRef | null };

/** A row of the server's play history, or of its list of watched episodes. */
export type RawWatch = {
    type?: string;
    ratingKey?: string;
    grandparentRatingKey?: string;
    /** History rows of something since deleted have only this address. */
    grandparentKey?: string;
    parentIndex?: number;
    index?: number;
    /** Seconds since 1970: the first in the history, the second in a library list. */
    viewedAt?: number;
    lastViewedAt?: number;
    /** Only in a library list. */
    viewCount?: number;
    /** Only in the history. */
    accountID?: number;
};

export function watchFrom(raw: RawWatch): Watch | null {
    const seconds = raw.viewedAt ?? raw.lastViewedAt;
    if (!seconds) return null;
    const at = new Date(seconds * 1000);
    if (raw.type === "movie") return raw.ratingKey ? { key: raw.ratingKey, at, episode: null } : null;
    if (raw.type !== "episode") return null;
    const key = raw.grandparentRatingKey ?? raw.grandparentKey?.match(/\/library\/metadata\/(\d+)$/)?.[1];
    // Season 0 is specials, which progress does not count.
    if (!key || !raw.parentIndex || !raw.index) return null;
    return { key, at, episode: { season: raw.parentIndex, episode: raw.index } };
}

export type Entry = Position & { status: string | null; startedAt: Date | null; finishedAt: Date | null; timesFinished: number };
export type EntryChange = Partial<{ status: "in_progress" | "finished"; season: number; episode: number; startedAt: Date; finishedAt: Date; timesFinished: number }>;

const NOTHING_YET: Entry = { status: null, season: null, episode: null, startedAt: null, finishedAt: null, timesFinished: 0 };
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A film watched at `at`. `sure` is false when Plex only says it was played,
 * which can mean the first ten minutes: then it counts as started.
 */
export function filmChange(entry: Entry | null, at: Date, sure: boolean): EntryChange | null {
    const now = entry ?? NOTHING_YET;
    if (now.status === "dropped") return null;
    if (now.status === "finished") {
        // Marked by hand on the evening it was watched is the same viewing.
        if (!sure || !now.finishedAt || at.getTime() - now.finishedAt.getTime() < DAY_MS) return null;
        return { finishedAt: at, timesFinished: now.timesFinished + 1 };
    }
    if (!sure) return now.status === "in_progress" ? null : { status: "in_progress", startedAt: now.startedAt ?? at };
    return { status: "finished", finishedAt: at, timesFinished: now.timesFinished + 1, startedAt: now.startedAt ?? at };
}

const order = (e: EpisodeRef) => e.season * 10_000 + e.episode;

/** Whether `b` comes straight after `a`. With no episode counts, any season's first episode may follow the one before. */
function follows(a: EpisodeRef, b: EpisodeRef, counts: number[] | undefined): boolean {
    if (a.season === b.season) return b.episode === a.episode + 1;
    const last = counts?.[a.season - 1];
    return b.season === a.season + 1 && b.episode === 1 && (!last || a.episode >= last);
}

/**
 * How far a show has got. `watches` is every episode Plex has seen the person
 * watch, and `since` is where the last look ended.
 *
 * A position means "everything up to here", so one episode out of order, as
 * people watch a sitcom, does not move it. Carrying straight on does, and so do
 * two in a row further on, for someone who watched the ones between elsewhere.
 */
export function showChange(entry: Entry | null, watches: { episode: EpisodeRef; at: Date }[], since: Date | null, show: ShowFacts, seasons: SeasonDates[], today: string): (EntryChange & { season: number; episode: number }) | null {
    const now = entry ?? NOTHING_YET;
    if (now.status === "dropped") return null;

    const counts = show.seasonEpisodes;
    let from: EpisodeRef = now.season && now.episode ? { season: now.season, episode: now.episode } : { season: 1, episode: 0 };
    if (now.status === "finished") {
        const { next, isBack } = standing(now, show, seasons, today);
        if (!isBack || !next) return null;
        from = { season: next.season, episode: next.episode - 1 };
    }

    // Each episode once, at its latest viewing.
    const latest = new Map<number, { episode: EpisodeRef; at: Date }>();
    for (const w of watches) {
        const seen = latest.get(order(w.episode));
        if (order(w.episode) > order(from) && (!seen || seen.at < w.at)) latest.set(order(w.episode), w);
    }
    const runs: { episode: EpisodeRef; at: Date }[][] = [];
    for (const w of [...latest.values()].sort((a, b) => order(a.episode) - order(b.episode))) {
        const run = runs.at(-1);
        if (run && follows(run.at(-1)!.episode, w.episode, counts)) run.push(w);
        else runs.push([w]);
    }
    const run = runs.filter((r) => r.some((w) => !since || w.at > since) && (r.length > 1 || follows(from, r[0].episode, counts))).at(-1);
    if (!run) return null;

    const position = run.at(-1)!.episode;
    const at = new Date(Math.max(...run.map((w) => w.at.getTime())));
    // A numbering TMDB does not share would point past the end of the season.
    if (counts?.length && !(position.episode <= (counts[position.season - 1] ?? 0))) return null;
    const change = { ...position, startedAt: now.startedAt ?? new Date(Math.min(...run.map((w) => w.at.getTime()))) };
    if (showProgress(position, counts) && isFinishedAt(position, show)) return { ...change, status: "finished", finishedAt: at, timesFinished: now.timesFinished + 1 };
    return { ...change, status: "in_progress" };
}
