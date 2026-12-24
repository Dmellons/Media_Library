// What people watch on Plex reaching their own libraries, with a stand-in server.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { aTitle, database, people, skip, type TestDb } from "./setup";

type Row = Record<string, unknown>;
const seconds = (date: Date) => Math.floor(date.getTime() / 1000);
const HOUR = 3_600_000;

describe("what people watch on Plex", { skip }, () => {
    let d: TestDb;
    let who: Awaited<ReturnType<typeof people>>;
    let server: Server;
    let film: { id: string };
    let show: { id: string };
    /** The owner's marks, and everybody's plays. */
    let marks: Row[] = [];
    let plays: Row[] = [];
    let broken = false;

    before(async () => {
        server = createServer((req, res) => {
            const url = new URL(req.url!, "http://localhost");
            const send = (container: Row) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ MediaContainer: container }));
            const rows = (Metadata: Row[]) => send({ totalSize: Metadata.length, Metadata });
            if (url.pathname === "/library/sections") return send({ Directory: [{ key: "1", type: "movie" }, { key: "2", type: "show" }] });
            if (url.pathname === "/status/sessions/history/all") return broken ? res.writeHead(500).end() : rows(plays.filter((p) => String(p.accountID) === url.searchParams.get("accountID")));
            const type = url.pathname.includes("/1/") ? "movie" : "episode";
            if (url.searchParams.has("unwatched")) return rows(marks.filter((m) => m.type === type));
            return rows([type === "movie" ? { ratingKey: "10", title: "A Film", Guid: [{ id: "tmdb://9001" }] } : { ratingKey: "20", title: "A Show", Guid: [{ id: "tmdb://9002" }] }]);
        });
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        process.env.PLEX_SERVER_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        process.env.PLEX_TOKEN = "stand-in";
        d = await database();
        who = await people(d);
        film = await aTitle(d, { sourceId: "9001", name: "A Film" });
        show = await aTitle(d, { sourceId: "9002", name: "A Show", kind: "tv", details: { seasonEpisodes: [3], showStatus: "Ended" } });
        await d.db.update(d.schema.households).set({ hasPlex: true }).where(eq(d.schema.households.id, who.alex.householdId));
    });
    after(async () => {
        server.close();
        await d.drop();
    });
    beforeEach(async () => {
        [marks, plays, broken] = [[], [], false];
        await d.db.delete(d.schema.entries);
        await d.db.update(d.schema.users).set({ plexAccountId: null, plexWatchedTo: null });
    });

    const link = (user: { id: string }, account: string, since: Date | null) => d.db.update(d.schema.users).set({ plexAccountId: account, plexWatchedTo: since }).where(eq(d.schema.users.id, user.id));
    const entryOf = async (user: { id: string }, title: { id: string }) => {
        const e = d.schema.entries;
        const [entry] = await d.db.select().from(e).where(and(eq(e.userId, user.id), eq(e.titleId, title.id)));
        return entry;
    };
    const sync = async () => {
        const { runPlexSync } = await import("../../lib/plex-sync");
        const report = await runPlexSync();
        assert.ok(typeof report === "object", String(report));
        return report;
    };
    const mark = (at: Date, row: Row) => ({ ...row, viewCount: 1, lastViewedAt: seconds(at) });
    const FILM = { type: "movie", ratingKey: "10" };
    const episode = (index: number) => ({ type: "episode", grandparentRatingKey: "20", parentIndex: 1, index });

    test("the owner's marks finish films and move shows on, for the person linked and nobody else", async () => {
        const now = new Date();
        await link(who.alex, "1", new Date(now.getTime() - HOUR));
        marks = [mark(now, FILM), mark(now, episode(1)), mark(now, episode(2))];
        assert.equal((await sync()).watched, 2);
        assert.equal((await entryOf(who.alex, film)).status, "finished");
        const e = await entryOf(who.alex, show);
        assert.deepEqual([e.status, e.season, e.episode], ["in_progress", 1, 2]);
        assert.equal(await entryOf(who.sam, film), undefined);
        // The same marks again are not news, even after the person takes the film out.
        await d.db.delete(d.schema.entries).where(eq(d.schema.entries.titleId, film.id));
        assert.equal((await sync()).watched, 0);
        assert.equal(await entryOf(who.alex, film), undefined);
    });

    test("what was watched before somebody was linked waits until it is asked for", async () => {
        const before = new Date(Date.now() - 48 * HOUR);
        marks = [mark(before, FILM)];
        await link(who.alex, "1", new Date());
        assert.equal((await sync()).watched, 0);
        await link(who.alex, "1", null);
        assert.equal((await sync()).watched, 1);
        assert.equal(seconds((await entryOf(who.alex, film)).finishedAt!), seconds(before));
    });

    test("anybody else's film is only started, and one account can be two people's", async () => {
        const now = new Date();
        plays = [{ ...FILM, accountID: 7, viewedAt: seconds(now) }, { ...FILM, accountID: 8, viewedAt: seconds(now) }];
        await link(who.alex, "7", new Date(now.getTime() - HOUR));
        await link(who.sam, "7", new Date(now.getTime() - HOUR));
        assert.equal((await sync()).watched, 2);
        for (const user of [who.alex, who.sam]) assert.equal((await entryOf(user, film)).status, "in_progress");
    });

    test("someone whose household does not use the server is left out", async () => {
        await link(who.robin, "7", null);
        plays = [{ ...FILM, accountID: 7, viewedAt: seconds(new Date()) }];
        assert.equal((await sync()).watched, 0);
    });

    test("when the history cannot be read the library still syncs, and nothing is passed over", async () => {
        const since = new Date(Date.now() - HOUR);
        await link(who.sam, "7", since);
        plays = [{ ...FILM, accountID: 7, viewedAt: seconds(new Date()) }];
        broken = true;
        const report = await sync();
        assert.deepEqual([report.onPlex, report.watched], [2, null]);
        broken = false;
        assert.equal((await sync()).watched, 1);
    });
});
