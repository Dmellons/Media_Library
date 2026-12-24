// lib/alerts.ts — tells people's phones when there is something new to watch.
//
// Three things are worth an alert: a new episode of a show somebody is up to
// date with, a queued title reaching the household's services, and a Plex request
// that has been added. instrumentation.ts looks every quarter of an hour.
//
// The message goes through the browser maker's service (Apple, Google or
// Mozilla), encrypted so that only the phone can read it.
import "server-only";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { sendNotification, WebPushError } from "web-push";
import { db, schema } from "@/db";
import { isWakingHour, messageFor, type Alert, type Message } from "./alert-text";
import { appUrl } from "./app-url";
import { today } from "./labels";
import { serviceChanges, upNext } from "./queries";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Something older than this is no longer news, for example after the server was off. */
const NEWS_DAYS = 2;
const SEND_TIMEOUT_MS = 10_000;

export const alertsConfigured = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

/** What is new for one person, whether or not they have been told. */
export async function newsFor(viewer: { id: string; householdId: string }): Promise<Alert[]> {
    const [shows, changes, requests] = await Promise.all([
        upNext(viewer, Infinity),
        serviceChanges(viewer, NEWS_DAYS),
        db
            .select({ id: schema.requests.id, titleId: schema.requests.titleId, name: schema.titles.name })
            .from(schema.requests)
            .innerJoin(schema.titles, eq(schema.titles.id, schema.requests.titleId))
            .where(and(eq(schema.requests.userId, viewer.id), eq(schema.requests.status, "fulfilled"), gt(schema.requests.resolvedAt, sql`now() - make_interval(days => ${NEWS_DAYS})`))),
    ]);
    const now = today();
    const recent = new Date(Date.now() - NEWS_DAYS * DAY_MS).toLocaleDateString("en-CA");
    return [
        // Only the episode they are waiting for: somebody a season behind is not waiting for this week's.
        ...shows.flatMap(({ id, name, show }): Alert[] => {
            const next = show?.next;
            if (!next?.airDate || next.airDate > now || next.airDate < recent) return [];
            const which = next.episode === 1 ? `Season ${next.season} of ${name} has started.` : `New episode of ${name}: season ${next.season}, episode ${next.episode}.`;
            return [{ key: `episode:${id}:${next.season}:${next.episode}`, text: which, url: `/title/${id}` }];
        }),
        ...requests.map((r) => ({ key: `request:${r.id}`, text: `${r.name}, which you asked for, is on Plex.`, url: `/title/${r.titleId}` })),
        ...changes
            .filter((c) => c.change === "added" && c.status === "queued")
            .map((c) => ({ key: `service:${c.titleId}:${c.provider}:${c.at.toISOString().slice(0, 10)}`, text: `${c.name} is now on ${c.provider}.`, url: `/title/${c.titleId}` })),
    ];
}

/** Sends to every browser a person signed up. Returns how many took it. `send` is only ever given by tests. */
export async function sendTo(userId: string, message: Message, send: typeof sendNotification = sendNotification): Promise<number> {
    if (!alertsConfigured()) return 0;
    const subscriptions = await db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, userId));
    const results = await Promise.all(
        subscriptions.map(async ({ id, endpoint, p256dh, auth }) => {
            try {
                await send({ endpoint, keys: { p256dh, auth } }, JSON.stringify(message), {
                    vapidDetails: { subject: appUrl(), publicKey: process.env.VAPID_PUBLIC_KEY!, privateKey: process.env.VAPID_PRIVATE_KEY! },
                    // A phone that is off all day has no use for this morning's news.
                    TTL: 12 * 60 * 60,
                    timeout: SEND_TIMEOUT_MS,
                });
                return true;
            } catch (error) {
                // Gone: the app was removed from the phone, or alerts were turned off there.
                if (error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410)) {
                    await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.id, id));
                } else {
                    console.error("Could not send an alert:", error instanceof Error ? error.message : error);
                }
                return false;
            }
        }),
    );
    return results.filter(Boolean).length;
}

/** Tells everybody who asked for alerts what is new. Safe to call as often as you like. */
export async function sendAlerts(now = new Date(), send?: typeof sendNotification): Promise<number> {
    if (!alertsConfigured() || !isWakingHour(now)) return 0;
    const { users: u, pushSubscriptions: p, alertsSent: s } = schema;
    const people = await db.select({ id: u.id, householdId: u.householdId }).from(u).where(sql`exists (select 1 from ${p} where ${p.userId} = ${u.id})`);
    let told = 0;
    for (const person of people) {
        const news = await newsFor(person);
        if (news.length === 0) continue;
        // Written down before it is sent: better one alert lost than one repeated every quarter of an hour.
        const claimed = await db.insert(s).values(news.map(({ key }) => ({ userId: person.id, key }))).onConflictDoNothing().returning({ key: s.key });
        const message = messageFor(news.filter((n) => claimed.some((c) => c.key === n.key)));
        if (message && (await sendTo(person.id, message, send)) > 0) told++;
    }
    await db.delete(s).where(lt(s.at, sql`now() - interval '60 days'`));
    return told;
}

/** Turns alerts on for one browser. What is news at this moment is taken as known, so the first alert is about something new. */
export async function addSubscription(viewer: { id: string; householdId: string }, sub: { endpoint: string; p256dh: string; auth: string }): Promise<void> {
    const { pushSubscriptions: p, alertsSent: s } = schema;
    const news = await newsFor(viewer);
    await db.insert(p).values({ ...sub, userId: viewer.id }).onConflictDoUpdate({ target: p.endpoint, set: { ...sub, userId: viewer.id } });
    if (news.length > 0) await db.insert(s).values(news.map(({ key }) => ({ userId: viewer.id, key }))).onConflictDoNothing();
}

export async function removeSubscription(viewer: { id: string }, endpoint: string): Promise<void> {
    const p = schema.pushSubscriptions;
    await db.delete(p).where(and(eq(p.userId, viewer.id), eq(p.endpoint, endpoint)));
}
