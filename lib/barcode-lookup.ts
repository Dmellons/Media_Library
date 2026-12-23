// lib/barcode-lookup.ts — what a scanned barcode is.
//
// A code is looked up once. The product name the lookup service returns is
// kept in `barcodes`; once someone confirms which title it is, the pairing is
// kept in `barcode_titles` and every later scan of that code is instant and
// needs no outside call.
import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { CurrentUser } from "./auth";
import { bggConfigured, searchBoardGames } from "./bgg";
import { boardGameQueries, readConsole, readProduct, type Format, type KindHint } from "./barcode";
import { searchGames } from "./igdb";
import { copyLabel, platformFor, type Kind } from "./labels";
import { searchTmdb } from "./tmdb";

/** UPCitemdb's free tier: no key, 100 lookups a day. UPCITEMDB_BASE_URL exists for tests. */
const UPC_BASE = process.env.UPCITEMDB_BASE_URL || "https://api.upcitemdb.com";

export type Candidate = {
    /** Set when the title is already in the app. */
    titleId: string | null;
    kind: Kind;
    source: "tmdb" | "igdb" | "bgg";
    sourceId: string;
    name: string;
    year: number | null;
    posterUrl: string | null;
    /** What the household's copies of it are called, where that was looked up (withOwned). */
    owned?: string[];
};

/** What a scanned barcode, or a photo of a cover (lib/cover-lookup.ts), turned out to be. */
export type ScanResult = {
    from: "barcode" | "cover";
    /** Null for a cover. */
    code: string | null;
    /** What the lookup service called the product, or null if it did not know the code. For a cover, the title on it. */
    rawTitle: string | null;
    /** The lookup service could not be reached; nothing about the code is known. */
    lookupFailed: boolean;
    kind: KindHint;
    format: Format | null;
    /** The console, for a game disc or cartridge whose product name says. */
    platform: string | null;
    /** The edition a cover names, such as "Steelbook". */
    edition: string;
    query: string;
    /** Titles someone has confirmed for this code. Usually one; a box set has several. */
    confirmed: Candidate[];
    /** Search results for the product name, when nothing is confirmed yet. */
    candidates: Candidate[];
    /** The first candidate is plainly the one, so it can be chosen in advance. */
    clear: boolean;
    /** The search could not be made, so `candidates` says nothing. */
    searchFailed: boolean;
    /** What the copies with this code that the household already has are called. */
    alreadyOwned: string[];
};

async function upcLookup(code: string): Promise<{ title: string; category: string } | null | "failed"> {
    try {
        const res = await fetch(`${UPC_BASE}/prod/trial/lookup?upc=${code}`, {
            headers: { Accept: "application/json", "User-Agent": "MediaLibrary/1.0" },
            cache: "no-store",
            signal: AbortSignal.timeout(8000),
        });
        // 404 and 400 both mean "no such product" here.
        if (res.status === 404 || res.status === 400) return null;
        if (!res.ok) throw new Error(`UPCitemdb ${res.status}`);
        const data = (await res.json()) as { items?: { title?: string; category?: string }[] };
        const item = data.items?.[0];
        return item?.title ? { title: item.title, category: item.category ?? "" } : null;
    } catch (error) {
        console.error("Barcode lookup failed:", error);
        return "failed";
    }
}

/** Board games for a product name, trying the name with less and less of the shop's wording. */
async function boardGames(query: string) {
    for (const q of boardGameQueries(query)) {
        const games = await searchBoardGames(q);
        if (games.length) return games;
    }
    return [];
}

export type Candidates = { candidates: Candidate[]; failed: boolean };

/** Movies, shows, video games or board games matching a name, with the ones already in the app marked. */
export async function candidatesFor(query: string, kind: KindHint): Promise<Candidates> {
    if (!query.trim()) return { candidates: [], failed: false };
    if (kind === "board_game" && !bggConfigured()) return { candidates: [], failed: true };
    let found: Omit<Candidate, "titleId">[] = [];
    try {
        if (kind === "board_game") {
            found = (await boardGames(query)).map((g) => ({ kind: "board_game" as const, source: "bgg" as const, sourceId: g.sourceId, name: g.name, year: g.year, posterUrl: g.posterUrl }));
        } else if (kind === "video_game") {
            found = (await searchGames(query)).map((g) => ({ kind: "video_game" as const, source: "igdb" as const, sourceId: g.sourceId, name: g.name, year: g.year, posterUrl: g.posterUrl }));
        } else {
            found = (await searchTmdb(query)).map((r) => ({ kind: r.kind, source: "tmdb" as const, sourceId: r.sourceId, name: r.name, year: r.year, posterUrl: r.posterUrl }));
        }
    } catch (error) {
        console.error("Candidate search failed:", error);
        return { candidates: [], failed: true };
    }
    found = found.slice(0, 6);
    if (found.length === 0) return { candidates: [], failed: false };
    const known = await db
        .select({ id: schema.titles.id, kind: schema.titles.kind, source: schema.titles.source, sourceId: schema.titles.sourceId })
        .from(schema.titles)
        .where(sql`(${schema.titles.source}::text, ${schema.titles.kind}::text, ${schema.titles.sourceId}) in (${sql.join(
            found.map((f) => sql`(${f.source}, ${f.kind}, ${f.sourceId})`),
            sql`, `,
        )})`);
    const idOf = new Map(known.map((k) => [`${k.source}:${k.kind}:${k.sourceId}`, k.id]));
    return { candidates: found.map((f) => ({ ...f, titleId: idOf.get(`${f.source}:${f.kind}:${f.sourceId}`) ?? null })), failed: false };
}

/** The same candidates, each with the copies of it the household already has. */
export async function withOwned(householdId: string, candidates: Candidate[]): Promise<Candidate[]> {
    const ids = candidates.flatMap((c) => c.titleId ?? []);
    if (ids.length === 0) return candidates;
    const copies = await db
        .select({ titleId: schema.copies.titleId, format: schema.copies.format, platform: schema.copies.platform })
        .from(schema.copies)
        .where(and(eq(schema.copies.householdId, householdId), inArray(schema.copies.titleId, ids)));
    return candidates.map((c) => ({ ...c, owned: copies.filter((copy) => copy.titleId === c.titleId).map(copyLabel) }));
}

export async function lookupBarcode(user: Pick<CurrentUser, "householdId">, code: string): Promise<ScanResult> {
    const [confirmed, owned, [stored]] = await Promise.all([
        db
            .select({
                titleId: schema.titles.id,
                kind: schema.titles.kind,
                source: schema.titles.source,
                sourceId: schema.titles.sourceId,
                name: schema.titles.name,
                year: schema.titles.year,
                posterUrl: schema.titles.posterUrl,
            })
            .from(schema.barcodeTitles)
            .innerJoin(schema.titles, eq(schema.titles.id, schema.barcodeTitles.titleId))
            .where(eq(schema.barcodeTitles.code, code)),
        db
            .select({ format: schema.copies.format, platform: schema.copies.platform })
            .from(schema.copies)
            .where(and(eq(schema.copies.householdId, user.householdId), eq(schema.copies.barcode, code))),
        db.select().from(schema.barcodes).where(eq(schema.barcodes.code, code)).limit(1),
    ]);

    let rawTitle = stored?.rawTitle ?? null;
    let category = "";
    let lookupFailed = false;
    if (!stored) {
        const found = await upcLookup(code);
        if (found === "failed") {
            lookupFailed = true;
        } else {
            rawTitle = found?.title ?? null;
            category = found?.category ?? "";
            // Remember the answer, even "unknown", so the free quota is not spent twice on one code.
            await db
                .insert(schema.barcodes)
                .values({ code, rawTitle, format: rawTitle ? readProduct(rawTitle, category).format : null })
                .onConflictDoNothing();
        }
    }

    const read = rawTitle ? readProduct(rawTitle, category) : { query: "", kind: "screen" as KindHint, format: null };
    const format = (stored?.format as Format | null | undefined) ?? read.format;
    const kind: KindHint =
        confirmed[0]?.kind === "video_game" ? "video_game" : confirmed[0]?.kind === "board_game" ? "board_game" : format === "board_game" ? "board_game" : format === "game_disc" || format === "game_cartridge" ? "video_game" : read.kind;
    const search = confirmed.length ? { candidates: [], failed: false } : await candidatesFor(read.query, kind);

    return {
        from: "barcode",
        code,
        rawTitle,
        lookupFailed,
        kind,
        format,
        platform: format && rawTitle ? platformFor(format, readConsole(`${rawTitle} ${category}`)) : null,
        edition: "",
        query: read.query,
        confirmed,
        candidates: search.candidates,
        clear: search.candidates.length === 1,
        searchFailed: search.failed,
        alreadyOwned: owned.map(copyLabel),
    };
}
