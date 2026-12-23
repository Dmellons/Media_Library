// scripts/dev-seed.ts — an invented household for trying the app on a machine
// that has no real data (a fresh checkout, a cloud session).
//
//   npx tsx --env-file=.env scripts/dev-seed.ts
//
// It refuses to run against a database that already has users, because it
// creates signed-in sessions with known cookies: ml_session=dev-session for Alex,
// and ml_session=dev-session-robin for Robin, a friend in another household.
import { createHash } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../db/schema";
import type { Kind, Source } from "../lib/labels";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool, { schema });
const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);

async function main() {
    if ((await db.select({ id: schema.users.id }).from(schema.users).limit(1)).length) {
        throw new Error("This database already has users. The seed only fills an empty one.");
    }

    const [home] = await db.insert(schema.households).values({ name: "Example household", hasPlex: true }).returning();
    const [alex, sam] = await db
        .insert(schema.users)
        .values([
            { householdId: home.id, email: "alex@example.com", name: "Alex Example", role: "admin", canRequestPlex: true },
            { householdId: home.id, email: "sam@example.com", name: "Sam Example" },
        ])
        .returning();
    const [robinHome, kitHome] = await db.insert(schema.households).values([{ name: "Robin's household" }, { name: "Kit's household" }]).returning();
    const [robin, kit] = await db
        .insert(schema.users)
        .values([
            { householdId: robinHome.id, email: "robin@example.com", name: "Robin Placeholder", ratingVisibility: "friends" },
            { householdId: kitHome.id, email: "kit@example.com", name: "Kit Sample" },
        ])
        .returning();
    await db.insert(schema.friendships).values([
        { userId: alex.id, friendId: robin.id, status: "accepted" },
        { userId: kit.id, friendId: alex.id },
    ]);
    await db.insert(schema.sessions).values(
        [["dev-session", alex.id], ["dev-session-robin", robin.id]].map(([token, userId]) => ({
            tokenHash: createHash("sha256").update(token).digest("hex"),
            userId,
            expiresAt: daysAgo(-30),
        })),
    );

    const providers = await db
        .insert(schema.providers)
        .values([
            { source: "tmdb", sourceId: "8", name: "Netflix" },
            { source: "tmdb", sourceId: "1899", name: "Max" },
            { source: "tmdb", sourceId: "15", name: "Hulu" },
            { source: "tmdb", sourceId: "337", name: "Disney Plus" },
            { source: "tmdb", sourceId: "2", name: "Apple TV" },
            { source: "xbox", sourceId: "console", name: "Game Pass (Console)" },
            { source: "xbox", sourceId: "pc", name: "PC Game Pass" },
        ])
        .returning();
    const p = Object.fromEntries(providers.map((row) => [row.name, row.id]));
    await db.insert(schema.householdServices).values(["Netflix", "Max", "PC Game Pass"].map((name) => ({ householdId: home.id, providerId: p[name] })));

    type Seed = {
        kind: Kind;
        source: Source;
        sourceId: string;
        name: string;
        year: number;
        runtime?: number;
        details?: schema.TitleDetails;
        status?: "queued" | "in_progress" | "finished" | null;
        rating?: number;
        at?: [season: number, episode: number];
        sam?: "queued" | "finished";
        /** Robin's rating, shared with friends unless it is marked private. */
        robin?: number;
        robinPrivate?: boolean;
        on?: string[];
        copy?: (typeof schema.copyFormat.enumValues)[number];
        platform?: string;
        plex?: boolean;
    };
    const seeds: Seed[] = [
        { kind: "movie", source: "tmdb", sourceId: "693134", name: "Dune: Part Two", year: 2024, runtime: 166, status: "queued", sam: "queued", on: ["Max"] },
        { kind: "movie", source: "tmdb", sourceId: "335984", name: "Blade Runner 2049", year: 2017, runtime: 164, status: "queued", sam: "queued", copy: "bluray_4k" },
        { kind: "tv", source: "tmdb", sourceId: "95396", name: "Severance", year: 2022, runtime: 50, details: { seasons: 2, seasonEpisodes: [9, 10] }, status: "queued", plex: true, on: ["Apple TV"] },
        { kind: "movie", source: "tmdb", sourceId: "666277", name: "Past Lives", year: 2023, runtime: 106, status: "queued", on: ["Netflix"] },
        { kind: "movie", source: "tmdb", sourceId: "872585", name: "Oppenheimer", year: 2023, runtime: 180, status: "queued", on: ["Hulu"], robin: 3, robinPrivate: true },
        { kind: "tv", source: "tmdb", sourceId: "126308", name: "Shōgun", year: 2024, runtime: 60, details: { seasons: 1, seasonEpisodes: [10] }, status: "in_progress", at: [1, 6], on: ["Hulu"] },
        { kind: "tv", source: "tmdb", sourceId: "83867", name: "Andor", year: 2022, runtime: 45, details: { seasons: 2, seasonEpisodes: [12, 12] }, status: "in_progress", at: [2, 11], on: ["Disney Plus"] },
        { kind: "movie", source: "tmdb", sourceId: "603", name: "The Matrix", year: 1999, runtime: 136, status: "finished", rating: 9, sam: "finished", copy: "bluray_4k", robin: 7 },
        { kind: "movie", source: "tmdb", sourceId: "329865", name: "Arrival", year: 2016, runtime: 116, status: "finished", rating: 10, on: ["Netflix"], robin: 9 },
        { kind: "video_game", source: "igdb", sourceId: "113112", name: "Hades", year: 2020, status: "queued", on: ["PC Game Pass", "Game Pass (Console)"] },
        { kind: "video_game", source: "igdb", sourceId: "119171", name: "Baldur's Gate 3", year: 2023, status: "in_progress", copy: "steam" },
        { kind: "video_game", source: "igdb", sourceId: "17000", name: "Stardew Valley", year: 2016, status: null, copy: "steam", on: ["PC Game Pass"] },
        { kind: "video_game", source: "igdb", sourceId: "26226", name: "Celeste", year: 2018, status: null, copy: "steam" },
        { kind: "video_game", source: "igdb", sourceId: "119133", name: "Elden Ring", year: 2022, status: null, copy: "game_disc", platform: "PS5" },
        { kind: "board_game", source: "bgg", sourceId: "266192", name: "Wingspan", year: 2019, runtime: 70, details: { minPlayers: 1, maxPlayers: 5 }, status: null, copy: "board_game", robin: 8 },
        { kind: "board_game", source: "bgg", sourceId: "178900", name: "Codenames", year: 2015, runtime: 15, details: { minPlayers: 2, maxPlayers: 8 }, status: null, copy: "board_game" },
        { kind: "book", source: "openlibrary", sourceId: "OL100W", name: "The Glass Orchard", year: 1998, details: { authors: ["Nora Example"], pages: 412 }, status: "in_progress", copy: "paperback" },
        { kind: "book", source: "openlibrary", sourceId: "OL101W", name: "A Short Walk Home", year: 2015, details: { authors: ["Tom Placeholder"], pages: 208 }, status: "queued", copy: "hardcover" },
        { kind: "comic", source: "metron", sourceId: "5010", name: "Starfall #10", year: 2013, details: { authors: ["Wren Writer"], pages: 32 }, status: null, copy: "comic_issue" },
        { kind: "comic", source: "metron", sourceId: "5002", name: "Starfall #2", year: 2012, details: { authors: ["Wren Writer"], pages: 32 }, status: null, copy: "comic_issue" },
    ];

    for (const [i, s] of seeds.entries()) {
        const [title] = await db
            .insert(schema.titles)
            .values({
                kind: s.kind,
                source: s.source,
                sourceId: s.sourceId,
                name: s.name,
                year: s.year,
                runtimeMinutes: s.runtime,
                details: s.details ?? {},
                overview: `An invented description of ${s.name}, long enough to wrap onto a second line on a phone screen.`,
                genres: s.kind === "movie" ? ["Science Fiction", "Drama"] : [],
                refreshedAt: new Date(),
            })
            .returning();
        if (s.status !== undefined) {
            await db.insert(schema.entries).values({
                userId: alex.id,
                titleId: title.id,
                status: s.status,
                rating: s.rating,
                season: s.at?.[0],
                episode: s.at?.[1],
                addedAt: daysAgo(40 - i),
                updatedAt: daysAgo(i),
            });
        }
        if (s.sam) await db.insert(schema.entries).values({ userId: sam.id, titleId: title.id, status: s.sam, rating: s.sam === "finished" ? 8 : null });
        if (s.robin) {
            await db.insert(schema.entries).values({ userId: robin.id, titleId: title.id, status: "finished", rating: s.robin, ratedAt: daysAgo(i), ratingVisibility: s.robinPrivate ? "private" : "friends" });
        }
        if (s.on) await db.insert(schema.availability).values(s.on.map((name) => ({ titleId: title.id, region: "US", providerId: p[name], type: s.kind === "video_game" ? ("included" as const) : ("stream" as const) })));
        if (s.copy) {
            await db.insert(schema.copies).values({
                householdId: home.id,
                titleId: title.id,
                format: s.copy,
                platform: s.platform,
                medium: ["steam"].includes(s.copy) ? "digital" : "physical",
                addedBy: alex.id,
            });
        }
        if (s.plex) await db.insert(schema.plexItems).values({ householdId: home.id, titleId: title.id });
        if (s.name === "Past Lives") {
            await db.insert(schema.availabilityEvents).values({ titleId: title.id, region: "US", providerId: p.Netflix, type: "stream", change: "added", at: daysAgo(2) });
        }
        if (s.name === "Oppenheimer") {
            await db.insert(schema.availabilityEvents).values({ titleId: title.id, region: "US", providerId: p.Max, type: "stream", change: "removed", at: daysAgo(5) });
        }
        if (s.name === "Wingspan") await db.insert(schema.plays).values({ householdId: home.id, titleId: title.id, playedAt: daysAgo(20), loggedBy: alex.id });
    }

    console.log(`Seeded ${seeds.length} titles. Open the app with the cookie ml_session=dev-session.`);
}

main()
    .catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
    })
    .finally(() => pool.end());
