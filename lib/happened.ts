// lib/happened.ts — turning "we finished Shōgun and Sam won at Catan" into
// things to save.
//
// The model only reads the sentence. Which title is meant, and where that leaves
// somebody in a show, are worked out here and in lib/happened-match.ts, and the
// person sees it all before anything is saved.
import { KINDS, type Kind } from "./labels";
import { canTrack, showProgress, type EpisodeRef, type ShowFacts } from "./progress";

export const OUTCOMES = ["finished", "some", "started", "stopped"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export type Happening = {
    title: string;
    /** Null when the sentence does not say what sort of thing it is. */
    kind: Kind | null;
    outcome: Outcome;
    season: number | null;
    /** The last episode watched, by its number, or else how many were watched. */
    episode: number | null;
    episodes: number | null;
    rating: number | null;
    /** YYYY-MM-DD. */
    date: string | null;
    players: string[];
    winners: string[];
    minutes: number | null;
};

const MOST = 6;
const number = { type: ["integer", "null"] };
const names = { type: "array", items: { type: "string" }, maxItems: 12 };

export const HAPPENED_FORMAT = {
    name: "what_happened",
    schema: {
        type: "object",
        properties: {
            events: {
                type: "array",
                maxItems: MOST,
                items: {
                    type: "object",
                    properties: {
                        title: { type: "string" },
                        kind: { type: ["string", "null"], enum: [...KINDS, null] },
                        outcome: { type: "string", enum: [...OUTCOMES] },
                        season: number,
                        episode: number,
                        episodes: number,
                        rating: number,
                        date: { type: ["string", "null"] },
                        players: names,
                        winners: names,
                        minutes: number,
                    },
                    required: ["title", "kind", "outcome", "season", "episode", "episodes", "rating", "date", "players", "winners", "minutes"],
                    additionalProperties: false,
                },
            },
        },
        required: ["events"],
        additionalProperties: false,
    },
};

/** `me` is who is speaking, and `home` everybody who lives with them. */
export function happenedPrompt(me: string, home: string[], today: string): string {
    const weekday = new Date(`${today}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
    return `${me} tells you what they watched, played or read. Write down each title they mention as one event. Fill in only what they say; leave the rest at its "not said" value.

Today is ${weekday}, ${today}. "I" and "me" are ${me}.${home.length > 1 ? ` "We" is everybody at home: ${home.join(", ")}.` : ""}

title: the name of the film, show, game or book, spelled properly, without the season or episode.
kind: one of ${KINDS.join(", ")}. A film is movie, a series is tv, and a game played around a table is board_game. Null if you can't tell.
outcome: "finished" if they finished it, saw the whole film or played a board game; "some" if they watched or read part of it; "started" if they only began; "stopped" if they gave up on it for good.
season: the season they mention. Not said: null.
episode: the number of the last episode they watched. Not said: null.
episodes: how many episodes they watched, if they say a number of episodes and not which. "An episode" is 1. Not said: null.
rating: 1 to 10, only if they give a score. Not said: null.
date: when, as YYYY-MM-DD. "Last night" is yesterday. Not said: null.
players, winners: for a game played together, the names of who played and who won, with ${me} for "I". Winners are players too. Not said: [].
minutes: how long a game took. Not said: null.

Answer with JSON only: {"events": []}. If they mention no title, give no events.`;
}

const whole = (value: unknown, most: number) => (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= most ? value : null);
const words = (value: unknown, most: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, most) : "");
const people = (value: unknown) => {
    const names = (Array.isArray(value) ? value : []).map((n) => words(n, 60)).filter(Boolean);
    return names.filter((name, i) => names.findIndex((n) => n.toLowerCase() === name.toLowerCase()) === i).slice(0, 12);
};

/** The events in a model's answer, or null when it was no answer at all. */
export function readHappened(answer: Record<string, unknown> | null, today: string): Happening[] | null {
    if (!answer || !Array.isArray(answer.events)) return null;
    return answer.events.slice(0, MOST).flatMap((raw): Happening[] => {
        const e = Object(raw) as Record<string, unknown>;
        const title = words(e.title, 200);
        if (!title) return [];
        const date = typeof e.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && !Number.isNaN(Date.parse(e.date)) && e.date <= today ? e.date : null;
        const winners = people(e.winners);
        return [{
            title,
            kind: KINDS.includes(e.kind as Kind) ? (e.kind as Kind) : null,
            outcome: OUTCOMES.includes(e.outcome as Outcome) ? (e.outcome as Outcome) : "some",
            season: whole(e.season, 999),
            episode: whole(e.episode, 9999),
            episodes: whole(e.episodes, 99),
            rating: whole(e.rating, 10),
            date,
            players: people([...(Array.isArray(e.players) ? e.players : []), ...winners]),
            winners,
            minutes: whole(e.minutes, 2880),
        }];
    });
}

/**
 * The last episode watched, going by what was said, where the person was, and
 * how many episodes there are. Null when it can't be worked out.
 */
export function episodeReached(said: Pick<Happening, "outcome" | "season" | "episode" | "episodes">, was: { season: number | null; episode: number | null }, show: ShowFacts): EpisodeRef | null {
    const counts = (show.seasonEpisodes ?? []).filter((n) => n > 0);
    const known = (at: EpisodeRef) => (counts.length === 0 || canTrack(at.season, at.episode, counts) ? at : null);
    const next = showProgress(was, counts)?.next ?? null;
    if (said.episode) return known({ season: said.season ?? next?.season ?? was.season ?? 1, episode: said.episode });
    if (counts.length === 0) return null;
    if (said.outcome === "finished") {
        const last = show.lastEpisode && canTrack(show.lastEpisode.season, show.lastEpisode.episode, counts) ? show.lastEpisode : { season: counts.length, episode: counts.at(-1)! };
        if (!said.season || said.season === last.season) return last;
        return said.season < last.season ? { season: said.season, episode: counts[said.season - 1] } : null;
    }
    let at: EpisodeRef | null = null;
    // "Three episodes of season 2" by somebody who was not in it yet starts at its first.
    let position = said.season && said.season !== was.season ? (said.season > 1 ? { season: said.season - 1, episode: counts[said.season - 2] ?? null } : { season: null, episode: null }) : was;
    for (let n = said.episodes ?? 1; n > 0; n--) {
        const step = showProgress(position, counts)?.next;
        if (!step) break;
        at = position = step;
    }
    return at;
}

/** Matches the names in a sentence to the people at home, by first name; anyone else is a guest. */
export function whoPlayed(said: Pick<Happening, "players" | "winners">, home: { id: string; name: string }[]): { userId?: string; guestName?: string; won: boolean }[] | undefined {
    if (said.players.length === 0) return undefined;
    const first = (name: string) => name.trim().split(/\s+/)[0].toLowerCase();
    const won = new Set(said.winners.map((n) => n.toLowerCase()));
    const seen = new Set<string>();
    return said.players.flatMap((name) => {
        const alike = home.filter((m) => m.name.toLowerCase() === name.toLowerCase() || first(m.name) === name.toLowerCase());
        const userId = alike.length === 1 ? alike[0].id : undefined;
        const key = userId ?? name.toLowerCase();
        if (seen.has(key)) return [];
        seen.add(key);
        return [{ ...(userId ? { userId } : { guestName: name }), won: won.has(name.toLowerCase()) }];
    });
}
