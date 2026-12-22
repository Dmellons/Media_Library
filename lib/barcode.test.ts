import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeBarcode, readConsole, readProduct } from "./barcode";

test("UPC-A becomes the equal EAN-13", () => {
    assert.equal(normalizeBarcode("883929543236"), "0883929543236");
    assert.equal(normalizeBarcode("0883929543236"), "0883929543236");
    assert.equal(normalizeBarcode("8839-2954 3236"), "0883929543236");
});

test("anything else is not a barcode", () => {
    assert.equal(normalizeBarcode("12345"), null);
    assert.equal(normalizeBarcode("abc123456789"), null);
});

test("a 4K combo pack", () => {
    assert.deepEqual(readProduct("The Matrix (4K Ultra HD + Blu-ray + Digital)"), { query: "The Matrix", kind: "screen", format: "bluray_4k" });
});

test("a plain Blu-ray and a DVD", () => {
    assert.deepEqual(readProduct("Arrival [Blu-ray]"), { query: "Arrival", kind: "screen", format: "bluray" });
    assert.deepEqual(readProduct("Spirited Away DVD Widescreen"), { query: "Spirited Away", kind: "screen", format: "dvd" });
});

test("a game names its platform", () => {
    assert.deepEqual(readProduct("Elden Ring - PlayStation 5"), { query: "Elden Ring", kind: "video_game", format: "game_disc" });
    assert.deepEqual(readProduct("The Legend of Zelda: Tears of the Kingdom for Nintendo Switch"), {
        query: "The Legend of Zelda: Tears of the Kingdom",
        kind: "video_game",
        format: "game_cartridge",
    });
});

test("a board game is recognised from its name or category", () => {
    assert.deepEqual(readProduct("Wingspan Board Game"), { query: "Wingspan", kind: "board_game", format: "board_game" });
    assert.deepEqual(readProduct("Cascadia", "Toys & Games > Games > Board Games"), { query: "Cascadia", kind: "board_game", format: "board_game" });
});

test("a name with nothing to strip is kept", () => {
    assert.deepEqual(readProduct("Dune"), { query: "Dune", kind: "screen", format: null });
});

test("the console comes out of the product name", () => {
    assert.equal(readConsole("Elden Ring - PlayStation 5"), "PS5");
    assert.equal(readConsole("Halo Infinite - Xbox Series X & Xbox One"), "Xbox Series X");
    assert.equal(readConsole("Mario Kart World for Nintendo Switch 2"), "Switch 2");
    assert.equal(readConsole("Mario Kart 8 Deluxe for Nintendo Switch"), "Switch");
    assert.equal(readConsole("The Matrix [Blu-ray]"), null);
});
