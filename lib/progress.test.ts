import assert from "node:assert/strict";
import { test } from "node:test";
import { airing, canTrack, hasWatched, isFinishedAt, showProgress, standing, type SeasonDates } from "./progress";

test("nothing watched yet starts at season 1, episode 1", () => {
    assert.deepEqual(showProgress({ season: null, episode: null }, [10, 8]), { next: { season: 1, episode: 1 }, watched: 0, total: 18 });
});

test("mid-season counts earlier seasons", () => {
    assert.deepEqual(showProgress({ season: 2, episode: 3 }, [10, 8]), { next: { season: 2, episode: 4 }, watched: 13, total: 18 });
});

test("the end of a season rolls into the next", () => {
    assert.deepEqual(showProgress({ season: 1, episode: 10 }, [10, 8])?.next, { season: 2, episode: 1 });
});

test("the last episode leaves nothing next", () => {
    assert.deepEqual(showProgress({ season: 2, episode: 8 }, [10, 8]), { next: null, watched: 18, total: 18 });
});

test("a position past the end is clamped", () => {
    assert.equal(showProgress({ season: 5, episode: 99 }, [10, 8])?.watched, 18);
});

test("no episode counts means no progress", () => {
    assert.equal(showProgress({ season: 1, episode: 1 }, []), null);
});

test("only a show that is over can be finished by watching the last episode", () => {
    const end = { season: 2, episode: 1 };
    assert.equal(isFinishedAt(end, { seasonEpisodes: [2, 1], showStatus: "Ended" }), true);
    assert.equal(isFinishedAt(end, { seasonEpisodes: [2, 1] }), true);
    assert.equal(isFinishedAt(end, { seasonEpisodes: [2, 1], showStatus: "Returning Series" }), false);
    assert.equal(isFinishedAt({ season: 1, episode: 2 }, { seasonEpisodes: [2, 1], showStatus: "Ended" }), false);
    assert.equal(isFinishedAt({ season: 1, episode: 4 }, {}), false);
});

test("specials, missing episodes and seasons numbered by year cannot be tracked", () => {
    assert.equal(canTrack(2, 8, [10, 8]), true);
    assert.equal(canTrack(2, 9, [10, 8]), false);
    assert.equal(canTrack(0, 1, [10, 8]), false);
    assert.equal(canTrack(2003, 1, [10, 8]), false);
});

test("episodes up to the last one watched count as watched", () => {
    const at = { season: 2, episode: 3 };
    assert.equal(hasWatched(at, 1, 10), true);
    assert.equal(hasWatched(at, 2, 3), true);
    assert.equal(hasWatched(at, 2, 4), false);
    assert.equal(hasWatched(at, 0, 1), false);
    assert.equal(hasWatched({ season: null, episode: null }, 1, 1), false);
});

const TODAY = "2026-12-24";
const season = (number: number, airDate: string | null, episodeDates: SeasonDates["episodeDates"] = null): SeasonDates => ({ number, airDate, episodeDates });

test("an episode is out when its own date, or its place among the others, says so", () => {
    const show = { lastEpisode: { season: 2, episode: 3 }, nextEpisode: { season: 2, episode: 4, airDate: "2027-02-01" } };
    assert.deepEqual(airing({ season: 2, episode: 3 }, show, [], TODAY), { aired: true, airDate: null });
    assert.deepEqual(airing({ season: 2, episode: 4 }, show, [], TODAY), { aired: false, airDate: "2027-02-01" });
    assert.deepEqual(airing({ season: 2, episode: 5 }, show, [], TODAY), { aired: false, airDate: null });
    assert.deepEqual(airing({ season: 2, episode: 4 }, show, [], "2027-02-01"), { aired: true, airDate: "2027-02-01" });
    // A whole season out on one day: the stored dates know, though the source's "next" is still the first.
    assert.equal(airing({ season: 2, episode: 5 }, show, [season(2, "2027-02-01", { "5": "2027-02-01" })], "2027-02-01").aired, true);
    // A season announced without a date, and a show nothing is known about.
    assert.equal(airing({ season: 3, episode: 1 }, { lastEpisode: { season: 2, episode: 8 } }, [], TODAY).aired, false);
    assert.equal(airing({ season: 3, episode: 1 }, {}, [], TODAY).aired, true);
});

test("someone up to date with a returning show has nothing next", () => {
    const got = standing({ status: "in_progress", season: 1, episode: 8, finishedAt: null }, { seasonEpisodes: [8], showStatus: "Returning Series" }, [], TODAY);
    assert.deepEqual([got.next, got.isBack, got.progress?.watched], [null, false, 8]);
});

test("a finished show comes back when a season airs after it was finished", () => {
    const show = { seasonEpisodes: [8, 8, 6], showStatus: "Returning Series", lastEpisode: { season: 3, episode: 2 } };
    const seasons = [season(1, "2022-01-01"), season(2, "2024-01-01"), season(3, "2026-12-01")];
    const finished = { status: "finished", finishedAt: new Date("2024-06-01T12:00:00Z") };
    const next = { season: 3, episode: 1, aired: true, airDate: null };
    for (const at of [{ season: 2, episode: 8 }, { season: null, episode: null }]) {
        const got = standing({ ...finished, ...at }, show, seasons, TODAY);
        assert.deepEqual([got.next, got.isBack, got.progress?.watched], [next, true, 16]);
    }
    const quiet = (entry: object, on = TODAY) => standing({ ...finished, season: 2, episode: 8, ...entry }, show, seasons, on);
    assert.equal(quiet({}, "2026-11-30").next, null, "not before it airs");
    assert.equal(quiet({ finishedAt: new Date("2026-12-10T12:00:00Z") }).next, null, "not when it was already out");
    assert.equal(quiet({ finishedAt: null }).next, null, "not without a date to compare");
    assert.equal(quiet({ season: 3, episode: 6 }).next, null, "not when it has been watched");
});

test("a finished show comes back mid-season once the next episode's date is known", () => {
    const entry = { status: "finished", season: 1, episode: 4, finishedAt: new Date("2026-12-01T12:00:00Z") };
    const got = standing(entry, { seasonEpisodes: [5] }, [season(1, "2026-11-01", { "4": "2026-11-28", "5": "2026-12-20" })], TODAY);
    assert.deepEqual(got.next, { season: 1, episode: 5, aired: true, airDate: "2026-12-20" });
});
