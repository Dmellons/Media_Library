import assert from "node:assert/strict";
import { test } from "node:test";
import { describeFilter, filterFormat, filterPrompt, matching, readFilter, readPicks, SHORTLIST, type AskFilter, type AskRow } from "./ask";
import { moodsOf, parseMoods } from "./moods";
import { Turns } from "./turns";

const GENRES = ["Comedy", "Drama", "Science Fiction"];
const filter = (f: Partial<AskFilter> = {}): AskFilter => ({ ...readFilter({}, GENRES)!, ...f });
const row = (name: string, r: Partial<AskRow> = {}): AskRow => ({
    id: name, name, kind: "movie", year: 2000, genres: [], runtimeMinutes: 100, details: {}, moods: [], attention: null, status: null, rating: null, isFavorite: false, others: [], owned: true, ready: true, ...r,
});
const names = (rows: AskRow[], f: Partial<AskFilter>) => matching(rows, filter(f)).map((r) => r.name);

test("a model's filter is checked field by field", () => {
    const got = readFilter({ kinds: ["movie", "podcast"], genres: ["Comedy", "Invented"], moods: ["funny", 7], attention: "normal", max_minutes: -5, players: "4", have: "borrowed", seen: "no", loved: "yes", name: "  dune ", sort: "newest" }, GENRES)!;
    assert.deepEqual([got.kinds, got.genres, got.moods, got.attention], [["movie"], ["Comedy"], ["funny"], null]);
    assert.deepEqual([got.maxMinutes, got.players, got.have, got.seen, got.loved, got.name, got.sort], [null, null, "any", "no", false, "dune", "newest"]);
    assert.equal(readFilter(null, GENRES), null);
});

test("what was asked for is a condition, not a preference", () => {
    const rows = [
        row("Short comedy", { runtimeMinutes: 85, moods: ["funny"] }),
        row("Long comedy", { runtimeMinutes: 160, moods: ["funny"] }),
        row("Short drama", { runtimeMinutes: 80, moods: ["sad"] }),
        row("Seen comedy", { runtimeMinutes: 85, moods: ["funny"], status: "finished" }),
        row("Comedy elsewhere", { runtimeMinutes: 85, moods: ["funny"], ready: false }),
    ];
    assert.deepEqual(names(rows, { moods: ["funny"], maxMinutes: 100, have: "now", seen: "no" }), ["Short comedy"]);
});

test("genres stand in for moods until a title has been labelled", () => {
    const rows = [row("Labelled sad", { genres: ["Comedy"], moods: ["sad"] }), row("Not labelled", { genres: ["Comedy"] })];
    assert.deepEqual(names(rows, { moods: ["funny"] }), ["Not labelled"]);
});

test("a board game needs room for the players; a video game has no length", () => {
    const rows = [
        row("For two", { kind: "board_game", details: { minPlayers: 2, maxPlayers: 2 } }),
        row("For four", { kind: "board_game", details: { minPlayers: 1, maxPlayers: 5 }, runtimeMinutes: 45 }),
        row("Video game", { kind: "video_game", runtimeMinutes: null }),
    ];
    assert.deepEqual(names(rows, { players: 4, maxMinutes: 60 }), ["For four"]);
    assert.ok(names(rows, { maxMinutes: 60 }).includes("Video game"));
});

test("for both means neither has finished it, and what the other queued comes first", () => {
    const rows = [row("They saw it", { others: ["finished"] }), row("Plain"), row("They want it", { others: ["queued"] })];
    assert.deepEqual(names(rows, { together: true, seen: "no" }), ["They want it", "Plain"]);
    assert.equal(names(rows, { seen: "no" }).length, 3);
});

test("an order asked for is kept, and accents do not matter in names", () => {
    const rows = [row("Shōgun", { year: 1980 }), row("Newer", { year: 2020 })];
    assert.deepEqual(names(rows, { sort: "newest" }), ["Newer", "Shōgun"]);
    assert.deepEqual(names(rows, { name: "shogun" }), ["Shōgun"]);
});

test("picks that are not on the list, or repeat, are dropped", () => {
    assert.deepEqual(readPicks({ picks: [{ number: 2, reason: " Short \n one. " }, { number: 9, reason: "x" }, { number: 2, reason: "again" }, { number: 0 }, null, { number: 1 }] }, 3), [{ at: 1, reason: "Short one." }, { at: 0, reason: null }]);
    assert.deepEqual(readPicks(null, 3), []);
});

test("what it is like is not also its name", () => {
    const like = (f: Record<string, unknown>) => { const got = readFilter(f, GENRES)!; return [got.like, got.name]; };
    assert.deepEqual(like({ like: " Severance ", name: "severance" }), ["Severance", ""]);
    assert.deepEqual(like({ like: "Dune", name: "Herbert" }), ["Dune", "Herbert"]);
    assert.deepEqual(like({ name: "Dune" }), ["", "Dune"]);
});

test("the model is asked about meaning only where titles can be compared", () => {
    assert.ok(!("like" in filterFormat(GENRES).schema.properties) && !/like:/.test(filterPrompt(GENRES, 2026)));
    assert.ok(filterFormat(GENRES, true).schema.required.includes("about") && /like:/.test(filterPrompt(GENRES, 2026, true)));
});

test("closest in meaning comes first, and a difference asked for moves it but excludes nothing", () => {
    const rows = [row("Far", { moods: ["funny"] }), row("Near and dark", { moods: ["dark"] }), row("Near and funny", { moods: ["funny"] }), row("Never read", { moods: ["funny"] })];
    const closeness = new Map([["Far", 0.1], ["Near and dark", 0.52], ["Near and funny", 0.5]]);
    const got = (f: Partial<AskFilter>) => matching(rows, filter(f), closeness).map((r) => r.name);
    assert.deepEqual(got({ like: "X" }), ["Near and dark", "Near and funny", "Far"]);
    assert.deepEqual(got({ like: "X", moods: ["funny", "cozy"] }), ["Near and funny", "Near and dark", "Far"]);
    // Without a title to compare with, a mood is still a condition.
    assert.deepEqual(got({ about: "x", moods: ["funny"] }), ["Near and funny", "Far"]);
});

test("the newest of the closest is not the newest of everything", () => {
    const rows = Array.from({ length: SHORTLIST + 10 }, (_, i) => row(`${i}`, { year: 1950 + i }));
    const closeness = new Map(rows.map((r, i) => [r.id, -i / 100]));
    const got = matching(rows, filter({ about: "x", sort: "newest" }), closeness);
    assert.deepEqual([got.length, got[0].name], [SHORTLIST, `${SHORTLIST - 1}`]);
});

test("the filter reads back as words", () => {
    assert.deepEqual(describeFilter(filter({ kinds: ["movie"], moods: ["funny"], maxMinutes: 100, have: "own", seen: "no" })), ["Movies", "Funny", "Up to 1h 40m", "Owned", "Not finished before"]);
});

test("moods are checked, and a person's own word wins", () => {
    const labels = parseMoods({ moods: ["funny", "funny", "silly", "cozy", "sad", "dark"], attention: "some" })!;
    assert.deepEqual([labels.moods, labels.attention], [["funny", "cozy", "sad"], "normal"]);
    assert.equal(parseMoods({ moods: ["silly"] }), null);
    assert.deepEqual(moodsOf(["tense"], labels), ["tense"]);
    assert.deepEqual(moodsOf(null, labels), ["funny", "cozy", "sad"]);
});

test("background work goes one at a time, after people", async () => {
    const turns = new Turns();
    const order: string[] = [];
    const work = (name: string, ms: number) => async () => {
        order.push(`${name} starts`);
        await new Promise((done) => setTimeout(done, ms));
        order.push(`${name} ends`);
    };
    const failing = turns.take(true, async () => { throw new Error("no"); }).catch(() => order.push("failed"));
    await failing;
    await Promise.all([turns.take(false, work("person", 20)), turns.take(true, work("first", 5)), turns.take(true, work("second", 1))]);
    assert.deepEqual(order, ["failed", "person starts", "person ends", "first starts", "first ends", "second starts", "second ends"]);
});
