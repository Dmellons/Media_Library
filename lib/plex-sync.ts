// lib/plex-sync.ts — makes plex_items match what is on the Plex server.
//
// There is one server, and every household marked `has_plex` watches from it.
// A sync runs in the daily job and from Settings > Plex. New titles are saved
// with only the name and year Plex gave; TMDB is read for the rest when
// somebody opens or adds one, or when the daily job reaches it.
import "server-only";
import { and, asc, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { today } from "./labels";
import { PlexError, plexConfigured, plexWatches, readPlexLibrary } from "./plex";
import { uniqueTitles, type MatchedTitle, type PlexItem } from "./plex-library";
import { filmChange, showChange, type Watch } from "./plex-watched";
import { seasonDates } from "./queries";
import { tmdbFind } from "./tmdb";

const CHUNK = 500;
/** A sync that has been going this long was cut off, by a restart for example. */
const STUCK_MINUTES = 15;
const KEEP_DAYS = 30;

const chunks = <T>(list: T[]): T[][] => Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));

const running = () => and(isNull(schema.plexSyncs.finishedAt), sql`${schema.plexSyncs.startedAt} > now() - make_interval(mins => ${STUCK_MINUTES})`);

/** Marks a sync as started. Null when one is already going. */
export async function beginPlexSync(): Promise<string | null> {
    return db.transaction(async (tx) => {
        // Two presses at once wait here, so the second one sees the first's row.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('plex_sync'))`);
        const [going] = await tx.select({ id: schema.plexSyncs.id }).from(schema.plexSyncs).where(running()).limit(1);
        if (going) return null;
        await tx.delete(schema.plexSyncs).where(lt(schema.plexSyncs.startedAt, sql`now() - make_interval(days => ${KEEP_DAYS})`));
        const [row] = await tx.insert(schema.plexSyncs).values({}).returning({ id: schema.plexSyncs.id });
        return row.id;
    });
}

export type PlexReport = { onPlex: number; added: number; removed: number; unmatched: number; requestsFulfilled: number; watched: number | null };

/** Does the sync that beginPlexSync() marked as started, and records how it went. Never throws. */
export async function finishPlexSync(syncId: string): Promise<PlexReport | "failed"> {
    try {
        const { unmatched, complete, titleOf, ...counts } = await syncLibrary();
        // With a title still to be looked up, what was watched of it would be passed over for good.
        const watched = !complete ? null : await syncWatched(titleOf).catch((error) => {
            console.error("Could not read what was watched on Plex:", error);
            return null;
        });
        await db.update(schema.plexSyncs).set({ ...counts, watched, unmatched, finishedAt: new Date() }).where(eq(schema.plexSyncs.id, syncId));
        return { ...counts, watched, unmatched: unmatched.length };
    } catch (error) {
        console.error("Plex sync failed:", error);
        const message = error instanceof PlexError ? error.message : "Something went wrong part-way. The details are in the server's log.";
        await db
            .update(schema.plexSyncs)
            .set({ error: message, finishedAt: new Date() })
            .where(eq(schema.plexSyncs.id, syncId))
            .catch((e) => console.error("Could not record the failed Plex sync:", e));
        return "failed";
    }
}

/** For the daily job. */
export async function runPlexSync(): Promise<PlexReport | "not set up" | "already running" | "failed"> {
    if (!plexConfigured()) return "not set up";
    try {
        const syncId = await beginPlexSync();
        return syncId ? await finishPlexSync(syncId) : "already running";
    } catch (error) {
        console.error("Could not start the Plex sync:", error);
        return "failed";
    }
}

/** Finds each item's TMDB id: Plex usually has it, and TMDB can look up the others by IMDb or TheTVDB id. */
async function matchToTmdb(items: PlexItem[]): Promise<{ matched: MatchedTitle[]; unmatched: schema.PlexUnmatched[]; complete: boolean }> {
    let complete = true;
    const matched: MatchedTitle[] = [];
    const unmatched: schema.PlexUnmatched[] = [];
    const queue = [...items];
    const worker = async () => {
        for (let item = queue.shift(); item; item = queue.shift()) {
            const { key, kind, name, year, addedAt, ids } = item;
            const sourceId =
                ids.tmdb ??
                (await tmdbFind(kind, ids).catch((error) => {
                    console.error("Could not look up a Plex item at TMDB:", error);
                    complete = false;
                    return null;
                }));
            if (sourceId) matched.push({ key, kind, sourceId, name, year, addedAt });
            else unmatched.push({ kind, name, year });
        }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    return { matched, unmatched: unmatched.sort((a, b) => a.name.localeCompare(b.name)), complete };
}

async function syncLibrary() {
    const { matched, unmatched, complete } = await matchToTmdb(await readPlexLibrary());
    const titles = uniqueTitles(matched);
    // An empty answer is far likelier to be a server still starting up than a library someone emptied.
    if (titles.length === 0) throw new PlexError("Plex listed no films or shows, so nothing was changed.");

    return db.transaction(async (tx) => {
        const households = await tx.select({ id: schema.households.id }).from(schema.households).where(eq(schema.households.hasPlex, true)).for("update");
        if (households.length === 0) throw new PlexError("No household is marked as using this Plex server.");

        const arrived = new Map<string, Date | null>();
        const idOf = new Map<string, string>();
        for (const chunk of chunks(titles)) {
            await tx
                .insert(schema.titles)
                .values(chunk.map((t) => ({ kind: t.kind, source: "tmdb" as const, sourceId: t.sourceId, name: t.name, year: t.year })))
                .onConflictDoNothing();
            const rows = await tx
                .select({ id: schema.titles.id, kind: schema.titles.kind, sourceId: schema.titles.sourceId })
                .from(schema.titles)
                .where(and(eq(schema.titles.source, "tmdb"), inArray(schema.titles.sourceId, chunk.map((t) => t.sourceId))));
            const ids = new Map(rows.map((r) => [`${r.kind}:${r.sourceId}`, r.id]));
            for (const [key, id] of ids) idOf.set(key, id);
            for (const t of chunk) arrived.set(ids.get(`${t.kind}:${t.sourceId}`)!, t.addedAt);
        }

        // Counted by title, not by household, so two households do not double the numbers.
        const added = new Set<string>();
        const removed = new Set<string>();
        for (const household of households) {
            const before = await tx.select({ titleId: schema.plexItems.titleId }).from(schema.plexItems).where(eq(schema.plexItems.householdId, household.id));
            const had = new Set(before.map((r) => r.titleId));
            for (const titleId of arrived.keys()) if (!had.has(titleId)) added.add(titleId);
            // With a lookup missing, a title that seems gone may only be one that could not be matched today.
            const gone = complete ? [...had].filter((titleId) => !arrived.has(titleId)) : [];
            for (const titleId of gone) removed.add(titleId);

            for (const chunk of chunks(gone)) {
                await tx.delete(schema.plexItems).where(and(eq(schema.plexItems.householdId, household.id), inArray(schema.plexItems.titleId, chunk)));
            }
            for (const chunk of chunks([...arrived])) {
                await tx
                    .insert(schema.plexItems)
                    .values(chunk.map(([titleId, addedAt]) => ({ householdId: household.id, titleId, addedAt })))
                    .onConflictDoUpdate({ target: [schema.plexItems.householdId, schema.plexItems.titleId], set: { addedAt: sql`excluded.added_at` } });
            }
        }

        // The point of a request is that the title is on the server, whichever household asked.
        const fulfilled = await tx
            .update(schema.requests)
            .set({ status: "fulfilled", resolvedAt: new Date() })
            .where(and(
                eq(schema.requests.status, "open"),
                sql`exists (select 1 from ${schema.plexItems} where ${schema.plexItems.titleId} = ${schema.requests.titleId})`,
            ))
            .returning({ id: schema.requests.id });

        // The server lists the same film more than once when it has it in two libraries.
        const titleOf = new Map(matched.flatMap((m): [string, string][] => (m.key ? [[m.key, idOf.get(`${m.kind}:${m.sourceId}`)!]] : [])));
        return { onPlex: titles.length, added: added.size, removed: removed.size, requestsFulfilled: fulfilled.length, unmatched, complete, titleOf };
    });
}

// ---------------------------------------------------------------------------
// What people watched
// ---------------------------------------------------------------------------

/** Brings each linked person's library up to what they watched since the last look. Returns how many entries changed. */
async function syncWatched(titleOf: Map<string, string>): Promise<number> {
    const { users: u, households: h } = schema;
    const people = await db
        .select({ id: u.id, account: u.plexAccountId, since: u.plexWatchedTo })
        .from(u)
        .innerJoin(h, eq(h.id, u.householdId))
        .where(and(sql`${u.plexAccountId} is not null`, eq(h.hasPlex, true)));
    // Two people who watch on one account are both brought up to date from one read of it.
    const read = new Map<string, ReturnType<typeof plexWatches>>();
    let changed = 0;
    for (const person of people) {
        const account = person.account!;
        if (!read.has(account)) read.set(account, plexWatches(account));
        const { sure, watches } = await read.get(account)!;
        changed += await applyWatches(person, titleOf, watches, sure);
    }
    return changed;
}

async function applyWatches(person: { id: string; account: string | null; since: Date | null }, titleOf: Map<string, string>, watches: Watch[], sure: boolean): Promise<number> {
    const { entries: e, titles: t, users: u } = schema;
    const { since } = person;
    const byTitle = new Map<string, Watch[]>();
    for (const watch of watches) {
        const titleId = titleOf.get(watch.key);
        if (titleId) byTitle.set(titleId, [...(byTitle.get(titleId) ?? []), watch]);
    }
    const fresh = [...byTitle].filter(([, seen]) => seen.some((w) => !since || w.at > since)).map(([titleId]) => titleId);
    const dates = await seasonDates(fresh);
    let changed = 0;

    await db.transaction(async (tx) => {
        for (const chunk of chunks(fresh)) {
            const rows = await tx
                .select({
                    titleId: t.id, kind: t.kind, details: t.details,
                    entry: { id: e.id, status: e.status, season: e.season, episode: e.episode, startedAt: e.startedAt, finishedAt: e.finishedAt, timesFinished: e.timesFinished },
                })
                .from(t)
                .leftJoin(e, and(eq(e.titleId, t.id), eq(e.userId, person.id)))
                .where(inArray(t.id, chunk));
            for (const { titleId, kind, details, entry } of rows) {
                const seen = byTitle.get(titleId)!;
                const change =
                    kind === "movie"
                        ? filmChange(entry, new Date(Math.max(...seen.map((w) => w.at.getTime()))), sure)
                        : showChange(entry, seen.flatMap((w) => (w.episode ? [{ episode: w.episode, at: w.at }] : [])), since, details, dates.get(titleId) ?? [], today());
                if (!change) continue;
                await tx.insert(e).values({ userId: person.id, titleId, ...change }).onConflictDoUpdate({ target: [e.userId, e.titleId], set: { ...change, updatedAt: new Date() } });
                changed++;
            }
        }
        // Only while still linked to the same account: an admin may have changed it during the read.
        const latest = watches.reduce((most, w) => Math.max(most, w.at.getTime()), since?.getTime() ?? 0);
        if (latest > 0) await tx.update(u).set({ plexWatchedTo: new Date(latest) }).where(and(eq(u.id, person.id), eq(u.plexAccountId, person.account!)));
    });
    return changed;
}

// ---------------------------------------------------------------------------
// What Settings > Plex shows
// ---------------------------------------------------------------------------

export async function plexOverview() {
    const [[latest], [lastGood], [going], requests, households, people] = await Promise.all([
        db.select().from(schema.plexSyncs).orderBy(desc(schema.plexSyncs.startedAt)).limit(1),
        db
            .select()
            .from(schema.plexSyncs)
            .where(and(isNull(schema.plexSyncs.error), sql`${schema.plexSyncs.finishedAt} is not null`))
            .orderBy(desc(schema.plexSyncs.startedAt))
            .limit(1),
        db.select({ id: schema.plexSyncs.id }).from(schema.plexSyncs).where(running()).limit(1),
        db
            .select({
                id: schema.requests.id,
                createdAt: schema.requests.createdAt,
                titleId: schema.titles.id,
                name: schema.titles.name,
                kind: schema.titles.kind,
                year: schema.titles.year,
                posterUrl: schema.titles.posterUrl,
                requestedBy: schema.users.name,
            })
            .from(schema.requests)
            .innerJoin(schema.titles, eq(schema.titles.id, schema.requests.titleId))
            .innerJoin(schema.users, eq(schema.users.id, schema.requests.userId))
            .where(eq(schema.requests.status, "open"))
            .orderBy(asc(schema.requests.createdAt)),
        db.select({ id: schema.households.id, name: schema.households.name, hasPlex: schema.households.hasPlex }).from(schema.households).orderBy(schema.households.createdAt),
        db
            .select({ id: schema.users.id, name: schema.users.name, plexAccountId: schema.users.plexAccountId })
            .from(schema.users)
            .innerJoin(schema.households, eq(schema.households.id, schema.users.householdId))
            .where(eq(schema.households.hasPlex, true))
            .orderBy(schema.households.createdAt, schema.users.createdAt),
    ]);
    return { lastGood: lastGood ?? null, error: latest?.error ?? null, running: Boolean(going), requests, households, people };
}
