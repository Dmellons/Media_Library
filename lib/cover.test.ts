import assert from "node:assert/strict";
import { test } from "node:test";
import { clearMatch, coverQueries, parseCover, type CoverReading } from "./cover";

const read = (item: object) => parseCover(JSON.stringify(item)) as CoverReading;

test("a disc's format comes from the packaging", () => {
    const matrix = read({ title: "The Matrix", type: "movie", format: "4K Ultra HD + Blu-ray", platform: "", year: 1999, edition: "Steelbook" });
    assert.deepEqual(matrix, { title: "The Matrix", kind: "movie", hint: "screen", format: "bluray_4k", platform: null, year: 1999, edition: "Steelbook" });
    assert.equal(read({ title: "Dark", type: "tv", format: "DVD" }).format, "dvd");
    assert.equal(read({ title: "Moon", type: "movie", format: "" }).format, null);
});

test("a game's console decides between a disc and a cartridge", () => {
    const on = (platform: string) => {
        const { format, platform: name } = read({ title: "Hades", type: "video_game", platform });
        return [format, name];
    };
    assert.deepEqual(on("PlayStation 5"), ["game_disc", "PS5"]);
    assert.deepEqual(on("PS4"), ["game_disc", "PS4"]);
    assert.deepEqual(on("Nintendo Switch"), ["game_cartridge", "Switch"]);
    assert.deepEqual(on("Switch"), ["game_cartridge", "Switch"]);
    assert.deepEqual(on("Nintendo Switch 2"), ["game_cartridge", "Switch 2"]);
    assert.deepEqual(on(""), [null, null]);
});

test("a board game has one format", () => {
    assert.equal(read({ title: "Wingspan", type: "board game" }).format, "board_game");
});

test("a publisher is not an edition", () => {
    const edition = (text: string) => read({ title: "Ticket to Ride", type: "board_game", edition: text }).edition;
    assert.equal(edition("Days of Wonder"), "");
    assert.equal(edition("Days of Wonder"), "");
    assert.equal(edition("15th Anniversary"), "15th Anniversary");
});

test("an unknown type is a game when it names a console, otherwise a film", () => {
    assert.equal(read({ title: "Hades", type: "game", platform: "PS5" }).kind, "video_game");
    assert.equal(read({ title: "Moon", type: "disc" }).kind, "movie");
});

test("thinking, fences and odd values are survived", () => {
    const wrapped = parseCover('<think>{"title": "no"}</think>```json\n{"title": " Moon ", "type": "movie", "year": "soon", "edition": 4}\n```') as CoverReading;
    assert.deepEqual([wrapped.title, wrapped.year, wrapped.edition], ["Moon", null, ""]);
});

test("not knowing is told apart from an unreadable answer", () => {
    assert.equal(parseCover('{"title": ""}'), "nothing");
    assert.equal(parseCover('{"title": null}'), "nothing");
    assert.equal(parseCover("I see a box."), null);
    assert.equal(parseCover("{}"), null);
});

test("a subtitle is dropped on the second try", () => {
    assert.deepEqual(coverQueries("Horrified: Universal Monsters"), ["Horrified: Universal Monsters", "Horrified"]);
    assert.deepEqual(coverQueries("Spider-Man"), ["Spider-Man"]);
});

test("only a clear match is chosen in advance", () => {
    const dune = [{ kind: "movie", name: "Dune", year: 2021 }, { kind: "movie", name: "Dune", year: 1984 }, { kind: "movie", name: "Dune: Part Two", year: 2024 }];
    assert.equal(clearMatch({ title: "DUNE", kind: "movie", year: 1984 }, dune), dune[1]);
    assert.equal(clearMatch({ title: "Dune", kind: "movie", year: null }, dune), null);
    assert.equal(clearMatch({ title: "Dune - Part Two", kind: "movie", year: null }, dune), dune[2]);
    assert.equal(clearMatch({ title: "Dune", kind: "tv", year: 2021 }, dune), null);
});
