import assert from "node:assert/strict";
import { test } from "node:test";
import { readConsole } from "./barcode";
import { agoLabel, copyChoices, copyLabel, platformFor } from "./labels";

test("a copy is named by its store, or by its console and what it comes on", () => {
    assert.equal(copyLabel({ format: "steam", platform: null }), "Steam");
    assert.equal(copyLabel({ format: "game_disc", platform: "PS5" }), "PS5 disc");
    assert.equal(copyLabel({ format: "game_cartridge", platform: "Switch" }), "Switch cartridge");
    assert.equal(copyLabel({ format: "game_disc", platform: null }), "Game disc");
});

test("a console is kept only with a format it comes on", () => {
    assert.equal(platformFor("game_disc", "PS5"), "PS5");
    assert.equal(platformFor("game_cartridge", "PS5"), null);
    assert.equal(platformFor("steam", "PS5"), null);
    assert.equal(platformFor("game_disc", undefined), null);
});

test("each disc and cartridge choice carries a console, and films are unchanged", () => {
    const values = copyChoices("video_game").map((c) => c.value);
    assert.ok(values.includes("game_disc:PS5"));
    assert.ok(values.includes("game_disc"));
    assert.deepEqual(copyChoices("movie").map((c) => c.label), ["4K Blu-ray", "Blu-ray", "DVD", "Digital"]);
});

test("a console read from a barcode is one the shelf knows", () => {
    assert.equal(platformFor("game_disc", readConsole("Halo - Xbox One")), "Xbox One");
    assert.equal(platformFor("game_cartridge", readConsole("Zelda for Nintendo Switch")), "Switch");
});

test("how long ago something was", () => {
    const now = new Date("2026-12-22T12:00:00Z");
    const ago = (minutes: number) => agoLabel(new Date(now.getTime() - minutes * 60_000), now);
    assert.deepEqual([0, 5, 60, 23 * 60 + 59, 24 * 60, 3 * 24 * 60].map(ago), ["just now", "5 minutes ago", "1 hour ago", "23 hours ago", "yesterday", "3 days ago"]);
});
