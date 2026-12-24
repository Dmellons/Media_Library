import assert from "node:assert/strict";
import { test } from "node:test";
import { episodeReached, readHappened, whoPlayed, type Happening } from "./happened";

const TODAY = "2026-12-24";
const said = (values: Partial<Happening> = {}): Happening => ({ title: "Shōgun", kind: "tv", outcome: "some", season: null, episode: null, episodes: null, rating: null, date: null, players: [], winners: [], minutes: null, ...values });
const SHOW = { seasonEpisodes: [10, 8], showStatus: "Returning Series" };
const NEW = { season: null, episode: null };

test("only answers that make sense are kept, field by field", () => {
    assert.deepEqual(readHappened({ events: [{ title: " Catan ", kind: "board_game", outcome: "finished", rating: 11, date: "2027-01-01", players: ["Alex", "alex", 4], winners: ["Sam"], minutes: 90 }] }, TODAY), [
        said({ title: "Catan", kind: "board_game", outcome: "finished", players: ["Alex", "Sam"], winners: ["Sam"], minutes: 90 }),
    ]);
    assert.deepEqual(readHappened({ events: [{ title: "" }, { kind: "tv" }, null] }, TODAY), []);
    assert.equal(readHappened({ answer: "none" }, TODAY), null);
    assert.equal(readHappened(null, TODAY), null);
});

test("an episode that was named is where they are", () => {
    assert.deepEqual(episodeReached(said({ season: 2, episode: 3 }), NEW, SHOW), { season: 2, episode: 3 });
    assert.deepEqual(episodeReached(said({ episode: 7 }), { season: 1, episode: 6 }, SHOW), { season: 1, episode: 7 });
    assert.equal(episodeReached(said({ season: 2, episode: 9 }), NEW, SHOW), null);
});

test("a number of episodes counts on from where they were", () => {
    assert.deepEqual(episodeReached(said({ episodes: 2 }), { season: 1, episode: 9 }, SHOW), { season: 2, episode: 1 });
    assert.deepEqual(episodeReached(said(), NEW, SHOW), { season: 1, episode: 1 });
    assert.deepEqual(episodeReached(said({ season: 2, episodes: 3 }), { season: 1, episode: 4 }, SHOW), { season: 2, episode: 3 });
    assert.deepEqual(episodeReached(said({ episodes: 5 }), { season: 2, episode: 7 }, SHOW), { season: 2, episode: 8 });
});

test("finished means the end of the season they named, or the latest episode", () => {
    assert.deepEqual(episodeReached(said({ outcome: "finished", season: 1 }), NEW, SHOW), { season: 1, episode: 10 });
    assert.deepEqual(episodeReached(said({ outcome: "finished" }), NEW, SHOW), { season: 2, episode: 8 });
    assert.deepEqual(episodeReached(said({ outcome: "finished" }), NEW, { ...SHOW, lastEpisode: { season: 2, episode: 4 } }), { season: 2, episode: 4 });
    assert.equal(episodeReached(said({ outcome: "finished", season: 3 }), NEW, SHOW), null);
});

test("without episode counts only a named episode is known", () => {
    assert.deepEqual(episodeReached(said({ season: 3, episode: 2 }), NEW, {}), { season: 3, episode: 2 });
    assert.equal(episodeReached(said({ outcome: "finished" }), NEW, {}), null);
});

test("names are matched to people at home, and the rest are guests", () => {
    const home = [{ id: "a", name: "Alex Example" }, { id: "s", name: "Sam Example" }];
    assert.deepEqual(whoPlayed(said({ players: ["Alex", "sam example", "Robin"], winners: ["Robin"] }), home), [{ userId: "a", won: false }, { userId: "s", won: false }, { guestName: "Robin", won: true }]);
    assert.equal(whoPlayed(said(), home), undefined);
    // Two people called Sam: better a guest to correct than the wrong one of them.
    assert.deepEqual(whoPlayed(said({ players: ["Sam"] }), [...home, { id: "t", name: "Sam Other" }]), [{ guestName: "Sam", won: false }]);
});
