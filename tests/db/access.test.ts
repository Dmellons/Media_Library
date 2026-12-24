// Who can see and change what, against a real Postgres.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { aTitle, database, people, skip, type TestDb } from "./setup";

describe("access", { skip }, () => {
    let d: TestDb;
    let who: Awaited<ReturnType<typeof people>>;
    let queries: typeof import("../../lib/queries");
    let friends: typeof import("../../lib/friends");
    let undo: typeof import("../../lib/undo");

    before(async () => {
        d = await database();
        who = await people(d);
        [queries, friends, undo] = await Promise.all([import("../../lib/queries"), import("../../lib/friends"), import("../../lib/undo")]);
    });
    after(() => d.drop());

    test("a friend sees shared ratings and nothing else", async () => {
        const [shared, secret] = [await aTitle(d), await aTitle(d)];
        await d.db.insert(d.schema.entries).values([
            { userId: who.alex.id, titleId: shared.id, rating: 9, ratingVisibility: "friends", review: "Private words", status: "finished" },
            { userId: who.alex.id, titleId: secret.id, rating: 2 },
        ]);
        assert.deepEqual((await friends.friendRatings(who.robin, shared.id)).map((r) => r.rating), [9]);
        assert.equal((await friends.friendRatings(who.robin, secret.id)).length, 0);
        const all = JSON.stringify(await friends.sharedRatings(who.robin));
        assert.ok(all.includes(shared.name) && !all.includes(secret.name) && !all.includes("Private words"));
        // Asking is not enough, in either direction.
        assert.equal((await friends.friendRatings(who.kit, shared.id)).length, 0);
        assert.equal((await friends.sharedRatings(who.kit)).length, 0);
    });

    test("the household sees each other's rating but not the note", async () => {
        const title = await aTitle(d);
        await d.db.insert(d.schema.entries).values({ userId: who.alex.id, titleId: title.id, rating: 7, review: "Just for me" });
        const sam = await queries.titlePage(who.sam, title.id);
        assert.deepEqual(sam.others.map((o) => o.rating), [7]);
        assert.ok(!JSON.stringify(sam).includes("Just for me"));
        assert.equal((await queries.titlePage(who.robin, title.id)).others.length, 0);
    });

    test("copies and photos stay in the household", async () => {
        const title = await aTitle(d);
        const [copy] = await d.db.insert(d.schema.copies).values({ householdId: who.alex.householdId, titleId: title.id, medium: "physical", format: "bluray" }).returning();
        const [photo] = await d.db.insert(d.schema.photos).values({ householdId: who.alex.householdId, copyId: copy.id, jpeg: Buffer.from("jpeg") }).returning();
        assert.ok(await queries.getCopy(who.sam, copy.id));
        assert.equal(String(await queries.getPhoto(who.sam, photo.id)), "jpeg");
        assert.equal(await queries.getCopy(who.robin, copy.id), null);
        assert.equal(await queries.getPhoto(who.robin, photo.id), null);
        assert.equal((await queries.whereFor(who.robin, [title.id])).get(title.id)?.copies.length ?? 0, 0);
        assert.equal((await queries.shelf(who.robin)).copies.length, 0);
    });

    test("a removed copy comes back with its photo, only for who removed it", async () => {
        const title = await aTitle(d);
        const [copy] = await d.db.insert(d.schema.copies).values({ householdId: who.alex.householdId, titleId: title.id, medium: "physical", format: "bluray", edition: "It's a \"steelbook\"", purchasePrice: "12.50" }).returning();
        const [photo] = await d.db.insert(d.schema.photos).values({ householdId: who.alex.householdId, copyId: copy.id, jpeg: Buffer.from([0, 255, 216, 1]) }).returning();

        await undo.removeWithUndo(who.robin, "copy", copy.id, "someone else's");
        assert.ok(await queries.getCopy(who.alex, copy.id), "another household cannot remove it");
        assert.equal(await undo.lastRemoval(who.robin), null);

        await undo.removeWithUndo(who.alex, "copy", copy.id, "a copy");
        assert.equal(await queries.getCopy(who.alex, copy.id), null);
        assert.equal(await queries.getPhoto(who.alex, photo.id), null);
        const last = (await undo.lastRemoval(who.alex))!;
        await undo.undoRemoval(who.sam, last.id);
        assert.equal(await queries.getCopy(who.alex, copy.id), null, "another person cannot undo it");

        await undo.undoRemoval(who.alex, last.id);
        const { photoIds, ...back } = (await queries.getCopy(who.alex, copy.id))!;
        assert.deepEqual(back, copy);
        assert.deepEqual(photoIds, [photo.id]);
        assert.deepEqual([...(await queries.getPhoto(who.alex, photo.id))!], [0, 255, 216, 1]);
        assert.equal(await undo.lastRemoval(who.alex), null);
    });

    test("undoing leaves a title added again since as it is", async () => {
        const title = await aTitle(d);
        const [entry] = await d.db.insert(d.schema.entries).values({ userId: who.alex.id, titleId: title.id, rating: 8, tags: ["a", "b"] }).returning();
        await undo.removeWithUndo(who.alex, "entry", entry.id, title.name);
        await d.db.insert(d.schema.entries).values({ userId: who.alex.id, titleId: title.id, rating: 3 });
        await undo.undoRemoval(who.alex, (await undo.lastRemoval(who.alex))!.id);
        const rows = await d.db.select({ rating: d.schema.entries.rating }).from(d.schema.entries).where(eq(d.schema.entries.titleId, title.id));
        assert.deepEqual(rows, [{ rating: 3 }]);
    });

    test("up next holds what can be watched, then what has a date", async () => {
        const show = (name: string, details: object) => aTitle(d, { kind: "tv", name, details: { showStatus: "Returning Series", ...details } });
        const last = { season: 1, episode: 3 };
        const waiting = await show("Waiting", { seasonEpisodes: [8], lastEpisode: last, nextEpisode: { season: 1, episode: 4, airDate: "2999-01-01" } });
        const ready = await show("Ready", { seasonEpisodes: [8] });
        const caughtUp = await show("Caught up", { seasonEpisodes: [3], lastEpisode: last });
        const back = await show("Back", { seasonEpisodes: [3, 6] });
        await d.db.insert(d.schema.seasons).values([{ titleId: back.id, number: 1, name: "1", airDate: "2020-01-01" }, { titleId: back.id, number: 2, name: "2", airDate: "2024-01-01" }]);
        const at = { userId: who.kit.id, season: 1, episode: 3, status: "in_progress" as const };
        await d.db.insert(d.schema.entries).values([
            { ...at, titleId: waiting.id },
            { ...at, titleId: ready.id },
            { ...at, titleId: caughtUp.id },
            { ...at, titleId: back.id, status: "finished", finishedAt: new Date("2021-01-01T12:00:00Z") },
        ]);
        const next = await queries.upNext(who.kit);
        assert.deepEqual(next.slice(0, 2).map((n) => n.name).sort(), ["Back", "Ready"]);
        assert.deepEqual(next.slice(2).map((n) => n.name), ["Waiting"]);
        assert.deepEqual(next.find((n) => n.name === "Back")?.show?.next, { season: 2, episode: 1, aired: true, airDate: null });
    });
});
