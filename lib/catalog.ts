// lib/catalog.ts — keeps title rows and their availability in step with the
// sources (TMDB, IGDB, the Game Pass catalogue).
//
// Titles are created the first time anyone adds them, refreshed when a title
// page is opened with stale data, and refreshed in bulk by the daily job
// (app/api/jobs/refresh). Every availability difference a refresh finds is
// written to availability_events, which is what "Changes on your services"
// reads.
import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { GAME_PASS_TIERS, gamePassCatalogue, tiersFor } from "./gamepass";
import { gamesByIds } from "./igdb";
import { tmdbDetails, tmdbProviderList, type ProviderRef, type RegionalAvailability } from "./tmdb";

export type TitleKey = { kind: "movie" | "tv" | "video_game"; source: "tmdb" | "igdb"; sourceId: string };

type AvailabilityType = (typeof schema.availabilityType.enumValues)[number];
type ProviderSource = (typeof schema.providerSource.enumValues)[number];
type Wanted = { region: string; providerId: string; type: AvailabilityType };

/** A title's data is re-read when it is older than this. */
export const STALE_HOURS = 24;

export function parseTitleKey(kind: unknown, source: unknown, sourceId: unknown): TitleKey | null {
    if (typeof sourceId !== "string" || !/^\d{1,12}$/.test(sourceId)) return null;
    if (source === "tmdb" && (kind === "movie" || kind === "tv")) return { kind, source, sourceId };
    if (source === "igdb" && kind === "video_game") return { kind, source, sourceId };
    return null;
}

/** Every region some household is in; availability is kept for each. */
export async function householdRegions(): Promise<string[]> {
    const rows = await db.selectDistinct({ region: schema.households.region }).from(schema.households);
    const regions = rows.map((r) => r.region).filter((r) => /^[A-Z]{2}$/.test(r));
    return regions.length ? regions : ["US"];
}

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

/**
 * PlayStation Plus tiers, so a household can say which it pays for. Nothing
 * fills in which games each tier includes yet: Sony publishes no catalogue
 * feed (see docs/plan.md).
 */
export const PS_PLUS_TIERS = [
    { sourceId: "essential", name: "PS Plus Essential" },
    { sourceId: "extra", name: "PS Plus Extra" },
    { sourceId: "premium", name: "PS Plus Premium" },
] as const;

/** Creates the game subscription rows (Game Pass and PS Plus tiers) if they are missing. */
export async function ensureGameSubscriptions(): Promise<void> {
    await gamePassProviderIds();
    await db
        .insert(schema.providers)
        .values(PS_PLUS_TIERS.map((t) => ({ source: "playstation" as const, sourceId: t.sourceId, name: t.name })))
        .onConflictDoNothing();
}

/** Finds or creates the provider rows for TMDB services, keeping names and logos current. */
async function tmdbProviderIds(refs: ProviderRef[]): Promise<Map<number, string>> {
    const unique = [...new Map(refs.map((r) => [r.tmdbId, r])).values()];
    const out = new Map<number, string>();
    if (unique.length === 0) return out;
    const rows = await db
        .insert(schema.providers)
        .values(unique.map((r) => ({ source: "tmdb" as const, sourceId: String(r.tmdbId), name: r.name, logoUrl: r.logoUrl })))
        .onConflictDoUpdate({
            target: [schema.providers.source, schema.providers.sourceId],
            set: { name: sql`excluded.name`, logoUrl: sql`excluded.logo_url` },
        })
        .returning({ id: schema.providers.id, sourceId: schema.providers.sourceId });
    for (const row of rows) out.set(Number(row.sourceId), row.id);
    return out;
}

/** The Game Pass tiers as provider rows, created on first use. */
export async function gamePassProviderIds(): Promise<Record<string, string>> {
    await db
        .insert(schema.providers)
        .values(GAME_PASS_TIERS.map((t) => ({ source: "xbox" as const, sourceId: t.sourceId, name: t.name })))
        .onConflictDoNothing();
    const rows = await db
        .select({ id: schema.providers.id, sourceId: schema.providers.sourceId })
        .from(schema.providers)
        .where(eq(schema.providers.source, "xbox"));
    return Object.fromEntries(rows.map((r) => [r.sourceId, r.id]));
}

/**
 * Adds a region's streaming services to the providers table so households can
 * pick the ones they pay for. Returns how many TMDB listed.
 */
export async function syncProviderList(region: string): Promise<number> {
    const list = await tmdbProviderList(region);
    await tmdbProviderIds(list);
    await ensureGameSubscriptions();
    return list.length;
}

// ---------------------------------------------------------------------------
// Availability
// ---------------------------------------------------------------------------

/**
 * Makes one title's availability rows, for one kind of provider, match
 * `wanted`. Differences are recorded as events unless `silent` (used the first
 * time a title is read, when everything would otherwise look newly added).
 */
async function syncAvailability(
    titleId: string,
    source: ProviderSource,
    regions: string[],
    wanted: Wanted[],
    silent: boolean,
): Promise<{ added: number; removed: number }> {
    const key = (w: Wanted) => `${w.region}|${w.providerId}|${w.type}`;
    const wantedByKey = new Map(wanted.filter((w) => regions.includes(w.region)).map((w) => [key(w), w]));

    return db.transaction(async (tx) => {
        const existing = await tx
            .select({ region: schema.availability.region, providerId: schema.availability.providerId, type: schema.availability.type })
            .from(schema.availability)
            .innerJoin(schema.providers, eq(schema.providers.id, schema.availability.providerId))
            .where(and(eq(schema.availability.titleId, titleId), eq(schema.providers.source, source), inArray(schema.availability.region, regions)));
        const existingKeys = new Set(existing.map(key));

        const added = [...wantedByKey.values()].filter((w) => !existingKeys.has(key(w)));
        const removed = existing.filter((e) => !wantedByKey.has(key(e)));

        for (const r of removed) {
            await tx
                .delete(schema.availability)
                .where(and(
                    eq(schema.availability.titleId, titleId),
                    eq(schema.availability.region, r.region),
                    eq(schema.availability.providerId, r.providerId),
                    eq(schema.availability.type, r.type),
                ));
        }
        if (added.length) await tx.insert(schema.availability).values(added.map((a) => ({ titleId, ...a })));
        if (existing.length > removed.length) {
            await tx
                .update(schema.availability)
                .set({ checkedAt: new Date() })
                .where(and(eq(schema.availability.titleId, titleId), inArray(schema.availability.region, regions)));
        }
        if (!silent) {
            const events = [
                ...added.map((a) => ({ titleId, ...a, change: "added" as const })),
                ...removed.map((r) => ({ titleId, ...r, change: "removed" as const })),
            ];
            if (events.length) await tx.insert(schema.availabilityEvents).values(events);
        }
        return { added: added.length, removed: removed.length };
    });
}

async function wantedFromTmdb(rows: RegionalAvailability[]): Promise<Wanted[]> {
    const ids = await tmdbProviderIds(rows.map((r) => r.provider));
    return rows.map((r) => ({ region: r.region, providerId: ids.get(r.provider.tmdbId)!, type: r.type }));
}

/** Sets a game's "included with Game Pass" rows from the catalogue, in every region that could be read. */
async function syncGamePassFor(titleId: string, name: string, regions: string[], silent: boolean): Promise<{ added: number; removed: number }> {
    const totals = { added: 0, removed: 0 };
    for (const region of regions) {
        const catalogue = await gamePassCatalogue(region);
        if (!catalogue) continue; // Unknown is not the same as removed.
        const providerIds = await gamePassProviderIds();
        const wanted = tiersFor(catalogue, name).map((tier) => ({ region, providerId: providerIds[tier], type: "included" as const }));
        const result = await syncAvailability(titleId, "xbox", [region], wanted, silent);
        totals.added += result.added;
        totals.removed += result.removed;
    }
    return totals;
}

// ---------------------------------------------------------------------------
// Titles
// ---------------------------------------------------------------------------

/** Re-reads a title from its source and brings its availability up to date. */
export async function refreshTitle(titleId: string): Promise<void> {
    const [title] = await db.select().from(schema.titles).where(eq(schema.titles.id, titleId)).limit(1);
    if (!title) return;
    const firstRead = title.refreshedAt === null;
    const regions = await householdRegions();

    if (title.source === "tmdb" && (title.kind === "movie" || title.kind === "tv")) {
        const d = await tmdbDetails(title.kind, title.sourceId, regions);
        await db
            .update(schema.titles)
            .set({
                name: d.name,
                year: d.year,
                releaseDate: d.releaseDate,
                overview: d.overview,
                posterUrl: d.posterUrl ?? title.posterUrl,
                backdropUrl: d.backdropUrl ?? title.backdropUrl,
                genres: d.genres,
                runtimeMinutes: d.runtimeMinutes,
                details: { ...title.details, ...d.details },
                refreshedAt: new Date(),
            })
            .where(eq(schema.titles.id, titleId));
        await syncAvailability(titleId, "tmdb", regions, await wantedFromTmdb(d.availability), firstRead);
    } else if (title.source === "igdb") {
        const [g] = await gamesByIds([title.sourceId]);
        if (g) {
            await db
                .update(schema.titles)
                .set({
                    name: g.name,
                    year: g.year,
                    releaseDate: g.releaseDate,
                    overview: g.overview,
                    posterUrl: g.posterUrl ?? title.posterUrl,
                    genres: g.genres,
                    details: { ...title.details, platforms: g.platforms },
                    refreshedAt: new Date(),
                })
                .where(eq(schema.titles.id, titleId));
        }
        await syncGamePassFor(titleId, g?.name ?? title.name, regions, firstRead);
    }
    // Board games (BoardGameGeek) are not wired up yet.
}

/** Refreshes a title if its data is old, without ever failing the page that asked. */
export async function refreshIfStale(title: { id: string; refreshedAt: Date | null }): Promise<boolean> {
    if (title.refreshedAt && Date.now() - title.refreshedAt.getTime() < STALE_HOURS * 60 * 60 * 1000) return false;
    try {
        await refreshTitle(title.id);
        return true;
    } catch (error) {
        console.error(`Could not refresh title ${title.id}:`, error);
        return false;
    }
}

/** The id of the title row for something at a source, creating and filling it if it is new. */
export async function ensureTitle(key: TitleKey, fallbackName = "Untitled"): Promise<string> {
    const where = and(eq(schema.titles.source, key.source), eq(schema.titles.kind, key.kind), eq(schema.titles.sourceId, key.sourceId));
    const [existing] = await db.select({ id: schema.titles.id }).from(schema.titles).where(where).limit(1);
    if (existing) return existing.id;

    await db.insert(schema.titles).values({ ...key, name: fallbackName }).onConflictDoNothing();
    const [created] = await db.select({ id: schema.titles.id, refreshedAt: schema.titles.refreshedAt }).from(schema.titles).where(where).limit(1);
    // If the source cannot be reached the row keeps the name it was added
    // under, and fills in the next time it is opened or the daily job runs.
    await refreshIfStale(created);
    return created.id;
}

// ---------------------------------------------------------------------------
// The daily job
// ---------------------------------------------------------------------------

export type RefreshReport = {
    titlesRefreshed: number;
    titlesFailed: number;
    gamePass: { checked: number; added: number; removed: number } | "unavailable";
    providersListed: number | "unavailable";
};

/**
 * Refreshes the titles somebody tracks or owns, stalest first, and the whole
 * Game Pass catalogue. `limit` bounds the TMDB and IGDB calls in one run.
 */
export async function runDailyRefresh(limit = 400): Promise<RefreshReport> {
    const regions = await householdRegions();
    const report: RefreshReport = { titlesRefreshed: 0, titlesFailed: 0, gamePass: "unavailable", providersListed: "unavailable" };

    try {
        let listed = 0;
        for (const region of regions) listed += await syncProviderList(region);
        report.providersListed = listed;
    } catch (error) {
        console.error("Could not list streaming services:", error);
    }

    // Movies and shows that someone tracks, owns or has on Plex.
    const due = await db
        .select({ id: schema.titles.id })
        .from(schema.titles)
        .where(and(
            eq(schema.titles.source, "tmdb"),
            sql`(${schema.titles.refreshedAt} is null or ${schema.titles.refreshedAt} < now() - interval '20 hours')`,
            sql`(exists (select 1 from ${schema.entries} where ${schema.entries.titleId} = ${schema.titles.id})
              or exists (select 1 from ${schema.copies} where ${schema.copies.titleId} = ${schema.titles.id})
              or exists (select 1 from ${schema.plexItems} where ${schema.plexItems.titleId} = ${schema.titles.id}))`,
        ))
        .orderBy(sql`${schema.titles.refreshedAt} asc nulls first`)
        .limit(limit);
    for (const { id } of due) {
        try {
            await refreshTitle(id);
            report.titlesRefreshed++;
        } catch (error) {
            report.titlesFailed++;
            console.error(`Could not refresh title ${id}:`, error);
        }
        // TMDB allows far more than this; there is no reason to hurry.
        await new Promise((resolve) => setTimeout(resolve, 60));
    }

    // Game Pass: one catalogue read covers every game, so check them all.
    const catalogues = await Promise.all(regions.map((region) => gamePassCatalogue(region, { fresh: true })));
    if (catalogues.some(Boolean)) {
        const games = await db
            .select({ id: schema.titles.id, name: schema.titles.name, refreshedAt: schema.titles.refreshedAt })
            .from(schema.titles)
            .where(eq(schema.titles.kind, "video_game"))
            .orderBy(asc(schema.titles.name));
        // The first run has nothing to compare against, so it records no changes.
        const [{ any }] = await db
            .select({ any: sql<boolean>`exists (select 1 from ${schema.availability} a join ${schema.providers} p on p.id = a.provider_id where p.source = 'xbox')` })
            .from(sql`(select 1) as one`);
        const totals = { checked: games.length, added: 0, removed: 0 };
        for (const game of games) {
            const result = await syncGamePassFor(game.id, game.name, regions, !any);
            totals.added += result.added;
            totals.removed += result.removed;
        }
        report.gamePass = totals;
    }

    return report;
}
