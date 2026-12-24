// Box sets, things such as guitars, and what is lent out.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { aTitle, database, people, skip, type TestDb } from "./setup";

describe("the shelf", { skip }, () => {
    let d: TestDb;
    let who: Awaited<ReturnType<typeof people>>;
    let queries: typeof import("../../lib/queries");
    let things: typeof import("../../lib/things");
    let undo: typeof import("../../lib/undo");
    const bluray = { medium: "physical" as const, format: "bluray" as const };

    before(async () => {
        d = await database();
        who = await people(d);
        [queries, things, undo] = await Promise.all([import("../../lib/queries"), import("../../lib/things"), import("../../lib/undo")]);
    });
    after(() => d.drop());

    test("a box's films stand on the shelf without the box, and come and go with it", async () => {
        const { householdId } = who.alex;
        const films = [await aTitle(d), await aTitle(d)];
        const [box] = await d.db.insert(d.schema.copies).values({ ...bluray, householdId, label: "The Box" }).returning();
        await d.db.insert(d.schema.copies).values(films.map((f) => ({ ...bluray, householdId, titleId: f.id, boxSetId: box.id })));
        await d.db.insert(d.schema.photos).values({ householdId, copyId: box.id, jpeg: Buffer.from("jpeg") });
        const standing = async () => (await queries.shelf(who.sam)).copies.map((c) => [c.name, c.boxName]).sort();
        assert.deepEqual(await standing(), films.map((f) => [f.name, "The Box"]).sort());
        assert.equal((await queries.boxOf(who.alex, box)).inside.length, 2);
        assert.equal((await queries.boxOf(who.robin, box)).inside.length, 0);

        await undo.removeWithUndo(who.robin, "copy", box.id, "nothing of theirs");
        assert.equal((await standing()).length, 2);
        await undo.removeWithUndo(who.alex, "copy", box.id, "the box");
        assert.deepEqual(await standing(), []);
        await undo.undoRemoval(who.alex, (await undo.lastRemoval(who.alex))!.id);
        assert.equal((await standing()).length, 2);
        assert.equal((await queries.getCopy(who.alex, box.id))?.photoIds.length, 1);
    });

    test("a thing is the household's alone, and comes back with its photos", async () => {
        const [guitar] = await d.db.insert(d.schema.things).values({ householdId: who.alex.householdId, category: "Guitar", name: "The good one", serial: "123", lentTo: "Robin", lentAt: "2026-12-01" }).returning();
        const [photo] = await d.db.insert(d.schema.photos).values({ householdId: who.alex.householdId, thingId: guitar.id, jpeg: Buffer.from("jpeg") }).returning();
        assert.deepEqual((await things.getThing(who.sam, guitar.id))?.photoIds, [photo.id]);
        assert.equal(await things.getThing(who.robin, guitar.id), null);
        assert.deepEqual([(await things.allThings(who.robin)).length, (await things.lentOut(who.robin)).length], [0, 0]);
        assert.equal(await queries.getPhoto(who.robin, photo.id), null);
        assert.deepEqual((await things.lentOut(who.alex)).map((l) => [l.name, l.to]), [["The good one", "Robin"]]);

        await undo.removeWithUndo(who.alex, "thing", guitar.id, guitar.name);
        assert.equal((await d.db.select().from(d.schema.photos).where(eq(d.schema.photos.id, photo.id))).length, 0);
        await undo.undoRemoval(who.alex, (await undo.lastRemoval(who.alex))!.id);
        assert.deepEqual((await things.getThing(who.alex, guitar.id))?.photoIds, [photo.id]);
    });

    test("a photo is of exactly one thing", async () => {
        await assert.rejects(d.db.insert(d.schema.photos).values({ householdId: who.alex.householdId, jpeg: Buffer.from("jpeg") }));
    });
});
