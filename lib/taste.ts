// lib/taste.ts — works out what a person likes from their library, and ranks
// what the sources call similar. No database and no network, so it can be tested.
//
// Every entry gets a weight from about -1 (disliked) to 1 (loved). The
// best-liked titles become seeds; TMDB and IGDB say what is similar to each
// one; a title near several seeds, in genres the person likes, ranks first.
import type { Kind, Source, Status } from "./labels";
import { readJson } from "./read-json";

export type TasteTitle = {
    kind: Kind;
    source: Source;
    sourceId: string;
    name: string;
    genres: string[];
    /** Empty for a suggestion the person asked for more like, which is in nobody's library yet. */
    status?: Status | null;
    rating?: number | null;
    isFavorite?: boolean;
    feedback?: "more_like_this" | "not_interested";
};

export type Seed = TasteTitle & { weight: number };

/** Something a source says is similar to a seed. */
export type Similar = {
    kind: "movie" | "tv" | "video_game";
    source: "tmdb" | "igdb";
    sourceId: string;
    name: string;
    releaseDate: string | null;
    genres: string[];
    /** What the source's own users think, out of 10. */
    score: number | null;
    votes: number;
};

export type Ranked = Similar & { value: number; seeds: Seed[] };

export const keyOf = (t: { source: string; kind: string; sourceId: string }) => `${t.source}:${t.kind}:${t.sourceId}`;

const STATUS_WEIGHT: Record<Status | "none", number> = {
    in_progress: 0.4,
    finished: 0.35,
    queued: 0.25,
    paused: 0.1,
    none: 0.1,
    dropped: -0.6,
};

export function weightOf(t: TasteTitle): number {
    if (t.feedback === "more_like_this") return 1.2;
    if (t.feedback === "not_interested") return -0.4;
    // A rating says more than a status does.
    const weight = t.rating ? (t.rating - 5) / 5 : STATUS_WEIGHT[t.status ?? "none"];
    return t.isFavorite ? Math.max(weight, 0.9) : weight;
}

/**
 * The titles to look for more like: the best liked of each half (films and
 * shows, games). The small random part means that a library with few ratings
 * does not start from the same titles every time.
 */
export function chooseSeeds(taste: TasteTitle[], perHalf = 10, random: () => number = Math.random): Seed[] {
    const ranked = taste
        .map((t) => ({ seed: { ...t, weight: weightOf(t) }, order: weightOf(t) + random() * 0.2 }))
        .filter(({ seed }) => seed.weight > 0)
        .sort((a, b) => b.order - a.order)
        .map(({ seed }) => seed);
    return [
        ...ranked.filter((s) => s.kind === "movie" || s.kind === "tv").slice(0, perHalf),
        ...ranked.filter((s) => s.kind === "video_game").slice(0, perHalf),
    ];
}

/** TMDB pairs genres up for shows ("Action & Adventure"), so split them to compare with films. */
const genreKeys = (t: { kind: Kind; genres: string[] }) => {
    const half = t.kind === "video_game" ? "game" : "screen";
    return t.genres.flatMap((g) => g.split(" & ")).map((g) => `${half}:${g === "Sci-Fi" ? "Science Fiction" : g}`);
};

/** How much the person likes each genre, from -1 to 1 against their strongest. */
export function genreTaste(taste: TasteTitle[]): Map<string, number> {
    const totals = new Map<string, number>();
    for (const t of taste) for (const key of genreKeys(t)) totals.set(key, (totals.get(key) ?? 0) + weightOf(t));
    // Games and films are scaled apart: a big library of one must not drown the other.
    for (const half of ["game:", "screen:"]) {
        const keys = [...totals.keys()].filter((k) => k.startsWith(half));
        const most = Math.max(...keys.map((k) => Math.abs(totals.get(k)!)), 0);
        if (most > 0) for (const k of keys) totals.set(k, totals.get(k)! / most);
    }
    return totals;
}

/** How well a title's genres suit one taste, from -1 to 1. A title with no genres is neither here nor there. */
export function genreFit(title: { kind: Kind; genres: string[] }, taste: Map<string, number>): number {
    const keys = genreKeys(title);
    return keys.length ? keys.reduce((sum, k) => sum + (taste.get(k) ?? 0), 0) / keys.length : 0;
}

/**
 * Titles in the order they suit everybody. The one who would like it least counts
 * most, so nobody sits through something only the other enjoys, and a title
 * somebody would rather not see is left out.
 */
export function suitEveryone<T extends { kind: Kind; genres: string[] }>(titles: T[], tastes: Map<string, number>[]): T[] {
    return titles
        .map((title) => {
            const fits = tastes.map((taste) => genreFit(title, taste));
            const least = Math.min(...fits);
            return { title, least, value: least + fits.reduce((a, b) => a + b, 0) / fits.length / 2 };
        })
        .filter((t) => t.least >= 0)
        .sort((a, b) => b.value - a.value)
        .map((t) => t.title);
}

/** Merges every seed's similar titles and ranks them, leaving out `exclude` and anything not out by `today`. */
export function rankSimilar(found: { seed: Seed; similar: Similar[] }[], taste: TasteTitle[], exclude: Set<string>, today: string): Ranked[] {
    const genres = genreTaste(taste);
    const merged = new Map<string, { title: Similar; parts: { seed: Seed; value: number }[] }>();
    for (const { seed, similar } of found) {
        similar.forEach((title, position) => {
            const key = keyOf(title);
            if (exclude.has(key) || !title.releaseDate || title.releaseDate > today) return;
            const at = merged.get(key) ?? { title, parts: [] };
            if (at.parts.some((p) => keyOf(p.seed) === keyOf(seed))) return;
            // Sources list the closest match first.
            at.parts.push({ seed, value: seed.weight / (1 + position / 10) });
            merged.set(key, at);
        });
    }
    return [...merged.values()]
        .map(({ title, parts }) => {
            parts.sort((a, b) => b.value - a.value);
            const genre = genreFit(title, genres);
            // A score from a handful of people says little.
            const quality = title.score === null ? 0 : ((title.score - 6.5) / 3.5) * Math.min(1, title.votes / 100);
            const value = parts.reduce((sum, p) => sum + p.value, 0) + genre * 0.5 + quality * 0.5;
            return { ...title, value, seeds: parts.map((p) => p.seed) };
        })
        .sort((a, b) => b.value - a.value);
}

/**
 * The best `count`, mixed: no kind takes more than its share while others have
 * something to offer, and no one seed is behind more than a few of them.
 */
export function pickMixed(ranked: Ranked[], count: number, perSeed = 3): Ranked[] {
    const kinds = new Set(ranked.map((r) => r.kind)).size || 1;
    const share = Math.ceil(count / kinds);
    const picked: Ranked[] = [];
    const byKind = new Map<string, number>();
    const bySeed = new Map<string, number>();
    const take = (r: Ranked) => {
        picked.push(r);
        byKind.set(r.kind, (byKind.get(r.kind) ?? 0) + 1);
        bySeed.set(keyOf(r.seeds[0]), (bySeed.get(keyOf(r.seeds[0])) ?? 0) + 1);
    };
    for (const r of ranked) {
        if (picked.length < count && (byKind.get(r.kind) ?? 0) < share && (bySeed.get(keyOf(r.seeds[0])) ?? 0) < perSeed) take(r);
    }
    for (const r of ranked) if (picked.length < count && !picked.includes(r)) take(r);
    // Take turns: the best of each kind, then the second of each, so that no kind sits at the bottom.
    picked.sort((a, b) => b.value - a.value);
    const turn = new Map(picked.map((p) => [p, picked.filter((other) => other.kind === p.kind).indexOf(p)]));
    return picked.sort((a, b) => turn.get(a)! - turn.get(b)! || b.value - a.value);
}

/** One or two short sentences on why a title was suggested. */
export function reasonFor(seeds: Seed[]): string {
    const [first, second] = seeds;
    const game = first.kind === "video_game";
    const why = first.feedback === "more_like_this"
        ? `You asked for more like ${first.name}`
        : first.rating && first.rating >= 6
          ? `You rated ${first.name} ${first.rating} out of 10`
          : first.isFavorite
            ? `${first.name} is one of your favourites`
            : first.status === "finished"
              ? `You finished ${first.name}`
              : first.status === "in_progress"
                ? `You are ${game ? "playing" : "watching"} ${first.name}`
                : first.status === "queued"
                  ? `${first.name} is in your queue`
                  : `${first.name} is in your library`;
    return second ? `${why}. Also similar to ${second.name}.` : `${why}.`;
}

// ---------------------------------------------------------------------------
// Answers from the AI server
// ---------------------------------------------------------------------------

/** The longest request a person can type. */
export const ASK_LENGTH = 300;

export type AiPick = { name: string; kind: Kind; year: number | null; reason: string | null };

const AI_KINDS: Record<string, AiPick["kind"]> = { movie: "movie", film: "movie", tv: "tv", show: "tv", series: "tv", game: "video_game", video_game: "video_game", board_game: "board_game", book: "book", comic: "comic" };

export const SUGGEST_FORMAT = {
    name: "suggestions",
    schema: {
        type: "object",
        properties: {
            suggestions: {
                type: "array",
                maxItems: 12,
                items: {
                    type: "object",
                    properties: { title: { type: "string" }, type: { type: "string", enum: ["movie", "tv", "game", "board_game", "book", "comic"] }, year: { type: ["integer", "null"] }, reason: { type: "string" } },
                    required: ["title", "type", "year", "reason"],
                    additionalProperties: false,
                },
            },
        },
        required: ["suggestions"],
        additionalProperties: false,
    },
};

/**
 * The picks in a model's answer. Models wrap JSON in thinking, prose and code
 * fences whatever they are told, so find the object and check every field.
 * Null when there is no readable answer at all.
 */
export function parseAiAnswer(answer: string): AiPick[] | null {
    const list = readJson(answer)?.suggestions;
    if (!Array.isArray(list)) return null;
    return list.flatMap((raw): AiPick[] => {
        const item = (raw ?? {}) as Record<string, unknown>;
        const kind = AI_KINDS[String(item.type).toLowerCase()];
        const name = typeof item.title === "string" ? item.title.trim().slice(0, 200) : "";
        if (!kind || !name) return [];
        const year = Number(item.year);
        const reason = typeof item.reason === "string" ? item.reason.replace(/\s+/g, " ").trim().slice(0, 300) : "";
        return [{ name, kind, year: Number.isInteger(year) && year > 1870 ? year : null, reason: reason || null }];
    });
}

const plain = (name: string) => name.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** The search result that is the title a model named, or null: a model can invent titles, and a near miss is worse than none. */
export function matchPick<T extends { kind: string; name: string; year: number | null }>(pick: AiPick, results: T[]): T | null {
    const same = results.filter((r) => r.kind === pick.kind && plain(r.name) === plain(pick.name));
    if (pick.year === null) return same[0] ?? null;
    const near = same.find((r) => r.year !== null && Math.abs(r.year - pick.year!) <= 1);
    // With only one title of that name, a wrong year is the model's slip.
    return near ?? (same.length === 1 ? same[0] : null);
}
