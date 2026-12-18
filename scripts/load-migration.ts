// scripts/load-migration.ts
//
// Loads the Watchlist export (data/export/) into Postgres, using the same
// transform the dry run reports on. One transaction: it either all lands or
// none of it does.
//
//   npm run migrate:load            refuses if the database already holds users
//   npm run migrate:load -- --reset empties the migrated tables first, then loads
//
// Run it again with --reset after a fresh `npm run export:appwrite` to pick up
// changes made in the old app. Never touches the old app's data.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../db/schema";
import { configFromEnv } from "../migration/config";
import { transform, verify } from "../migration/transform";

const reset = process.argv.includes("--reset");
const dir = join(process.cwd(), "data", "export");
const read = (name: string) => {
    const file = join(dir, `${name}.json`);
    if (!existsSync(file)) throw new Error(`Missing ${file}. Run "npm run export:appwrite" first.`);
    return JSON.parse(readFileSync(file, "utf8"));
};

/** TMDB provider id -> name and logo, so subscriptions have readable names. */
async function tmdbProviders(region: string): Promise<Map<number, { name: string; logoUrl: string | null }>> {
    const out = new Map<number, { name: string; logoUrl: string | null }>();
    const token = process.env.TMDB_READ_ACCESS_TOKEN;
    if (!token) return out;
    for (const type of ["movie", "tv"]) {
        try {
            const res = await fetch(`https://api.themoviedb.org/3/watch/providers/${type}?watch_region=${region}`, {
                headers: { accept: "application/json", Authorization: `Bearer ${token}` },
            });
            if (!res.ok) continue;
            const data = (await res.json()) as { results?: { provider_id: number; provider_name: string; logo_path?: string }[] };
            for (const p of data.results ?? []) {
                out.set(p.provider_id, {
                    name: p.provider_name,
                    logoUrl: p.logo_path ? `https://image.tmdb.org/t/p/w92${p.logo_path}` : null,
                });
            }
        } catch {
            // Names are a nicety; the load does not depend on TMDB being reachable.
        }
    }
    return out;
}

function chunks<T>(rows: T[], size = 500): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
    return out;
}

async function main() {
    const result = transform(
        { users: read("users"), watchlist: read("watchlist"), ratings: read("ratings") },
        configFromEnv(),
    );
    const problems = verify(result);
    if (problems.length) {
        console.error("The export failed its checks; nothing was written:");
        for (const p of problems) console.error(`  ! ${p}`);
        process.exit(1);
    }

    const providerInfo = await tmdbProviders("US");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const db = drizzle(pool, { schema });

    try {
        await db.transaction(async (tx) => {
            const [{ count }] = await tx.select({ count: sql<number>`count(*)::int` }).from(schema.users);
            if (count > 0 && !reset) {
                throw new Error(`The database already holds ${count} users. Pass --reset to replace the migrated data.`);
            }
            if (reset) {
                // Everything the load writes. Titles and providers go too, so a
                // reload starts clean; anything added in the new app is lost.
                await tx.execute(sql`truncate table
                    suggestions, requests, plex_items, availability_events, availability,
                    household_services, providers, plays, barcode_titles, barcodes, copies,
                    entries, titles, friendships, users, households
                    restart identity cascade`);
            }

            // Households
            const householdId = new Map<string, string>();
            for (const h of result.households) {
                const [row] = await tx.insert(schema.households).values({ name: h.name, hasPlex: h.hasPlex }).returning({ id: schema.households.id });
                householdId.set(h.key, row.id);
            }

            // Users
            const userId = new Map<string, string>();
            for (const u of result.users) {
                const [row] = await tx.insert(schema.users).values({
                    householdId: householdId.get(u.householdKey)!,
                    email: u.email,
                    name: u.name,
                    avatarUrl: u.avatarUrl,
                    role: u.role,
                    canRequestPlex: u.canRequestPlex,
                    steamId: u.steamId,
                    legacyId: u.legacyId,
                    ...(u.createdAt ? { createdAt: new Date(u.createdAt) } : {}),
                }).returning({ id: schema.users.id });
                userId.set(u.legacyId, row.id);
            }

            // Titles
            const titleId = new Map<string, string>();
            for (const batch of chunks(result.titles)) {
                const rows = await tx.insert(schema.titles).values(batch.map((t) => ({
                    kind: t.kind,
                    source: t.source,
                    sourceId: t.sourceId,
                    name: t.name,
                    year: t.year,
                    releaseDate: t.releaseDate,
                    overview: t.overview,
                    posterUrl: t.posterUrl,
                    backdropUrl: t.backdropUrl,
                    genres: t.genres,
                }))).returning({ id: schema.titles.id, kind: schema.titles.kind, source: schema.titles.source, sourceId: schema.titles.sourceId });
                for (const r of rows) titleId.set(`${r.source}:${r.kind}:${r.sourceId}`, r.id);
            }

            // Entries
            for (const batch of chunks(result.entries)) {
                await tx.insert(schema.entries).values(batch.map((e) => ({
                    userId: userId.get(e.userLegacyId)!,
                    titleId: titleId.get(e.titleKey)!,
                    status: e.status,
                    rating: e.rating,
                    ratingVisibility: e.ratingVisibility,
                    review: e.review,
                    notes: e.notes,
                    tags: e.tags,
                    isFavorite: e.isFavorite,
                    finishedAt: e.finishedAt ? new Date(e.finishedAt) : null,
                    timesFinished: e.timesFinished,
                    addedAt: new Date(e.addedAt),
                    updatedAt: new Date(e.updatedAt),
                })));
            }

            // Copies
            for (const batch of chunks(result.copies)) {
                await tx.insert(schema.copies).values(batch.map((c) => ({
                    householdId: householdId.get(c.householdKey)!,
                    titleId: titleId.get(c.titleKey)!,
                    medium: c.medium,
                    format: c.format as (typeof schema.copyFormat.enumValues)[number],
                    addedBy: userId.get(c.addedByLegacyId)!,
                    addedAt: new Date(c.addedAt),
                })));
            }

            // Plex requests
            if (result.requests.length) {
                await tx.insert(schema.requests).values(result.requests.map((r) => ({
                    userId: userId.get(r.userLegacyId)!,
                    titleId: titleId.get(r.titleKey)!,
                    createdAt: new Date(r.createdAt),
                })));
            }

            // Subscriptions, with the providers they point at
            const providerId = new Map<number, string>();
            for (const tmdbId of new Set(result.services.map((s) => s.tmdbProviderId))) {
                const info = providerInfo.get(tmdbId);
                const [row] = await tx.insert(schema.providers).values({
                    source: "tmdb",
                    sourceId: String(tmdbId),
                    name: info?.name ?? `Provider ${tmdbId}`,
                    logoUrl: info?.logoUrl ?? null,
                }).returning({ id: schema.providers.id });
                providerId.set(tmdbId, row.id);
            }
            if (result.services.length) {
                await tx.insert(schema.householdServices).values(result.services.map((s) => ({
                    householdId: householdId.get(s.householdKey)!,
                    providerId: providerId.get(s.tmdbProviderId)!,
                })));
            }
        });

        const counts = await db.execute(sql`
            select 'households' as t, count(*)::int as n from households union all
            select 'users', count(*)::int from users union all
            select 'titles', count(*)::int from titles union all
            select 'entries', count(*)::int from entries union all
            select 'copies', count(*)::int from copies union all
            select 'requests', count(*)::int from requests union all
            select 'providers', count(*)::int from providers union all
            select 'household_services', count(*)::int from household_services`);
        console.log("Loaded. Rows now in the database:");
        for (const row of counts.rows as { t: string; n: number }[]) console.log(`  ${row.t.padEnd(20)} ${row.n}`);
    } finally {
        await pool.end();
    }
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
});
