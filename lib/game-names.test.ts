import assert from "node:assert/strict";
import { test } from "node:test";
import { consoleNamed, normalizeGameName, readGameList, sureMatch, withoutConsoles, withoutEdition } from "./game-names";

const game = (sourceId: string, name: string, platforms: string[], year = 2020) => ({ sourceId, name, year, posterUrl: null, platforms });

test("console names that stores add are taken off, and names that hold those words are not", () => {
    for (const [from, to] of [
        ["Stray PS4 & PS5", "Stray"],
        ["Ghost of Tsushima DIRECTOR'S CUT PS4 & PS5", "Ghost of Tsushima DIRECTOR'S CUT"],
        ["Halo Infinite (Xbox Series X|S)", "Halo Infinite"],
        ["Hades - Nintendo Switch", "Hades"],
        ["Forza Horizon 5 for Xbox One", "Forza Horizon 5"],
        ["Switch", "Switch"],
        ["Bait and Switch", "Bait and Switch"],
        ["PC Building Simulator", "PC Building Simulator"],
    ]) assert.equal(withoutConsoles(from), to);
});

test("an edition is taken off the end only", () => {
    assert.equal(withoutEdition("Control Ultimate Edition"), "Control");
    assert.equal(withoutEdition("The Witcher 3: Wild Hunt – Complete Edition"), "The Witcher 3: Wild Hunt");
    assert.equal(withoutEdition("Cyberpunk 2077: Ultimate Edition"), "Cyberpunk 2077");
    assert.equal(withoutEdition("Gold Rush: The Game"), "Gold Rush: The Game");
    assert.equal(withoutEdition("Special"), "Special");
});

test("a match needs the same name, not only to be the first result", () => {
    const pc = ["PC (Microsoft Windows)"];
    assert.equal(sureMatch("Portal", [game("2", "Portal 2", pc), game("1", "Portal", pc)], "pc")?.sourceId, "1");
    assert.equal(sureMatch("Portal Stories", [game("2", "Portal 2", pc)], "pc"), null);
    assert.equal(sureMatch("Control Ultimate Edition", [game("1", "Control", pc)], "pc")?.sourceId, "1");
    assert.equal(sureMatch("Control Ultimate Edition", [game("1", "Control", pc), game("9", "Control: Ultimate Edition", pc)], "pc")?.sourceId, "9");
    assert.equal(normalizeGameName("Pokémon™ Legends"), "pokemon legends");
});

test("two games of one name are told apart by console, and otherwise left to the person", () => {
    const old = game("1", "God of War", ["PlayStation 2", "PlayStation 3"], 2005);
    const recent = game("2", "God of War", ["PlayStation 4", "PC (Microsoft Windows)"], 2018);
    assert.equal(sureMatch("God of War", [old, recent], "playstation")?.sourceId, "2");
    const port = game("3", "Resident Evil 4", ["PlayStation 2", "PlayStation 4"], 2005);
    const remake = game("4", "Resident Evil 4", ["PlayStation 4", "PlayStation 5"], 2023);
    assert.equal(sureMatch("Resident Evil 4", [port, remake], "playstation"), null);
    assert.equal(sureMatch("God of War", [old], "playstation"), null);
});

test("a shelf list keeps each game's own console", () => {
    assert.deepEqual(readGameList("1. God of War (PS4)\n2) Elden Ring - PS5\n- Metroid Dread (Switch)\n\n7 Days to Die\nelden ring (PS5)"), [
        { name: "God of War", console: "PS4" },
        { name: "Elden Ring", console: "PS5" },
        { name: "Metroid Dread", console: "Switch" },
        { name: "7 Days to Die", console: null },
    ]);
    assert.equal(consoleNamed("Spider-Man: Miles Morales"), null);
});

test("a copied page of orders loses its prices, dates and subscriptions", () => {
    const page = "Order history\nMarch 3, 2024\nOrder number: 1234567890\nHalo Infinite\n$59.99\nCompleted\nXbox Game Pass Ultimate - 1 Month\nView details\nForza Horizon 5\t$29.99\nTotal $89.98\nOrder of Battle: World War II\nFree\nMay 4\nFar Cry 5 $11.99\n1,000 V-Bucks";
    assert.deepEqual(readGameList(page).map((g) => g.name), ["Halo Infinite", "Forza Horizon 5", "Order of Battle: World War II", "Far Cry 5"]);
});

test("JSON from an export tool is read by its names", () => {
    assert.deepEqual(readGameList('{"account":{"gamertag":"x"},"games":[{"name":"Halo Infinite"},{"title":"Sea of Thieves"}]}').map((g) => g.name), ["Halo Infinite", "Sea of Thieves"]);
    assert.deepEqual(readGameList("[Prototype]").map((g) => g.name), ["[Prototype]"]);
    assert.deepEqual(readGameList("  "), []);
});
