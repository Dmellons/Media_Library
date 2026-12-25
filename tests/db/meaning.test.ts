// Search by meaning, with stand-ins for the chat model and the embedding model.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { aTitle, database, people, skip, type TestDb } from "./setup";

/** "Meaning" here is which of these words a text has. */
const WORDS = ["office", "memory", "lighthouse", "dragon"];

describe("search by meaning", { skip }, () => {
    let d: TestDb;
    let who: Awaited<ReturnType<typeof people>>;
    let server: Server;
    let model = "embedder-1";
    let down = false;
    let embedded: string[] = [];
    let filter: Record<string, unknown> = {};
    let asked = "";

    before(async () => {
        server = createServer(async (req, res) => {
            const send = (body: unknown) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
            const embedding = req.url!.startsWith("/embed");
            if (embedding && down) return res.writeHead(503).end();
            if (req.url!.endsWith("/v1/models")) return send({ data: [{ id: embedding ? model : "chat" }] });
            let body = "";
            for await (const chunk of req) body += chunk;
            const said = JSON.parse(body);
            if (embedding) {
                embedded.push(...said.input);
                // Out of order, as the format allows.
                return send({ data: said.input.map((text: string, index: number) => ({ index, embedding: [0.1, ...WORDS.map((w) => Number(text.toLowerCase().includes(w)))] })).reverse() });
            }
            if (said.response_format.json_schema.name === "library_filter") return send({ choices: [{ message: { content: JSON.stringify(filter) } }] });
            asked = said.messages[1].content;
            send({ choices: [{ message: { content: JSON.stringify({ picks: [{ number: 1, reason: "First." }] }) } }] });
        });
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        process.env.AI_SERVER_URL = `${at}/ai`;
        process.env.EMBED_SERVER_URL = `${at}/embed/`;
        process.env.TMDB_BASE_URL = `${at}/nothing`;
        d = await database();
        who = await people(d);
        const add = async (name: string, overview: string | null, user = who.alex) => {
            const title = await aTitle(d, { name, overview });
            await d.db.insert(d.schema.entries).values({ userId: user.id, titleId: title.id });
        };
        await add("Split", "Office workers lose their memory.");
        await add("Desk", "A comedy in an office.");
        await add("Wyrm", "A dragon.");
        await add("Blank", null);
        await add("Robin's own", "An office and a memory.", who.robin);
    });
    after(async () => {
        server.close();
        await d.drop();
    });
    const names = async (ids: string[]) => {
        const rows = await d.db.select({ id: d.schema.titles.id, name: d.schema.titles.name }).from(d.schema.titles);
        return ids.map((id) => rows.find((r) => r.id === id)?.name);
    };

    test("titles are read once, and again when the description or the model changes", async () => {
        const { readMeanings, meaningStatus } = await import("../../lib/meanings");
        assert.equal(await readMeanings(), 4);
        assert.equal(await readMeanings(), 0);
        await d.db.update(d.schema.titles).set({ overview: "Two dragons." }).where(eq(d.schema.titles.name, "Wyrm"));
        embedded = [];
        assert.equal(await readMeanings(), 1);
        assert.deepEqual(embedded, ["Wyrm. Two dragons."]);
        model = "embedder-2";
        assert.deepEqual(await meaningStatus(), { model: "embedder-2", read: 0, of: 4 });
        assert.equal(await readMeanings(), 4);
        assert.deepEqual(await meaningStatus(), { model: "embedder-2", read: 4, of: 4 });
    });

    test("something like a title finds the closest, without that title or anybody else's", async () => {
        const { askLibrary } = await import("../../lib/ask-library");
        filter = { like: "split", name: "Split" };
        const got = await askLibrary(who.alex, "something like Split");
        assert.deepEqual(got.understood, ["Like Split"]);
        assert.deepEqual([got.closest, got.fits], [true, 2]);
        assert.deepEqual(await names(got.picks.map((p) => p.id)), ["Desk"]);
        assert.ok(asked.includes("Split, which they compare with, is: Office workers lose their memory."));
        assert.ok(!asked.includes("Robin's own"));
    });

    test("a story described in words finds what is about it", async () => {
        const { askLibrary } = await import("../../lib/ask-library");
        filter = { about: "a dragon" };
        const got = await askLibrary(who.alex, "the one with a dragon");
        assert.deepEqual(await names(got.picks.map((p) => p.id)), ["Wyrm"]);
    });

    test("a question is still answered while the embedding server is off", async () => {
        const { askLibrary } = await import("../../lib/ask-library");
        down = true;
        filter = { about: "a lighthouse" };
        const got = await askLibrary(who.alex, "one about a lighthouse");
        assert.deepEqual([got.closest, got.fits], [false, 4]);
        down = false;
    });
});
