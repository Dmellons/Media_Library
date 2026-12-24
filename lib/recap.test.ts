import assert from "node:assert/strict";
import { test } from "node:test";
import type { Episode } from "@/db/schema";
import { readRecap, storySoFar } from "./recap";

const episode = (number: number, overview: string | null) => ({ number, name: `Name ${number}`, overview }) as Episode;
const seasons = [
    { number: 0, overview: "Specials.", episodes: [episode(1, "A special.")] },
    { number: 3, overview: "Season three spoils.", episodes: [episode(1, "Third.")] },
    { number: 2, overview: "In season two everyone dies.", episodes: [episode(1, "A letter comes."), episode(2, "The letter is read."), episode(3, "SPOILER.")] },
    { number: 1, overview: "They meet.", episodes: [episode(1, "Hello."), episode(2, null)] },
];

test("the story stops at the last episode watched", () => {
    assert.equal(storySoFar(seasons, { season: 2, episode: 2 }), "Season 1: They meet.\nSeason 1, episode 1: Hello.\nSeason 2, episode 1: A letter comes.\nSeason 2, episode 2: The letter is read.");
});

test("with nothing described there is no story", () => {
    assert.equal(storySoFar([{ number: 1, overview: "All of it.", episodes: [episode(1, null)] }], { season: 1, episode: 1 }), null);
});

test("a recap needs words", () => {
    assert.deepEqual(readRecap({ recap: "A  b.", last: 3 }), { recap: "A b.", last: null });
    assert.equal(readRecap({ last: "x" }), null);
});
