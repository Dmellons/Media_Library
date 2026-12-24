import assert from "node:assert/strict";
import { test } from "node:test";
import { readWriteRequest, sameTitle } from "./write-request";

const id = "0b5a4d3e-1111-4222-8333-444455556666";
const wrong = (body: unknown) => "error" in readWriteRequest(body);

test("what may be asked for", () => {
    assert.deepEqual(readWriteRequest({ action: "queue", title: " Arrival ", type: "movie", year: 2016 }), { action: "queue", title: "Arrival", year: 2016, kinds: ["movie"] });
    assert.deepEqual(readWriteRequest({ action: "queue", source: "tmdb", source_id: 329865, type: "movie" }), { action: "queue", key: { source: "tmdb", kind: "movie", sourceId: "329865" } });
    assert.deepEqual(readWriteRequest({ action: "watched", title: "Severance", season: 2, episode: 3 }), { action: "watched", id: null, title: "Severance", year: null, kinds: ["movie", "tv"], at: { season: 2, episode: 3 } });
    assert.deepEqual(readWriteRequest({ action: "watched", id }), { action: "watched", id, title: null, year: null, kinds: ["movie", "tv"], at: null });
});

test("what may not", () => {
    for (const body of [null, [], "queue", {}, { action: "remove", title: "x" }, { action: "queue" }, { action: "queue", title: "x", type: "all" }, { action: "queue", title: "x", type: "constructor" }, { action: "queue", source: "tmdb", source_id: "1" }])
        assert.ok(wrong(body), JSON.stringify(body));
    for (const more of [{}, { id: "1 or 1=1" }, { title: "x", type: "game" }, { title: "x", season: 1 }, { title: "x", season: 1, episode: 0 }, { title: "x", season: "1", episode: "2" }]) assert.ok(wrong({ action: "watched", ...more }), JSON.stringify(more));
});

test("a name counts only when it is one title", () => {
    const dune = [{ name: "Dune", year: 1984 }, { name: "Dune", year: 2021 }, { name: "Dune: Part Two", year: 2024 }];
    assert.equal(sameTitle(dune, "dune", null), null);
    assert.equal(sameTitle(dune, "dune", 2021), dune[1]);
    assert.equal(sameTitle(dune, "Dune part two", null), dune[2]);
    assert.equal(sameTitle([{ name: "The Office", year: 2005 }], "office", null)?.year, 2005);
    assert.equal(sameTitle(dune, "Arrival", null), null);
});
