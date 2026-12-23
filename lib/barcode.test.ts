import assert from "node:assert/strict";
import { test } from "node:test";
import { boardGameQueries, normalizeBarcode, readConsole, readProduct } from "./barcode";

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

test("a shop's board game name is cut down to the game's own", () => {
    const last = (raw: string) => boardGameQueries(readProduct(raw, "Toys & Games > Board Games").query).at(-1);
    assert.equal(last("Stonemaier Games: Wingspan (Base Game) by Elizabeth Hargrave"), "Wingspan");
    assert.equal(last("Azul Board Game by Next Move"), "Azul");
    assert.equal(last("Ravensburger Horrified: Universal Monsters Strategy Board Game for Ages 10 & Up"), "Horrified");
    assert.equal(last("Ticket to Ride Board Game | Family Game for Adults and Kids | Ages 8+ | 2-5 Players"), "Ticket to Ride");
    assert.equal(last("CATAN Board Game - Trade, Build, Settle"), "CATAN");
    assert.equal(last("7 Wonders Duel"), "7 Wonders Duel");
    assert.deepEqual(boardGameQueries("Wingspan"), ["Wingspan"]);
});

test("the whole name is tried first, so a name with sales words in it is still found", () => {
    assert.equal(boardGameQueries("The Game of Life")[0], "The Game of Life");
    assert.equal(boardGameQueries("Family")[0], "Family");
});
