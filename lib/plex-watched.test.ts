import assert from "node:assert/strict";
import { test } from "node:test";
import { filmChange, showChange, watchFrom, type Entry } from "./plex-watched";
import type { ShowFacts } from "./progress";

const entry = (values: Partial<Entry> = {}): Entry => ({ status: "in_progress", season: null, episode: null, startedAt: null, finishedAt: null, timesFinished: 0, ...values });
const day = (n: number) => new Date(Date.UTC(2026, 11, n, 20));
const seen = (...list: [season: number, episode: number, at: number][]) => list.map(([season, episode, at]) => ({ episode: { season, episode }, at: day(at) }));
const ENDED: ShowFacts = { seasonEpisodes: [3, 3], showStatus: "Ended" };
const change = (e: Entry | null, watches: ReturnType<typeof seen>, show = ENDED, since: Date | null = day(9)) => showChange(e, watches, since, show, [], "2026-12-20");
const at = (e: Entry | null, watches: ReturnType<typeof seen>, show = ENDED) => {
    const c = change(e, watches, show);
    return c && [c.season, c.episode, c.status];
};

test("rows from the history and from a library list are both understood", () => {
    assert.deepEqual(watchFrom({ type: "movie", ratingKey: "5", viewedAt: 1000 }), { key: "5", at: new Date(1_000_000), episode: null });
    assert.deepEqual(watchFrom({ type: "episode", ratingKey: "9", grandparentRatingKey: "7", parentIndex: 2, index: 3, lastViewedAt: 1000 }), { key: "7", at: new Date(1_000_000), episode: { season: 2, episode: 3 } });
    assert.equal(watchFrom({ type: "episode", grandparentKey: "/library/metadata/7", parentIndex: 1, index: 1, viewedAt: 1 })?.key, "7");
});

test("specials, music and rows with no date are left out", () => {
    assert.equal(watchFrom({ type: "episode", grandparentRatingKey: "7", parentIndex: 0, index: 1, viewedAt: 1 }), null);
    assert.equal(watchFrom({ type: "track", ratingKey: "7", viewedAt: 1 }), null);
    assert.equal(watchFrom({ type: "movie", ratingKey: "7" }), null);
});

test("a film watched is finished, on the day it was watched", () => {
    assert.deepEqual(filmChange(null, day(10), true), { status: "finished", finishedAt: day(10), startedAt: day(10), timesFinished: 1 });
    assert.deepEqual(filmChange(entry({ startedAt: day(8) }), day(10), true), { status: "finished", finishedAt: day(10), startedAt: day(8), timesFinished: 1 });
});

test("a film Plex only says was played is started, and never undoes more than that", () => {
    assert.deepEqual(filmChange(entry({ status: "queued" }), day(10), false), { status: "in_progress", startedAt: day(10) });
    assert.equal(filmChange(entry(), day(10), false), null);
    assert.equal(filmChange(entry({ status: "finished", finishedAt: day(1) }), day(10), false), null);
});

test("a film seen again counts again, but not the evening it was marked by hand", () => {
    const before = entry({ status: "finished", finishedAt: day(9), timesFinished: 1 });
    assert.equal(filmChange(before, new Date(day(9).getTime() + 3_600_000), true), null);
    assert.deepEqual(filmChange(before, day(15), true), { finishedAt: day(15), timesFinished: 2 });
    // When it was finished is unknown, so whether this is another time is too.
    assert.equal(filmChange(entry({ status: "finished" }), day(15), true), null);
});

test("something dropped stays dropped", () => {
    assert.equal(filmChange(entry({ status: "dropped" }), day(10), true), null);
    assert.equal(change(entry({ status: "dropped" }), seen([1, 1, 10])), null);
});

test("a show moves on by what was watched next, across seasons, and is finished at its end", () => {
    assert.deepEqual(at(null, seen([1, 1, 10])), [1, 1, "in_progress"]);
    assert.deepEqual(at(entry({ season: 1, episode: 2 }), seen([1, 3, 10], [2, 1, 11])), [2, 1, "in_progress"]);
    const end = change(entry({ season: 2, episode: 1 }), seen([2, 2, 10], [2, 3, 12]));
    assert.deepEqual(end, { season: 2, episode: 3, status: "finished", finishedAt: day(12), startedAt: day(10), timesFinished: 1 });
});

test("someone up to date with a show still being made is in progress, not finished", () => {
    assert.deepEqual(at(entry({ season: 2, episode: 2 }), seen([2, 3, 10]), { ...ENDED, showStatus: "Returning Series" }), [2, 3, "in_progress"]);
});

test("a show never moves back, and an old viewing does nothing", () => {
    assert.equal(change(entry({ season: 2, episode: 2 }), seen([1, 1, 10], [1, 2, 10])), null);
    assert.equal(change(entry({ season: 1, episode: 1 }), seen([1, 2, 5])), null);
});

test("one episode out of order does not move a show, but two in a row do", () => {
    assert.equal(change(entry({ season: 1, episode: 1 }), seen([2, 1, 10])), null);
    assert.deepEqual(at(entry({ season: 1, episode: 1 }), seen([2, 1, 10], [2, 2, 11])), [2, 2, "in_progress"]);
    // The first of the two was picked up by an earlier look, and is still remembered by Plex.
    assert.deepEqual(at(entry({ season: 1, episode: 1 }), seen([2, 1, 8], [2, 2, 11])), [2, 2, "in_progress"]);
});

test("a finished show is left alone until it has something new", () => {
    const done = entry({ status: "finished", season: 1, episode: 3, finishedAt: day(1), timesFinished: 1 });
    const back: ShowFacts = { seasonEpisodes: [3, 3], showStatus: "Returning Series" };
    const seasons = [{ number: 2, airDate: "2026-12-08", episodeDates: { "1": "2026-12-08" } }];
    assert.equal(change(done, seen([1, 1, 10], [1, 2, 10])), null);
    assert.equal(showChange(entry({ status: "finished" }), seen([1, 1, 10]), null, ENDED, [], "2026-12-20"), null);
    const c = showChange(done, seen([2, 1, 10]), day(9), back, seasons, "2026-12-20");
    assert.deepEqual(c && [c.season, c.episode, c.status], [2, 1, "in_progress"]);
});

test("an episode number the show does not have is not believed", () => {
    assert.equal(change(entry({ season: 1, episode: 3 }), seen([2, 1, 10], [2, 2, 10], [2, 3, 10], [2, 4, 10])), null);
});
