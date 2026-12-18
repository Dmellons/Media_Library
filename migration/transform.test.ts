import assert from "node:assert/strict";
import { test } from "node:test";
import { ownerOf, providerIds, transform, verify, type OldRating, type OldUser, type OldWatchlistDoc } from "./transform";

const perms = (id: string) => [`read("user:${id}")`, `update("user:${id}")`, `delete("user:${id}")`];

const user = (id: string, email: string, extra: Partial<OldUser> = {}): OldUser => ({
    $id: id, email, name: id, labels: [], prefs: {}, ...extra,
});

let n = 0;
const doc = (owner: string, extra: Partial<OldWatchlistDoc>): OldWatchlistDoc => ({
    $id: `d${++n}`,
    $createdAt: "2026-01-01T00:00:00.000+00:00",
    $updatedAt: "2026-01-01T00:00:00.000+00:00",
    $permissions: perms(owner),
    title: "T",
    content_type: "movie",
    tmdb_type: "movie",
    tmdb_id: 603,
    ...extra,
});

const config = { households: [{ name: "Home", emails: ["a@x.com", "b@x.com"] }], adminEmails: ["A@x.com"] };
const users = [
    user("a", "A@x.com", { labels: ["plex"], prefs: { providers: [8, 337] } }),
    user("b", "b@x.com", { prefs: { providers: "8,15,0" } }),
    user("c", "c@x.com"),
];
const run = (watchlist: OldWatchlistDoc[], ratings: OldRating[] = []) => transform({ users, watchlist, ratings }, config);

test("ownerOf reads the owner from permissions", () => {
    assert.equal(ownerOf({ $permissions: perms("abc") }), "abc");
    assert.equal(ownerOf({ $permissions: ['read("any")'] }), null);
});

test("providerIds accepts arrays and CSV, drops the 0 sentinel", () => {
    assert.deepEqual(providerIds([8, "337", 0]), [8, 337]);
    assert.deepEqual(providerIds("8,15,0"), [8, 15]);
    assert.deepEqual(providerIds(undefined), []);
});

test("listed emails share a household; everyone else gets their own", () => {
    const r = run([]);
    assert.equal(r.households.length, 2);
    const [a, b, c] = r.users;
    assert.equal(a.householdKey, b.householdKey);
    assert.notEqual(a.householdKey, c.householdKey);
    assert.equal(a.role, "admin");
    assert.equal(b.role, "member");
    assert.equal(a.email, "a@x.com");
    assert.equal(r.households.find((h) => h.key === a.householdKey)!.hasPlex, true);
    // Subscriptions are the union across the household.
    assert.deepEqual(r.services.map((s) => s.tmdbProviderId).sort((x, y) => x - y), [8, 15, 337]);
});

test("a title exists once, with an entry per person", () => {
    const r = run([doc("a", {}), doc("c", {})]);
    assert.equal(r.titles.length, 1);
    assert.equal(r.entries.length, 2);
    assert.deepEqual(verify(r), []);
});

test("movie and show with the same TMDB number are different titles", () => {
    const r = run([doc("a", {}), doc("a", { content_type: "tv", tmdb_type: "tv" })]);
    assert.equal(r.titles.length, 2);
});

test("statuses map to the new vocabulary; none means queued", () => {
    const r = run([
        doc("a", { tmdb_id: 1, watch_status: "want_to_watch" }),
        doc("a", { tmdb_id: 2, watch_status: "watching" }),
        doc("a", { tmdb_id: 3, watch_status: "on_hold" }),
        doc("a", { tmdb_id: 4, watch_status: "completed" }),
        doc("a", { tmdb_id: 5, watch_status: "dropped" }),
        doc("a", { tmdb_id: 6, watch_status: null }),
    ]);
    assert.deepEqual(r.entries.map((e) => e.status), ["queued", "in_progress", "paused", "finished", "dropped", "queued"]);
    assert.equal(r.report.statusDefaultedToQueued, 1);
});

test("duplicates merge: most advanced status, rating kept, earliest added date", () => {
    const r = run([
        doc("a", { $createdAt: "2026-02-01T00:00:00.000+00:00", $updatedAt: "2026-02-01T00:00:00.000+00:00", watch_status: "want_to_watch", rating: 8 }),
        doc("a", { $createdAt: "2026-01-01T00:00:00.000+00:00", $updatedAt: "2026-03-01T00:00:00.000+00:00", watch_status: "completed", is_favorite: true }),
    ]);
    assert.equal(r.entries.length, 1);
    const [e] = r.entries;
    assert.equal(e.status, "finished");
    assert.equal(e.rating, 8);
    assert.equal(e.isFavorite, true);
    assert.equal(e.addedAt, "2026-01-01T00:00:00.000+00:00");
    assert.equal(r.report.duplicatesMerged, 1);
    assert.deepEqual(verify(r), []);
});

const game = (owner: string, extra: Partial<OldWatchlistDoc> = {}) =>
    doc(owner, { content_type: "videogame", tmdb_type: "game", tmdb_id: 0, igdb_id: 1942, watch_status: "want_to_watch", play_status: "playing", platforms_owned: ["steam"], ...extra });

test("an untouched Steam import has no status but becomes a household copy", () => {
    const r = run([game("a"), game("b")]);
    assert.deepEqual(r.entries.map((e) => e.status), [null, null]);
    assert.equal(r.titles[0].key, "igdb:video_game:1942");
    // a and b share a household, so one copy.
    assert.equal(r.copies.length, 1);
    assert.equal(r.copies[0].format, "steam");
    assert.equal(r.report.steamGamesLeftWithoutStatus, 2);
});

test("a Steam game edited by hand keeps its status", () => {
    const r = run([game("a", { $updatedAt: "2026-06-01T00:00:00.000+00:00" }), game("c", { igdb_id: 7, rating: 9 })]);
    assert.deepEqual(r.entries.map((e) => e.status), ["in_progress", "in_progress"]);
});

test("platinum finishes the game and is kept as a tag", () => {
    const [e] = run([game("a", { play_status: "platinum", platforms_owned: ["playstation"] })]).entries;
    assert.equal(e.status, "finished");
    assert.deepEqual(e.tags, ["platinum"]);
});

test("Plex requests become request rows", () => {
    const r = run([doc("a", { plex_request: true }), doc("c", {})]);
    assert.equal(r.requests.length, 1);
    assert.equal(r.requests[0].userLegacyId, "a");
});

test("items with no owner or no source id are skipped and reported, never lost silently", () => {
    const r = run([doc("gone", {}), doc("a", { tmdb_id: 0 }), doc("a", {})]);
    assert.equal(r.entries.length, 1);
    assert.equal(r.report.skipped.length, 2);
    assert.deepEqual(verify(r), []);
});

test("a public rating folds into the entry and shares it with friends", () => {
    const r = run([doc("a", {})], [{ user_id: "a", tmdb_id: 603, tmdb_type: "movie", rating: 7, review: "Good", tags: ["scifi"], is_public: true }]);
    const [e] = r.entries;
    assert.equal(e.rating, 7);
    assert.equal(e.review, "Good");
    assert.equal(e.ratingVisibility, "friends");
    assert.deepEqual(e.tags, ["scifi"]);
    assert.equal(r.report.ratingsFolded, 1);
});
