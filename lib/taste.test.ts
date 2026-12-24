import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseSeeds, genreTaste, keyOf, matchPick, parseAiAnswer, pickMixed, rankSimilar, reasonFor, weightOf, type Seed, type Similar, type TasteTitle, suitEveryone } from "./taste";

const liked = (name: string, more: Partial<TasteTitle> = {}): TasteTitle => ({ kind: "movie", source: "tmdb", sourceId: name, name, genres: [], ...more });
const similar = (name: string, more: Partial<Similar> = {}): Similar => ({ kind: "movie", source: "tmdb", sourceId: name, name, releaseDate: "2020-01-01", genres: [], score: null, votes: 0, ...more });
const seed = (name: string, weight = 1, more: Partial<TasteTitle> = {}): Seed => ({ ...liked(name, more), weight });
const TODAY = "2026-12-22";

test("a rating outweighs a status, and a favourite outweighs a middling rating", () => {
    assert.ok(weightOf(liked("a", { status: "finished", rating: 2 })) < 0);
    assert.ok(weightOf(liked("a", { status: "dropped", rating: 9 })) > 0);
    assert.ok(weightOf(liked("a", { rating: 6, isFavorite: true })) > weightOf(liked("a", { rating: 9 })));
    assert.ok(weightOf(liked("a", { status: "dropped" })) < 0);
});

test("seeds are the best liked of each half, never the disliked", () => {
    const taste = [
        liked("loved", { rating: 10 }),
        liked("queued", { status: "queued" }),
        liked("hated", { rating: 1 }),
        ...Array.from({ length: 30 }, (_, i) => liked(`game${i}`, { kind: "video_game", source: "igdb", status: null })),
    ];
    const seeds = chooseSeeds(taste, 5, () => 0).map((s) => s.name);
    assert.deepEqual(seeds.slice(0, 2), ["loved", "queued"]);
    assert.equal(seeds.length, 7);
    assert.ok(!seeds.includes("hated"));
});

test("genres compare between films and shows, but not with games", () => {
    const genres = genreTaste([
        liked("a", { kind: "tv", rating: 10, genres: ["Action & Adventure", "Sci-Fi & Fantasy"] }),
        liked("b", { rating: 1, genres: ["Horror"] }),
        liked("c", { kind: "video_game", rating: 1, genres: ["Adventure"] }),
    ]);
    assert.equal(genres.get("screen:Science Fiction"), 1);
    assert.equal(genres.get("screen:Adventure"), 1);
    assert.ok(genres.get("screen:Horror")! < 0);
    assert.equal(genres.get("game:Adventure"), -1);
});

test("a title near two seeds ranks above one near a single seed, and names both", () => {
    const [a, b] = [seed("A"), seed("B")];
    const ranked = rankSimilar([{ seed: a, similar: [similar("single"), similar("both")] }, { seed: b, similar: [similar("both")] }], [], new Set(), TODAY);
    assert.deepEqual(ranked.map((r) => r.name), ["both", "single"]);
    assert.deepEqual(ranked[0].seeds.map((s) => s.name).sort(), ["A", "B"]);
});

test("titles in the library, not out yet or without a date are left out", () => {
    const found = [{ seed: seed("A"), similar: [similar("mine"), similar("future", { releaseDate: "2027-01-01" }), similar("undated", { releaseDate: null }), similar("ok")] }];
    assert.deepEqual(rankSimilar(found, [], new Set([keyOf(similar("mine"))]), TODAY).map((r) => r.name), ["ok"]);
});

test("a disliked genre and a poor score push a title down", () => {
    const taste = [liked("bad", { rating: 1, genres: ["Horror"] })];
    const found = [{ seed: seed("A"), similar: [similar("horror", { genres: ["Horror"] }), similar("poor", { score: 3, votes: 900 }), similar("plain")] }];
    assert.equal(rankSimilar(found, taste, new Set(), TODAY)[0].name, "plain");
});

test("a batch is mixed, but fills up when one kind is all there is", () => {
    const from = (kind: Similar["kind"], n: number, value: number) =>
        Array.from({ length: n }, (_, i) => ({ ...similar(`${kind}${i}`, { kind }), value: value - i / 100, seeds: [seed(`${kind}seed${i}`)] }));
    const mixed = pickMixed([...from("video_game", 10, 9), ...from("movie", 10, 1)], 6);
    assert.deepEqual(mixed.map((m) => m.name), ["video_game0", "movie0", "video_game1", "movie1", "video_game2", "movie2"]);
    assert.equal(pickMixed([...from("video_game", 10, 9), ...from("movie", 1, 1)], 6).length, 6);
    assert.equal(pickMixed(from("movie", 2, 1), 6).length, 2);
});

test("one seed does not take over a batch while others have something", () => {
    const one = seed("One");
    const ranked = [...Array.from({ length: 8 }, (_, i) => ({ ...similar(`one${i}`), value: 5, seeds: [one] })), ...Array.from({ length: 3 }, (_, i) => ({ ...similar(`other${i}`), value: 1, seeds: [seed(`Other${i}`)] }))];
    assert.equal(pickMixed(ranked, 6).filter((p) => p.name.startsWith("one")).length, 3);
});

test("reasons say what the person did", () => {
    assert.equal(reasonFor([seed("Arrival", 1, { rating: 10, status: "finished" })]), "You rated Arrival 10 out of 10.");
    assert.equal(reasonFor([seed("Hades", 1, { kind: "video_game", status: "in_progress" }), seed("Celeste")]), "You are playing Hades. Also similar to Celeste.");
    assert.equal(reasonFor([seed("Heat", 1, { feedback: "more_like_this" })]), "You asked for more like Heat.");
});

test("a model's answer is found inside thinking and code fences", () => {
    const picks = parseAiAnswer('<think>{"suggestions": []}</think>Here:\n```json\n{"suggestions":[{"title":"Heat","type":"movie","year":"1995","reason":" Tense \\n heist. "},{"title":"","type":"movie"},{"title":"X","type":"podcast"},null]}\n```');
    assert.deepEqual(picks, [{ name: "Heat", kind: "movie", year: 1995, reason: "Tense heist." }]);
    assert.equal(parseAiAnswer("Sorry, no."), null);
    assert.equal(parseAiAnswer('{"other": 1}'), null);
});

test("a named title is matched by kind, name and year, and an invented one is not", () => {
    const results = [
        { kind: "movie", name: "Dune", year: 1984 },
        { kind: "movie", name: "Dune", year: 2021 },
        { kind: "tv", name: "Shōgun", year: 2024 },
        { kind: "movie", name: "Dune Drifter", year: 2020 },
    ];
    const pick = (name: string, kind: "movie" | "tv", year: number | null) => matchPick({ name, kind, year, reason: null }, results);
    assert.equal(pick("Dune", "movie", 2021)?.year, 2021);
    assert.equal(pick("DUNE", "movie", 1985)?.year, 1984);
    assert.equal(pick("Dune", "movie", 2000), null);
    assert.equal(pick("Shogun", "tv", 1980)?.year, 2024);
    assert.equal(pick("Dune", "tv", 2021), null);
    assert.equal(pick("Dune Returns", "movie", null), null);
});

test("a title for everyone goes by who would like it least", () => {
    const film = (name: string, ...genres: string[]) => ({ kind: "movie" as const, name, genres });
    const one = new Map([["screen:Horror", 1], ["screen:Comedy", 0.5]]);
    const other = new Map([["screen:Horror", -1], ["screen:Comedy", 0.6], ["screen:Drama", 1]]);
    const order = suitEveryone([film("Scary", "Horror"), film("Sad", "Drama"), film("Funny", "Comedy"), film("Unknown")], [one, other]);
    assert.deepEqual(order.map((t) => t.name), ["Funny", "Sad", "Unknown"]);
});
