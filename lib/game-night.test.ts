import assert from "node:assert/strict";
import { test } from "node:test";
import { andList, fitFor, forTonight, readPlayers, winners } from "./game-night";

const game = (name: string, details: object, runtimeMinutes: number | null = 60, lastPlayed: Date | null = null) => ({ name, details, runtimeMinutes, lastPlayed });

test("how well a game suits a number of players", () => {
    const d = { minPlayers: 2, maxPlayers: 5, bestWith: [4], goodWith: [3, 4] };
    assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => fitFor(d, n)), [null, "fits", "good", "best", "fits", null]);
    assert.equal(fitFor({}, 2), null);
    assert.equal(fitFor({ minPlayers: 2 }, 3), null);
});

test("the best fit comes first, then the longest unplayed", () => {
    const games = [
        game("Fits", { minPlayers: 2, maxPlayers: 4 }),
        game("Best, played lately", { minPlayers: 2, maxPlayers: 4, bestWith: [2] }, 60, new Date("2026-12-01")),
        game("Best, never played", { minPlayers: 2, maxPlayers: 4, bestWith: [2] }),
        game("Too many", { minPlayers: 3, maxPlayers: 4 }),
        game("Expansion", { minPlayers: 2, maxPlayers: 4, isExpansion: true }),
    ];
    assert.deepEqual(forTonight(games, { players: 2 }).map((g) => g.name), ["Best, never played", "Best, played lately", "Fits"]);
});

test("an unknown length or weight does not pass a filter for it", () => {
    const games = [game("Long", { complexity: 3.5 }, 120), game("Short", { complexity: 1.4 }, 30), game("Unknown", {}, null)];
    assert.deepEqual(forTonight(games, { minutes: 60 }).map((g) => g.name), ["Short"]);
    assert.deepEqual(forTonight(games, { weight: "heavy" }).map((g) => g.name), ["Long"]);
    assert.equal(forTonight(games, {}).length, 3);
});

test("only the household and named guests get into a play", () => {
    const raw = JSON.stringify([{ userId: "a", won: true }, { userId: "stranger" }, { guestName: "  Jo   B " }, { guestName: "jo b", won: true }, { userId: "a" }, null, 3, { guestName: "" }]);
    assert.deepEqual(readPlayers(raw, ["a", "b"]), [{ userId: "a", won: true }, { guestName: "Jo B" }]);
    assert.deepEqual(readPlayers("nonsense", ["a"]), []);
    assert.deepEqual(readPlayers("{}", ["a"]), []);
});

test("wins are counted by name", () => {
    const plays = [{ players: [{ guestName: "Jo", won: true }, { guestName: "Al" }] }, { players: [{ guestName: "Al", won: true }] }, { players: [{ guestName: "Al", won: true }] }];
    assert.deepEqual(winners(plays, (p) => p.guestName!), [{ name: "Al", wins: 2 }, { name: "Jo", wins: 1 }]);
});

test("lists read as a sentence", () => assert.deepEqual([andList([]), andList([2]), andList([2, 3]), andList([2, 3, 4])], ["", "2", "2 and 3", "2, 3 and 4"]));
