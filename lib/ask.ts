// lib/ask.ts — a question about the person's own library, as a filter.
//
// The AI server turns the words into an AskFilter and nothing else; what matches
// is worked out here from what the database says, and the model then only puts
// the matches in order and says why. Pure functions, so they can be tested.
import type { TitleDetails } from "@/db/schema";
import { fitFor } from "./game-night";
import { KIND_LABELS, KINDS, runtimeLabel, type Kind, type Status } from "./labels";
import { isAttention, isMood, MOOD_KEYS, MOODS, type Attention, type Mood } from "./moods";

export type AskFilter = {
    kinds: Kind[];
    /** Either of these fitting is enough, and more of them fitting is better. */
    genres: string[];
    moods: Mood[];
    attention: Attention | null;
    minMinutes: number | null;
    maxMinutes: number | null;
    players: number | null;
    /** `now`: on a service, Plex or the shelf. `own`: a copy. */
    have: "now" | "own" | "any";
    seen: "no" | "yes" | "any";
    fromYear: number | null;
    toYear: number | null;
    loved: boolean;
    /** Part of a name, or of an author's. */
    name: string;
    /** A title they want something similar to, which need not be in the library. */
    like: string;
    /** What it should be about, in words the other fields have no place for. */
    about: string;
    /** For everybody at home, not only the person asking. */
    together: boolean;
    sort: "fit" | "newest" | "oldest" | "shortest" | "longest";
};

const number = { type: ["integer", "null"] };

const MEANING_PROMPT = `like: the title they want something similar to ("something like Alien" gives "Alien"), and then name is "". Do not fill in kinds, genres or years from what you know of that title. If they say how it should differ, put that in moods or the other fields: "but lighter" gives moods funny, uplifting, cozy. Not said: "".
about: the story, subject or setting they describe, in their words, when no other field can hold it: "a show about a haunted lighthouse" gives "a haunted lighthouse". Leave out moods, lengths and kinds. Not said: "".
`;

/**
 * `genres` are the ones in the library, so the model cannot name one that would
 * match nothing. `meaning`: titles can be compared by meaning (lib/meanings.ts);
 * without that the model is not asked for what nothing could be done with.
 */
export const filterFormat = (genres: string[], meaning = false) => ({
    name: "library_filter",
    schema: {
        type: "object",
        properties: {
            kinds: { type: "array", items: { type: "string", enum: KINDS } },
            genres: { type: "array", items: { type: "string", ...(genres.length > 0 && { enum: genres }) }, maxItems: 6 },
            moods: { type: "array", items: { type: "string", enum: MOOD_KEYS }, maxItems: 3 },
            attention: { type: ["string", "null"], enum: ["easy", "full", null] },
            min_minutes: number,
            max_minutes: number,
            players: number,
            have: { type: "string", enum: ["now", "own", "any"] },
            seen: { type: "string", enum: ["no", "yes", "any"] },
            from_year: number,
            to_year: number,
            loved: { type: "boolean" },
            name: { type: "string" },
            ...(meaning && { like: { type: "string" }, about: { type: "string" } }),
            together: { type: "boolean" },
            sort: { type: "string", enum: ["fit", "newest", "oldest", "shortest", "longest"] },
        },
        required: ["kinds", "genres", "moods", "attention", "min_minutes", "max_minutes", "players", "have", "seen", "from_year", "to_year", "loved", "name", ...(meaning ? ["like", "about"] : []), "together", "sort"],
        additionalProperties: false,
    },
});

export const filterPrompt = (genres: string[], year: number, meaning = false) => `You turn a question about someone's own library of films, shows, games and books into a search filter. Do not answer the question. Fill in only what the question says or plainly means; leave the rest at its "not said" value.

kinds: any of ${KINDS.join(", ")}. "Watch" means movie and tv; "play" means video_game and board_game; "read" means book and comic. Not said: [].
genres: only from this list: ${genres.join(", ")}. Not said: [].
moods: only from: ${MOOD_KEYS.join(", ")}. Not said: [].
attention: "easy" for something to half watch, "full" for something to concentrate on. Not said: null.
min_minutes, max_minutes: the length of one sitting: a film, one episode of a show, one game. "Short" is at most 100 for a film, 30 for a show or board game. Not said: null.
players: how many people will play. Not said: null.
have: "own" if they ask what they own or have on the shelf; "now" if they want something they can start, which is usual; "any" if it does not matter.
seen: "no" if they want something to watch, play or read now ("something funny for tonight"), or something they have not got to yet; "yes" if they ask about what they have watched, played or read before; "any" if they ask about their favourites, or about everything they have.
from_year, to_year: when it came out; this year is ${year}. Not said: null.
loved: true only if they ask for favourites or what they rated highly.
name: part of a title or an author's name, if they give one. Not said: "".
${meaning ? MEANING_PROMPT : ""}together: true if it is for "us" or "both of us" at home.
sort: "fit" unless they ask for the newest, oldest, shortest or longest.

Answer with JSON only.`;

const list = <T,>(value: unknown, keep: (item: unknown) => item is T) => (Array.isArray(value) ? [...new Set(value.filter(keep))] : []);
const whole = (value: unknown, least: number, most: number) => (typeof value === "number" && Number.isInteger(value) && value >= least && value <= most ? value : null);
const oneOf = <T extends string>(value: unknown, all: readonly T[], otherwise: T): T => (all.includes(value as T) ? (value as T) : otherwise);

const words = (value: unknown) => (typeof value === "string" ? value.trim().slice(0, 100) : "");

export function readFilter(answer: Record<string, unknown> | null, genres: string[]): AskFilter | null {
    if (!answer) return null;
    const like = words(answer.like);
    const name = words(answer.name);
    return {
        kinds: list(answer.kinds, (k): k is Kind => KINDS.includes(k as Kind)),
        genres: list(answer.genres, (g): g is string => genres.includes(g as string)),
        moods: list(answer.moods, isMood),
        attention: isAttention(answer.attention) && answer.attention !== "normal" ? answer.attention : null,
        minMinutes: whole(answer.min_minutes, 1, 6000),
        maxMinutes: whole(answer.max_minutes, 1, 6000),
        players: whole(answer.players, 1, 99),
        have: oneOf(answer.have, ["now", "own", "any"], "any"),
        seen: oneOf(answer.seen, ["no", "yes", "any"], "any"),
        fromYear: whole(answer.from_year, 1800, 2200),
        toYear: whole(answer.to_year, 1800, 2200),
        loved: answer.loved === true,
        // "Like Alien" is not a search for Alien, whichever field the model also put it in.
        name: like && plain(like).includes(plain(name)) ? "" : name,
        like,
        about: words(answer.about),
        together: answer.together === true,
        sort: oneOf(answer.sort, ["fit", "newest", "oldest", "shortest", "longest"], "fit"),
    };
}

/** The filter in words, so that a person can see how they were understood. */
export function describeFilter(f: AskFilter): string[] {
    const years = f.fromYear && f.toYear ? (f.fromYear === f.toYear ? `${f.fromYear}` : `${f.fromYear} to ${f.toYear}`) : f.fromYear ? `${f.fromYear} or later` : f.toYear ? `${f.toYear} or earlier` : null;
    return [
        ...f.kinds.map((k) => `${KIND_LABELS[k]}s`),
        ...f.moods.map((m) => MOODS[m]),
        ...f.genres,
        f.attention === "easy" ? "Easy to follow" : f.attention === "full" ? "Needs attention" : null,
        f.minMinutes && `At least ${runtimeLabel(f.minMinutes)}`,
        f.maxMinutes && `Up to ${runtimeLabel(f.maxMinutes)}`,
        f.players && `${f.players} ${f.players === 1 ? "player" : "players"}`,
        years,
        f.name && `“${f.name}”`,
        f.like && `Like ${f.like}`,
        f.about && `About ${f.about}`,
        f.loved && "Favourites and high ratings",
        f.have === "own" ? "Owned" : f.have === "now" ? "Ready to start" : null,
        f.seen === "no" ? "Not finished before" : f.seen === "yes" ? "Finished" : null,
        f.together && "For all of you",
    ].filter((x): x is string => Boolean(x));
}

export type AskRow = {
    id: string;
    kind: Kind;
    name: string;
    year: number | null;
    genres: string[];
    runtimeMinutes: number | null;
    details: TitleDetails;
    moods: Mood[];
    attention: Attention | null;
    status: Status | null;
    rating: number | null;
    isFavorite: boolean;
    /** What the rest of the household has done with it. */
    others: (Status | null)[];
    owned: boolean;
    ready: boolean;
};

/** What suggests a mood in a title the AI server has not labelled yet. */
const MOOD_GENRES: Partial<Record<Mood, string[]>> = {
    funny: ["Comedy"],
    cozy: ["Family", "Animation"],
    romantic: ["Romance"],
    exciting: ["Action", "Action & Adventure", "Adventure", "Shooter"],
    tense: ["Thriller", "Mystery", "Crime"],
    scary: ["Horror"],
    thoughtful: ["Drama", "Documentary"],
    epic: ["Fantasy", "History", "War"],
};

const plain = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * How many of the moods and genres asked for a title has, or null when it has
 * none of them. Next to a title to compare with they only say how it should
 * differ ("but lighter"), so there having none counts against it and no more.
 */
function fitOf(row: AskRow, f: AskFilter, compared: boolean): number | null {
    if (f.moods.length === 0 && f.genres.length === 0) return 0;
    const mood = f.moods.filter((m) => (row.moods.length > 0 ? row.moods.includes(m) : MOOD_GENRES[m]?.some((g) => row.genres.includes(g)))).length;
    const genre = f.genres.filter((g) => row.genres.includes(g)).length;
    return mood + genre === 0 && !compared ? null : (mood * 3) / Math.max(1, f.moods.length) + (genre * 2) / Math.max(1, f.genres.length);
}

/** How many of the matches the model chooses from, and how many of the closest in meaning count as matches. */
export const SHORTLIST = 30;
/** Being closest in meaning outweighs any one of the other preferences. */
const MEANING_WEIGHT = 6;

/**
 * Everything in the library that the filter allows, best first. Every title is
 * more or less close in meaning to what was asked, so with `closeness` only the
 * closest are matches, and one that was never read is not.
 */
export function matching<T extends AskRow>(rows: T[], f: AskFilter, closeness?: Map<string, number>): T[] {
    const words = plain(f.name).split(/\s+/).filter(Boolean);
    const scored = rows.flatMap((row) => {
        if (f.kinds.length > 0 && !f.kinds.includes(row.kind)) return [];
        if (f.have === "own" ? !row.owned : f.have === "now" && !row.ready) return [];
        const everyone = f.together ? [row.status, ...row.others] : [row.status];
        if (f.seen === "yes" && !everyone.includes("finished")) return [];
        if (f.seen === "no" && everyone.some((s) => s === "finished" || s === "dropped")) return [];
        if (f.players && !fitFor(row.details, f.players)) return [];
        if (f.fromYear && (!row.year || row.year < f.fromYear)) return [];
        if (f.toYear && (!row.year || row.year > f.toYear)) return [];
        if (f.loved && !row.isFavorite && (row.rating ?? 0) < 8) return [];
        if (words.length > 0) {
            const text = plain(`${row.name} ${row.details.authors?.join(" ") ?? ""}`);
            if (!words.every((w) => text.includes(w))) return [];
        }
        // A video game or a book has no sitting, so a length says nothing about it.
        const minutes = row.kind === "movie" || row.kind === "tv" || row.kind === "board_game" ? row.runtimeMinutes : null;
        if (minutes && ((f.maxMinutes && minutes > f.maxMinutes) || (f.minMinutes && minutes < f.minMinutes))) return [];
        const fit = fitOf(row, f, Boolean(closeness && f.like));
        if (fit === null) return [];
        const close = closeness?.get(row.id) ?? -Infinity;
        if (closeness && close === -Infinity) return [];

        let score = fit;
        if (!minutes && (f.maxMinutes || f.minMinutes)) score -= 1;
        if (f.attention) score += row.attention === f.attention ? 1.5 : row.attention ? -1.5 : 0;
        if (f.players && fitFor(row.details, f.players) === "best") score += 1;
        score += { queued: 1.5, in_progress: 0.5, paused: 0, finished: -0.5, dropped: -3, none: 0 }[row.status ?? "none"];
        if (f.together && row.others.includes("queued")) score += 1;
        if (row.isFavorite) score += 0.5;
        if (row.rating) score += (row.rating - 6) / 4;
        return [{ row, score, close }];
    });
    let best = scored;
    if (closeness) {
        // How far apart two titles are differs between models, so what counts is the place between the farthest and the closest.
        const all = scored.map((s) => s.close);
        const [least, most] = [Math.min(...all), Math.max(...all)];
        for (const s of scored) s.score += most > least ? (MEANING_WEIGHT * (s.close - least)) / (most - least) : 0;
        best = scored.sort((a, b) => b.score - a.score).slice(0, SHORTLIST);
    }
    const by: Record<AskFilter["sort"], (a: T, b: T) => number> = {
        fit: () => 0,
        newest: (a, b) => (b.year ?? 0) - (a.year ?? 0),
        oldest: (a, b) => (a.year ?? 9999) - (b.year ?? 9999),
        shortest: (a, b) => (a.runtimeMinutes ?? 9999) - (b.runtimeMinutes ?? 9999),
        longest: (a, b) => (b.runtimeMinutes ?? 0) - (a.runtimeMinutes ?? 0),
    };
    return best.sort((a, b) => by[f.sort](a.row, b.row) || b.score - a.score || a.row.name.localeCompare(b.row.name)).map((s) => s.row);
}

// ---------------------------------------------------------------------------
// Choosing among the matches
// ---------------------------------------------------------------------------

export const PICKS = 8;

export const PICK_FORMAT = {
    name: "picks",
    schema: {
        type: "object",
        properties: {
            picks: {
                type: "array",
                maxItems: PICKS,
                items: { type: "object", properties: { number: { type: "integer" }, reason: { type: "string" } }, required: ["number", "reason"], additionalProperties: false },
            },
        },
        required: ["picks"],
        additionalProperties: false,
    },
};

export const PICK_PROMPT = `Someone asked a question about their own library. Below is a numbered list of what matches. Choose up to ${PICKS} that answer it best, best first, by their numbers.

For each, give the reason in one plain sentence of at most 18 words, written to them as "you", saying how it fits what they asked. Use only what the list says about it. Do not mention the list, numbers, or where to watch it. Leave out any that do not really fit.

Answer with JSON only: {"picks": [{"number": 1, "reason": ""}]}`;

export function pickLine(row: AskRow & { overview: string | null }, i: number): string {
    const facts = [row.year, KIND_LABELS[row.kind], runtimeLabel(row.runtimeMinutes), row.genres.slice(0, 4).join("/"), row.moods.map((m) => MOODS[m]).join("/"), row.rating && `they rated it ${row.rating}/10`].filter(Boolean);
    return `${i + 1}. ${row.name} (${facts.join(", ")})${row.overview ? `: ${row.overview.replace(/\s+/g, " ").slice(0, 200)}` : ""}`;
}

/** The model's choice from `count` matches as positions in the list. Numbers that are not on it are dropped. */
export function readPicks(answer: Record<string, unknown> | null, count: number): { at: number; reason: string | null }[] {
    if (!Array.isArray(answer?.picks)) return [];
    const seen = new Set<number>();
    return answer.picks.flatMap((raw: unknown) => {
        const { number: n, reason } = (raw ?? {}) as Record<string, unknown>;
        if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > count || seen.has(n)) return [];
        seen.add(n);
        return [{ at: n - 1, reason: typeof reason === "string" ? reason.replace(/\s+/g, " ").trim().slice(0, 200) || null : null }];
    });
}
