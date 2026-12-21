import assert from "node:assert/strict";
import { test } from "node:test";
import { advance, showProgress } from "./progress";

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

test("advance steps one episode and reports the finish", () => {
    assert.deepEqual(advance({ season: null, episode: null }, [2, 1]), { season: 1, episode: 1, finished: false });
    assert.deepEqual(advance({ season: 1, episode: 2 }, [2, 1]), { season: 2, episode: 1, finished: true });
    assert.deepEqual(advance({ season: 1, episode: 4 }, undefined), { season: 1, episode: 5, finished: false });
});
