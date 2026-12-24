// Asking the library and labelling moods, with a stand-in for the AI server.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { aTitle, database, people, skip, type TestDb } from "./setup";

describe("asking the library", { skip }, () => {
    let d: TestDb;
    let who: Awaited<ReturnType<typeof people>>;
    let server: Server;
    const asked: string[] = [];

    before(async () => {
        server = createServer(async (req, res) => {
            const send = (body: unknown) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
            if (req.url === "/v1/models") return send({ data: [{ id: "stand-in" }] });
            let body = "";
            for await (const chunk of req) body += chunk;
            const { messages, response_format } = JSON.parse(body);
            const format = response_format.json_schema?.name;
            // One that knows no schemas refuses them, and must still be understood.
            if (format === "picks") return res.writeHead(400).end();
            asked.push(messages[1].content);
            const answer = format === "library_filter" ? { have: "any", seen: "any" } : format === "moods" ? { moods: ["funny"], attention: "easy" } : { picks: [{ number: 2, reason: "Second." }, { number: 1, reason: "First." }] };
            send({ choices: [{ message: { content: JSON.stringify(answer) } }] });
        });
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        process.env.AI_SERVER_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        d = await database();
        who = await people(d);
    });
    after(async () => {
        server.close();
        await d.drop();
    });

    test("only the person's own things and their household's are looked through", async () => {
        const { askLibrary } = await import("../../lib/ask-library");
        const [mine, ours, theirs, hers] = [await aTitle(d, { name: "Mine" }), await aTitle(d, { name: "Ours" }), await aTitle(d, { name: "Robin's copy" }), await aTitle(d, { name: "Sam's queue" })];
        const copy = { medium: "physical" as const, format: "dvd" as const };
        await d.db.insert(d.schema.entries).values([{ userId: who.alex.id, titleId: mine.id, status: "queued" }, { userId: who.sam.id, titleId: hers.id, status: "queued" }, { userId: who.robin.id, titleId: theirs.id }]);
        await d.db.insert(d.schema.copies).values([{ ...copy, householdId: who.sam.householdId, titleId: ours.id }, { ...copy, householdId: who.robin.householdId, titleId: theirs.id }]);
        const got = await askLibrary(who.alex, "anything");
        assert.equal(got.fits, 2);
        assert.deepEqual(got.picks, [{ id: ours.id, reason: "Second." }, { id: mine.id, reason: "First." }]);
        assert.ok(!asked.at(-1)!.includes("Robin's copy") && !asked.at(-1)!.includes("Sam's queue"));
    });

    test("titles somebody has are labelled once, and a person's own word is theirs alone", async () => {
        const { labelMoods } = await import("../../lib/mood-labels");
        const { tonightPicks } = await import("../../lib/queries");
        const title = await aTitle(d, { overview: "A plot." });
        await aTitle(d, { overview: "Nobody has this." });
        for (const user of [who.alex, who.sam]) await d.db.insert(d.schema.entries).values({ userId: user.id, titleId: title.id, status: "queued", moods: user === who.sam ? ["sad"] : null });
        await d.db.insert(d.schema.copies).values({ householdId: who.alex.householdId, titleId: title.id, medium: "physical", format: "dvd" });
        assert.equal(await labelMoods(), 1);
        assert.equal(await labelMoods(), 0);
        const [row] = await d.db.select({ moods: d.schema.titles.moods }).from(d.schema.titles).where(eq(d.schema.titles.id, title.id));
        assert.deepEqual(row.moods?.moods, ["funny"]);
        for (const [user, mood] of [[who.alex, "funny"], [who.sam, "sad"]] as const) {
            const { picks } = await tonightPicks(user, true);
            assert.deepEqual(picks.find((p) => p.id === title.id)?.moods, [mood]);
        }
    });
});
