// Alerts: what is worth one, who gets it, and that it is only said once.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { generateVAPIDKeys, WebPushError, type sendNotification } from "web-push";
import { aTitle, database, people, skip, type TestDb } from "./setup";

describe("alerts", { skip }, () => {
    let d: TestDb;
    let who: Awaited<ReturnType<typeof people>>;
    const sent: { to: string; body: string }[] = [];
    const phone: typeof sendNotification = async (to, payload) => {
        sent.push({ to: to.endpoint, body: JSON.parse(String(payload)).body });
        return { statusCode: 201, body: "", headers: {} };
    };
    const NOON = new Date(2026, 11, 24, 12);
    const { p256dh, auth } = { p256dh: "B".repeat(87), auth: "A".repeat(22) };

    before(async () => {
        const keys = generateVAPIDKeys();
        Object.assign(process.env, { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey });
        d = await database();
        who = await people(d);
        await d.db.insert(d.schema.pushSubscriptions).values([
            { userId: who.alex.id, endpoint: "alex-phone", p256dh, auth },
            { userId: who.robin.id, endpoint: "robin-phone", p256dh, auth },
        ]);
    });
    after(() => d.drop());

    test("a fulfilled request and today's episode are told once, to the person they concern", async () => {
        const { sendAlerts } = await import("../../lib/alerts");
        const day = new Date().toLocaleDateString("en-CA");
        const show = await aTitle(d, { name: "Airs Today", kind: "tv", details: { seasonEpisodes: [4], showStatus: "Returning Series", lastEpisode: { season: 1, episode: 1 }, nextEpisode: { season: 1, episode: 2, airDate: day } } });
        const asked = await aTitle(d, { name: "Asked For" });
        await d.db.insert(d.schema.entries).values([
            { userId: who.alex.id, titleId: show.id, status: "in_progress", season: 1, episode: 1 },
            // Sam has no phone signed up, and Robin is not caught up.
            { userId: who.sam.id, titleId: show.id, status: "in_progress", season: 1, episode: 1 },
            { userId: who.robin.id, titleId: show.id, status: "queued" },
        ]);
        await d.db.insert(d.schema.requests).values({ userId: who.alex.id, titleId: asked.id, status: "fulfilled", resolvedAt: new Date() });

        assert.equal(await sendAlerts(new Date(2026, 11, 24, 5), phone), 0);
        assert.equal(await sendAlerts(NOON, phone), 1);
        assert.deepEqual(sent, [{ to: "alex-phone", body: "New episode of Airs Today: season 1, episode 2.\nAsked For, which you asked for, is on Plex." }]);
        assert.equal(await sendAlerts(NOON, phone), 0);
    });

    test("turning alerts on takes today's news as known", async () => {
        const { addSubscription, sendAlerts } = await import("../../lib/alerts");
        await addSubscription(who.sam, { endpoint: "sam-phone", p256dh, auth });
        assert.equal(await sendAlerts(NOON, phone), 0);
    });

    test("a phone that is gone is forgotten", async () => {
        const { sendTo } = await import("../../lib/alerts");
        const gone: typeof sendNotification = async (to) => {
            throw new WebPushError("Gone", 410, {}, "", to.endpoint);
        };
        assert.equal(await sendTo(who.robin.id, { title: "", body: "", url: "/" }, gone), 0);
        assert.equal((await d.db.select().from(d.schema.pushSubscriptions).where(eq(d.schema.pushSubscriptions.userId, who.robin.id))).length, 0);
    });
});
