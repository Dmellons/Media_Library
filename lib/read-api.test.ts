import assert from "node:assert/strict";
import { test } from "node:test";
import { checkReadToken, defaultUser, isReadable, readAnswer, type ReadEntry, type ReadSnapshot } from "./read-api";

const TOKEN = "a-long-enough-token";
const day = (n: number) => new Date(Date.UTC(2026, 0, n));

const entry = (over: Partial<ReadEntry>): ReadEntry => ({
    id: `entry-${over.name}`, titleId: `title-${over.name}`, kind: "movie", source: "tmdb", sourceId: "1", name: "A film", year: 2020,
    genres: [], overview: null, posterUrl: null, runtimeMinutes: null, details: {}, score: null, status: "queued", rating: null,
    review: null, tags: [], isFavorite: false, season: null, episode: null, finishedAt: null, timesFinished: 0,
    addedAt: day(1), updatedAt: day(1), plexRequested: false, ...over,
});

const answer = (entries: ReadEntry[], over: Partial<ReadSnapshot> = {}) => readAnswer({
    user: { id: "u1", name: "Alex Example", email: "alex@example.com" },
    household: { region: "US", hasPlex: true },
    subscriptions: [],
    entries,
    where: new Map(),
    filters: { type: "video", enrich: true, history: true, library: false },
    ...over,
});

test("the token is read from either header, and a short or missing one turns the API off", () => {
    assert.equal(checkReadToken(new Headers({ authorization: `Bearer ${TOKEN}` }), TOKEN), "ok");
    assert.equal(checkReadToken(new Headers({ authorization: `bearer ${TOKEN}` }), TOKEN), "ok");
    assert.equal(checkReadToken(new Headers({ "x-api-key": TOKEN }), TOKEN), "ok");
    assert.equal(checkReadToken(new Headers({ authorization: "Bearer wrong" }), TOKEN), "unauthorized");
    assert.equal(checkReadToken(new Headers({ authorization: `Basic ${TOKEN}` }), TOKEN), "unauthorized");
    assert.equal(checkReadToken(new Headers(), TOKEN), "unauthorized");
    assert.equal(checkReadToken(new Headers(), ""), "missing_config");
    assert.equal(checkReadToken(new Headers({ "x-api-key": "short" }), "short"), "missing_config");
});

test("the token opens the default user and those listed, and nobody else", () => {
    const user = { id: "u1", email: "alex@example.com", legacyId: "OldId" };
    assert.equal(defaultUser({ ADMIN_EMAILS: " Alex@example.com, other@example.com" }), "alex@example.com");
    assert.equal(defaultUser({ READ_API_DEFAULT_USER: "sam@example.com", ADMIN_EMAILS: "alex@example.com" }), "sam@example.com");
    assert.equal(isReadable(user, { ADMIN_EMAILS: "alex@example.com" }), true);
    assert.equal(isReadable(user, { ADMIN_EMAILS: "someone@example.com,alex@example.com" }), false);
    assert.equal(isReadable(user, { READ_API_DEFAULT_USER: "sam@example.com", READ_API_ALLOWED_USERS: "x, oldid" }), true);
    assert.equal(isReadable({ ...user, legacyId: null }, {}), false);
});

test("statuses keep Watchlist's words, and only unfinished titles are candidates", () => {
    const got = answer([
        entry({ name: "Queued" }),
        entry({ name: "Started", status: "in_progress" }),
        entry({ name: "Paused", status: "paused" }),
        entry({ name: "Done", status: "finished" }),
        entry({ name: "Given up", status: "dropped" }),
        entry({ name: "Just owned", status: null }),
    ]);
    assert.deepEqual(got.queue.map((q) => q.watch_status).sort(), ["on_hold", "want_to_watch", "watching"]);
    assert.deepEqual(got.history?.map((h) => h.watch_status).sort(), ["completed", "dropped"]);
    assert.deepEqual(got.counts.by_status, { want_to_watch: 1, watching: 1, on_hold: 1, completed: 1, dropped: 1, in_library: 1 });
    assert.equal(got.counts.total, 6);
    assert.equal("library" in got, false);
});

test("history and library are lists only when asked for", () => {
    const filters = { type: "all", enrich: true, history: false, library: true };
    const got = answer([entry({ name: "Done", status: "finished" }), entry({ name: "Just owned", status: null })], { filters });
    assert.equal("history" in got, false);
    assert.equal(got.counts.history, 1);
    assert.deepEqual(got.library?.map((l) => l.title), ["Just owned"]);
});

test("the queue is favourites first, then the most recently added", () => {
    const got = answer([entry({ name: "Old", addedAt: day(1) }), entry({ name: "New", addedAt: day(5) }), entry({ name: "Loved", addedAt: day(2), isFavorite: true })]);
    assert.deepEqual(got.queue.map((q) => q.title), ["Loved", "New", "Old"]);
});

test("availability separates Plex, discs, paid-for services, other services and rentals", () => {
    const service = (name: string, type: "stream" | "ads" | "rent" | "buy", mine: boolean) => ({ providerId: name, name, logoUrl: null, type, mine });
    const where = new Map([["title-Film", {
        onPlex: true,
        copies: [
            { id: "1", format: "bluray_4k", medium: "physical" as const, platform: null, edition: null, photoIds: [] },
            { id: "2", format: "digital_other", medium: "digital" as const, platform: null, edition: null, photoIds: [] },
        ],
        services: [service("Max", "stream", true), service("Max", "ads", true), service("Hulu", "stream", false), service("Apple TV", "rent", true), service("Apple TV", "buy", true)],
    }]]);
    const got = answer([entry({ name: "Film" }), entry({ name: "Unknown" })], { where });
    const byName = Object.fromEntries(got.queue.map((q) => [q.title, q.availability]));
    assert.deepEqual(byName.Film, { plex: true, physical: ["bluray_4k"], digital: ["digital_other"], subscribed: ["Max"], stream: ["Max", "Hulu"], rent_or_buy: ["Apple TV"] });
    assert.deepEqual(byName.Unknown, { plex: false, physical: [], digital: [], subscribed: [], stream: [], rent_or_buy: [] });
    assert.equal(got.counts.in_plex, 1);
    assert.equal(got.counts.on_subscriptions, 1);
});

test("a show says which episode is next; a game has no TMDB fields", () => {
    const got = answer([
        entry({ name: "Show", kind: "tv", sourceId: "95396", status: "in_progress", season: 1, episode: 9, details: { seasons: 2, episodes: 19, seasonEpisodes: [9, 10], showStatus: "Ended" }, score: 8.4 }),
        entry({ name: "Game", kind: "video_game", source: "igdb", sourceId: "77", score: 9 }),
    ]);
    const [show, game] = ["Show", "Game"].map((n) => got.queue.find((q) => q.title === n)!);
    assert.deepEqual([show.tmdb_type, show.tmdb_id, show.tmdb_rating, show.seasons, show.episodes, show.show_status], ["tv", 95396, 8.4, 2, 19, "Ended"]);
    assert.deepEqual([show.last_watched, show.next_episode], [{ season: 1, episode: 9 }, { season: 2, episode: 1 }]);
    assert.deepEqual([game.kind, game.tmdb_type, game.tmdb_id, game.tmdb_rating, game.source_id, game.next_episode], ["game", null, null, null, "77", null]);
});

test("taste comes from everything tracked", () => {
    const got = answer([
        entry({ name: "Great", status: "finished", rating: 10, genres: ["Drama", "Comedy"], finishedAt: day(3), timesFinished: 3 }),
        entry({ name: "Fine", status: "finished", rating: 7, genres: ["Drama"], finishedAt: day(9), timesFinished: 1 }),
        entry({ name: "Next", isFavorite: true, genres: ["Drama"] }),
    ]).taste;
    assert.deepEqual(got.favorite_genres, [{ name: "Drama", count: 3 }, { name: "Comedy", count: 1 }]);
    assert.equal(got.average_rating, 8.5);
    assert.deepEqual(got.top_rated.map((t) => t.title), ["Great"]);
    assert.deepEqual(got.recently_watched.map((t) => t.title), ["Fine", "Great"]);
    assert.deepEqual(got.favorites.map((t) => t.title), ["Next"]);
    assert.equal(answer([]).taste.average_rating, 0);
});

test("game subscriptions are listed apart from streaming ones, which keep TMDB's number", () => {
    const got = answer([], { subscriptions: [{ source: "tmdb", sourceId: "8", name: "Netflix" }, { source: "xbox", sourceId: "pc", name: "PC Game Pass" }] });
    assert.deepEqual(got.user.subscriptions, [{ id: 8, name: "Netflix" }]);
    assert.deepEqual(got.user.game_subscriptions, ["PC Game Pass"]);
});
