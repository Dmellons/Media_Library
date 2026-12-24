import assert from "node:assert/strict";
import { test } from "node:test";
import { lengthLine, slotOf, startFrom } from "./tonight";

test("titles go by how long they take", () => {
    assert.equal(slotOf({ kind: "tv", runtimeMinutes: 50 }), "short");
    assert.equal(slotOf({ kind: "tv", runtimeMinutes: null }), "short");
    assert.equal(slotOf({ kind: "movie", runtimeMinutes: 116 }), "medium");
    assert.equal(slotOf({ kind: "movie", runtimeMinutes: null }), "medium");
    assert.equal(slotOf({ kind: "movie", runtimeMinutes: 166 }), "long");
    assert.equal(slotOf({ kind: "video_game", runtimeMinutes: null }), "play");
    assert.equal(slotOf({ kind: "board_game", runtimeMinutes: 70 }), "table");
    assert.equal(slotOf({ kind: "comic", runtimeMinutes: null }), "read");
});

test("a disc on the shelf comes before a service, and a service before a digital copy", () => {
    const disc = { format: "bluray_4k", medium: "physical" as const };
    const steam = { format: "steam", medium: "digital" as const };
    const max = { name: "Max", mine: true };
    assert.equal(startFrom([steam, disc], [max]), "On your shelf: 4K Blu-ray");
    assert.equal(startFrom([steam], [{ name: "Hulu", mine: false }, max]), "On Max");
    assert.equal(startFrom([steam], []), "On Steam");
    assert.equal(startFrom([{ format: "ebook", medium: "digital" }], []), "Your e-book");
    assert.equal(startFrom([], []), null);
});

test("a show's length is one episode's", () => {
    assert.equal(lengthLine({ kind: "tv", runtimeMinutes: 50 }), "50m an episode");
    assert.equal(lengthLine({ kind: "movie", runtimeMinutes: 166 }), "2h 46m");
    assert.equal(lengthLine({ kind: "movie", runtimeMinutes: null }), null);
});
