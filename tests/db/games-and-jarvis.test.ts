// Plays from BoardGameGeek, rulebooks, picks for two, and what Jarvis may change.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import type { PlayedGame } from "../../lib/bgg-parse";
import { aTitle, database, people, skip, type TestDb } from "./setup";

describe("game night, picks for two and Jarvis", { skip }, () => {
    let d: TestDb;
    let who: Awaited<ReturnType<typeof people>>;
    let queries: typeof import("../../lib/queries");
    let bgg: typeof import("../../lib/bgg-import");
    let undo: typeof import("../../lib/undo");
    let rulebooks: typeof import("../../lib/rulebooks");
    let write: typeof import("../../lib/write-api");
    const entry = async (userId: string, titleId: string) =>
        (await d.db.select().from(d.schema.entries).where(and(eq(d.schema.entries.userId, userId), eq(d.schema.entries.titleId, titleId))))[0];

    before(async () => {
        d = await database();
        who = await people(d);
        [queries, bgg, undo, rulebooks, write] = await Promise.all([import("../../lib/queries"), import("../../lib/bgg-import"), import("../../lib/undo"), import("../../lib/rulebooks"), import("../../lib/write-api")]);
    });
    after(() => d.drop());

    test("plays come in once, whoever recorded them", async () => {
        const game = await aTitle(d, { kind: "board_game", source: "bgg", sourceId: "10" });
        const members = [who.alex, who.sam];
        const titles = new Map([["10", game.id]]);
        const play = (id: string, date: string, times = 1): PlayedGame => ({
            id, sourceId: "10", date, times, minutes: 60, notes: null,
            players: [{ username: "alex_plays", name: "Al", won: true }, { username: null, name: "sam", won: false }, { username: null, name: "Robin", won: false }],
        });
        await d.db.insert(d.schema.plays).values({ householdId: who.alex.householdId, titleId: game.id, playedAt: new Date("2026-01-01T12:00:00Z"), loggedBy: who.sam.id });
        // One of the two on the 1st is the one logged by hand; the evening of three is three.
        const mine = [play("1", "2026-01-01"), play("2", "2026-01-01"), play("3", "2026-01-02", 3), { ...play("4", "2026-01-03"), sourceId: "404" }];
        assert.equal(await bgg.savePlays(who.alex, "Alex_Plays", members, mine, titles), 4);
        assert.equal(await bgg.savePlays(who.alex, "Alex_Plays", members, mine, titles), 0);
        // An evening that runs over two pages of plays is not taken for somebody else's record of it.
        assert.equal(await bgg.savePlays(who.alex, "Alex_Plays", members, [play("5", "2026-01-02")], titles), 1);
        // Sam recorded the same evening, and one more.
        assert.equal(await bgg.savePlays(who.sam, "sam_plays", members, [play("91", "2026-01-02"), play("92", "2026-01-05")], titles), 1);
        const plays = await queries.playsOf(who.sam, game.id);
        assert.equal(plays.length, 7);
        assert.deepEqual(plays.find((p) => p.playedAt.toISOString().startsWith("2026-01-02"))?.players, [{ userId: who.alex.id, won: true }, { userId: who.sam.id }, { guestName: "Robin" }]);
        assert.equal((await queries.playsOf(who.robin, game.id)).length, 0);
        assert.equal((await entry(who.alex.id, game.id)).status, null);
    });

    test("a rulebook is the household's, and can be put back", async () => {
        const game = await aTitle(d, { kind: "board_game", source: "bgg", sourceId: "11" });
        const [book] = await d.db.insert(d.schema.rulebooks).values({ householdId: who.alex.householdId, titleId: game.id, name: "Rules", pages: ["One", "Two"] }).returning();
        assert.deepEqual(await rulebooks.rulebooksOf(who.sam, game.id), [{ id: book.id, name: "Rules", pages: 2 }]);
        assert.deepEqual(await rulebooks.rulebooksOf(who.robin, game.id), []);
        assert.equal(await rulebooks.askRules(who.robin, game.id, "Anything?"), null);
        await undo.removeWithUndo(who.robin, "rulebook", book.id, "not theirs");
        assert.equal((await rulebooks.rulebooksOf(who.sam, game.id)).length, 1);
        await undo.removeWithUndo(who.alex, "rulebook", book.id, "the rulebook");
        assert.equal((await rulebooks.rulebooksOf(who.sam, game.id)).length, 0);
        await undo.undoRemoval(who.alex, (await undo.lastRemoval(who.alex))!.id);
        assert.equal((await rulebooks.rulebooksOf(who.sam, game.id))[0].pages, 2);
    });

    test("picks for two come from one queue, and suit both", async () => {
        const film = (genre: string) => aTitle(d, { genres: [genre] });
        const [comedy, horror, seen, both, elsewhere, loved, hated] = await Promise.all([film("Comedy"), film("Horror"), film("Comedy"), film("Comedy"), film("Comedy"), film("Comedy"), film("Horror")]);
        const own = (titleId: string) => ({ householdId: who.alex.householdId, titleId, medium: "physical" as const, format: "bluray" as const });
        await d.db.insert(d.schema.copies).values([comedy, horror, seen, both].map((t) => own(t.id)));
        const queued = (userId: string, titleId: string) => ({ userId, titleId, status: "queued" as const });
        await d.db.insert(d.schema.entries).values([
            queued(who.sam.id, comedy.id), queued(who.alex.id, horror.id), queued(who.alex.id, seen.id), queued(who.alex.id, both.id), queued(who.sam.id, both.id), queued(who.sam.id, elsewhere.id),
            { userId: who.sam.id, titleId: seen.id, status: "finished" },
            { userId: who.alex.id, titleId: loved.id, status: "finished", rating: 9 }, { userId: who.sam.id, titleId: loved.id, status: "finished", rating: 9 }, { userId: who.sam.id, titleId: hated.id, status: "dropped", rating: 1 },
        ]);
        assert.deepEqual((await queries.picksForAll(who.alex)).map((p) => [p.id, p.queuedBy]), [[comedy.id, "In Sam's queue"]]);
        assert.deepEqual((await queries.picksForAll(who.sam)).map((p) => p.queuedBy), ["In your queue"]);
        assert.deepEqual(await queries.picksForAll(who.robin), []);
    });

    test("Jarvis moves one person's library forward, never back", async () => {
        const fresh = { refreshedAt: new Date(), about: { version: 99 } as never };
        const show = await aTitle(d, { kind: "tv", name: "The Long Show", details: { seasonEpisodes: [3, 3], showStatus: "Ended" }, ...fresh });
        const film = await aTitle(d, { name: "A Film", ...fresh });
        await d.db.insert(d.schema.entries).values([{ userId: who.alex.id, titleId: show.id, status: "in_progress", season: 1, episode: 2 }, { userId: who.alex.id, titleId: film.id, status: "queued" }]);
        const watched = (more: object) => write.carryOut(who.alex, { action: "watched", id: null, title: null, year: null, kinds: ["movie", "tv"], at: null, ...more });
        const at = async () => { const e = await entry(who.alex.id, show.id); return [e.status, e.season, e.episode]; };

        assert.equal((await watched({ title: "long show" })).body.result, "watched");
        assert.deepEqual(await at(), ["in_progress", 1, 3]);
        const second = { title: "The Long Show", at: { season: 2, episode: 2 } };
        assert.deepEqual((await watched(second)).body.last_watched, { season: 2, episode: 2 });
        assert.equal((await watched(second)).body.result, "unchanged");
        assert.equal((await watched({ title: "The Long Show", at: { season: 1, episode: 1 } })).body.result, "unchanged");
        assert.equal((await watched({ title: "The Long Show", at: { season: 9, episode: 1 } })).status, 400);
        assert.deepEqual(await at(), ["in_progress", 2, 2]);

        const film1 = await entry(who.alex.id, film.id);
        assert.equal((await watched({ id: film1.id })).body.watch_status, "completed");
        assert.equal((await watched({ id: film1.id })).body.result, "unchanged");
        assert.equal((await entry(who.alex.id, film.id)).timesFinished, 1);
        assert.equal((await write.carryOut(who.robin, { action: "watched", id: film1.id, title: null, year: null, kinds: ["movie"], at: null })).status, 404);

        const key = { source: "tmdb" as const, kind: "movie" as const, sourceId: film.sourceId };
        assert.equal((await write.carryOut(who.alex, { action: "queue", key })).body.result, "unchanged");
        assert.equal((await write.carryOut(who.sam, { action: "queue", key })).body.watch_status, "want_to_watch");
        assert.equal((await write.carryOut(who.sam, { action: "queue", key: { ...key, sourceId: "1 or 1" } })).status, 400);
    });
});
