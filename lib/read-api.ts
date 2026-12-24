// lib/read-api.ts — the answer GET /api/read/watchlist gives Jarvis.
//
// Jarvis was built against Watchlist's read API, so this keeps that API's field
// names and status words ("want_to_watch", "completed") even where this app
// uses others. docs/read-api.md is the contract: add fields freely, but do not
// rename or remove one. No database access here, so the tests can import it.
import { createHash, timingSafeEqual } from "node:crypto";
import type { TitleDetails } from "@/db/schema";
import { today, type Kind, type Source, type Status } from "./labels";
import { airing, showProgress } from "./progress";
import type { Where } from "./queries";

// ---------------------------------------------------------------------------
// Who may ask, and about whom
// ---------------------------------------------------------------------------

export type TokenCheck = "ok" | "missing_config" | "unauthorized";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** The token arrives as `Authorization: Bearer …` or `X-Api-Key: …`. */
export function checkReadToken(headers: Headers, configured = process.env.READ_API_TOKEN): TokenCheck {
    const expected = (configured ?? "").trim();
    if (expected.length < 16) return "missing_config";
    const bearer = headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    const given = (bearer ?? headers.get("x-api-key") ?? "").trim();
    return timingSafeEqual(digest(given), digest(expected)) ? "ok" : "unauthorized";
}

const list = (value: string | undefined) => (value ?? "").split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);

type ReadEnv = Record<string, string | undefined>;

/** Whose library is read when the request names nobody: READ_API_DEFAULT_USER, or the first administrator. */
export const defaultUser = (env: ReadEnv): string | null => list(env.READ_API_DEFAULT_USER)[0] ?? list(env.ADMIN_EMAILS)[0] ?? null;

/**
 * The token is one shared secret, so it opens only the default user's library
 * and those named in READ_API_ALLOWED_USERS, by email or id.
 */
export function isReadable(user: { id: string; email: string; legacyId: string | null }, env: ReadEnv): boolean {
    const allowed = [defaultUser(env), ...list(env.READ_API_ALLOWED_USERS)];
    return [user.id, user.email, user.legacyId].some((ref) => ref !== null && allowed.includes(ref.toLowerCase()));
}

// ---------------------------------------------------------------------------
// The query string
// ---------------------------------------------------------------------------

export const KINDS_BY_TYPE: Record<string, Kind[]> = {
    video: ["movie", "tv"],
    movie: ["movie"],
    tv: ["tv"],
    game: ["video_game"],
    board_game: ["board_game"],
    book: ["book"],
    comic: ["comic"],
    all: ["movie", "tv", "video_game", "board_game", "book", "comic"],
};

export const flag = (value: string | null, fallback: boolean) => (value === null ? fallback : !["0", "false", "no"].includes(value.toLowerCase()));

// ---------------------------------------------------------------------------
// The answer
// ---------------------------------------------------------------------------

export const KIND_WORDS = { movie: "movie", tv: "tv", video_game: "game", board_game: "board_game", book: "book", comic: "comic" } as const;

export const STATUS_WORDS = {
    queued: "want_to_watch",
    in_progress: "watching",
    paused: "on_hold",
    finished: "completed",
    dropped: "dropped",
} as const;

/** Titles with no status: owned or saved, with no plan to start them. */
const NO_STATUS = "in_library";

export type ReadEntry = {
    id: string;
    titleId: string;
    kind: Kind;
    source: Source;
    sourceId: string;
    name: string;
    year: number | null;
    genres: string[];
    overview: string | null;
    posterUrl: string | null;
    runtimeMinutes: number | null;
    details: TitleDetails;
    /** The source's public score, out of 10. */
    score: number | null;
    status: Status | null;
    rating: number | null;
    review: string | null;
    tags: string[];
    isFavorite: boolean;
    season: number | null;
    episode: number | null;
    finishedAt: Date | null;
    timesFinished: number;
    addedAt: Date;
    updatedAt: Date;
    plexRequested: boolean;
};

const shorten = (text: string | null, max: number) => (!text ? null : text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);
const unique = (names: string[]) => [...new Set(names)];
const tmdbId = (e: ReadEntry) => (e.source === "tmdb" ? Number(e.sourceId) : null);
const tmdbType = (e: ReadEntry) => (e.kind === "movie" || e.kind === "tv" ? e.kind : null);

function base(e: ReadEntry) {
    return {
        id: e.id,
        title: e.name,
        kind: KIND_WORDS[e.kind],
        tmdb_type: tmdbType(e),
        tmdb_id: tmdbId(e),
        source: e.source,
        source_id: e.sourceId,
        path: `/title/${e.titleId}`,
        year: e.year,
        genres: e.genres,
        description: shorten(e.overview, 300),
        poster_url: e.posterUrl,
        watch_status: e.status ? STATUS_WORDS[e.status] : NO_STATUS,
        is_favorite: e.isFavorite,
        rating: e.rating,
        review: shorten(e.review, 500),
        tags: e.tags,
        date_watched: e.finishedAt?.toISOString() ?? null,
        rewatch_count: Math.max(0, e.timesFinished - 1),
        added_at: e.addedAt.toISOString(),
        updated_at: e.updatedAt.toISOString(),
    };
}

/** Plex has its own flag, so it is not repeated among the streaming services. */
function availability(where: Where | undefined) {
    const services = where?.services ?? [];
    const copies = where?.copies ?? [];
    const streaming = services.filter((s) => s.type !== "rent" && s.type !== "buy");
    return {
        plex: where?.onPlex ?? false,
        physical: unique(copies.filter((c) => c.medium === "physical").map((c) => c.format)),
        digital: unique(copies.filter((c) => c.medium === "digital").map((c) => c.format)),
        subscribed: unique(streaming.filter((s) => s.mine).map((s) => s.name)),
        stream: unique(streaming.map((s) => s.name)),
        rent_or_buy: unique(services.filter((s) => s.type === "rent" || s.type === "buy").map((s) => s.name)),
    };
}

function candidate(e: ReadEntry, where: Where | undefined) {
    const show = e.kind === "tv";
    const next = show ? showProgress(e, e.details.seasonEpisodes)?.next : null;
    return {
        ...base(e),
        plex_requested: e.plexRequested,
        availability: availability(where),
        runtime_minutes: e.runtimeMinutes,
        tmdb_rating: e.source === "tmdb" ? e.score : null,
        seasons: (show && e.details.seasons) || null,
        episodes: (show && e.details.episodes) || null,
        show_status: (show && e.details.showStatus) || null,
        last_watched: show && e.season && e.episode ? { season: e.season, episode: e.episode } : null,
        next_episode: next && airing(next, e.details, [], today()).aired ? next : null,
    };
}

function taste(entries: ReadEntry[]) {
    const genres = new Map<string, number>();
    for (const e of entries) for (const g of e.genres) genres.set(g, (genres.get(g) ?? 0) + 1);
    const rated = entries.filter((e) => e.rating !== null) as (ReadEntry & { rating: number })[];
    const short = (e: ReadEntry) => ({ title: e.name, type: KIND_WORDS[e.kind], tmdb_id: tmdbId(e) });
    return {
        favorite_genres: [...genres].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 10),
        average_rating: rated.length ? Math.round((rated.reduce((sum, e) => sum + e.rating, 0) / rated.length) * 10) / 10 : 0,
        total_rated: rated.length,
        top_rated: rated.filter((e) => e.rating >= 8).sort((a, b) => b.rating - a.rating).slice(0, 10).map((e) => ({ ...short(e), rating: e.rating })),
        favorites: entries.filter((e) => e.isFavorite).slice(0, 10).map(short),
        recently_watched: entries
            .filter((e) => e.status === "finished" && e.finishedAt)
            .sort((a, b) => b.finishedAt!.getTime() - a.finishedAt!.getTime())
            .slice(0, 10)
            .map((e) => ({ ...short(e), date_watched: e.finishedAt!.toISOString() })),
    };
}

export type ReadSnapshot = {
    user: { id: string; name: string; email: string };
    household: { region: string; hasPlex: boolean };
    /** The subscriptions the household pays for. */
    subscriptions: { source: "tmdb" | "xbox" | "playstation"; sourceId: string; name: string }[];
    entries: ReadEntry[];
    where: Map<string, Where>;
    filters: { type: string; enrich: boolean; history: boolean; library: boolean };
};

export function readAnswer({ user, household, subscriptions, entries, where, filters }: ReadSnapshot, now = new Date()) {
    const isDone = (e: ReadEntry) => e.status === "finished" || e.status === "dropped";
    const queue = entries
        .filter((e) => e.status !== null && !isDone(e))
        .sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || b.addedAt.getTime() - a.addedAt.getTime())
        .map((e) => candidate(e, where.get(e.titleId)));
    const when = (e: ReadEntry) => (e.finishedAt ?? e.updatedAt).getTime();
    const history = entries.filter(isDone).sort((a, b) => when(b) - when(a)).map(base);
    const library = entries
        .filter((e) => e.status === null)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((e) => candidate(e, where.get(e.titleId)));

    const byStatus: Record<string, number> = {};
    for (const e of entries) {
        const word = e.status ? STATUS_WORDS[e.status] : NO_STATUS;
        byStatus[word] = (byStatus[word] ?? 0) + 1;
    }

    return {
        generated_at: now.toISOString(),
        user: {
            ...user,
            has_plex: household.hasPlex,
            subscriptions: subscriptions.filter((s) => s.source === "tmdb").map((s) => ({ id: Number(s.sourceId), name: s.name })),
            game_subscriptions: subscriptions.filter((s) => s.source !== "tmdb").map((s) => s.name),
        },
        region: household.region,
        filters,
        counts: {
            total: entries.length,
            queue: queue.length,
            history: history.length,
            library: library.length,
            by_status: byStatus,
            in_plex: queue.filter((q) => q.availability.plex).length,
            on_subscriptions: queue.filter((q) => q.availability.subscribed.length > 0).length,
        },
        taste: taste(entries),
        queue,
        ...(filters.history ? { history } : {}),
        ...(filters.library ? { library } : {}),
    };
}
