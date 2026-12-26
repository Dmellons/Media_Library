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
import { boardGameQueries, boxSeries, isIsbn, kindOfFormat, readConsole, readProduct, splitBarcode, type Format, type KindHint } from "./barcode";
import { plainWords } from "./find";
import { searchGames } from "./igdb";
import { isLegoProduct, type LegoFound } from "./lego";
import { findLegoProduct } from "./lego-sets";
import { copyLabel, platformFor, type Kind, type Source } from "./labels";
import { issuesByBarcode, metronConfigured, searchIssues } from "./metron";
import type { Issue } from "./metron-parse";
import { bookByIsbn, searchBooks } from "./openlibrary";
import type { Book } from "./openlibrary-parse";
import { filmsOfCollection, searchTmdb } from "./tmdb";

/** UPCitemdb's free tier: no key, 100 lookups a day. UPCITEMDB_BASE_URL exists for tests. */
const UPC_BASE = process.env.UPCITEMDB_BASE_URL || "https://api.upcitemdb.com";

export type Candidate = {
    /** Set when the title is already in the app. */
    titleId: string | null;
    kind: Kind;
    source: Source;
    sourceId: string;
    name: string;
    year: number | null;
    posterUrl: string | null;
    /** What tells apart two of the same name: a book's author, or the year a comic's series began. */
    by?: string;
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
    /**
     * What stood in the way of a comic: its five small digits were not read, or
     * Metron is not set up.
     */
    comic: "needs_digits" | "needs_metron" | null;
    /** Set when it is a Lego set, which is one of the household's things and not a title. */
    lego: LegoFound | null;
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
type Found = Omit<Candidate, "titleId">;

const MOST = 6;
const MOST_IN_BOX = 30;

const fromBook = (b: Book): Found => ({ kind: b.kind, source: "openlibrary", sourceId: b.sourceId, name: b.name, year: b.year, posterUrl: b.posterUrl, by: b.details.authors?.[0] });
const fromIssue = (i: Issue): Found => ({ kind: "comic", source: "metron", sourceId: i.sourceId, name: i.name, year: i.year, posterUrl: i.posterUrl, by: i.seriesYear ? `series from ${i.seriesYear}` : undefined });

/** Single comics from Metron, then collections from Open Library. One being unreachable does not hide the other's. */
async function comics(query: string): Promise<Found[]> {
    const [issues, books] = await Promise.allSettled([metronConfigured() ? searchIssues(query) : [], searchBooks(query)]);
    for (const r of [issues, books]) if (r.status === "rejected") console.error("Comic search failed:", r.reason);
    const singles = issues.status === "fulfilled" ? issues.value.map(fromIssue) : [];
    const collected = books.status === "fulfilled" ? books.value.filter((b) => b.kind === "comic").map(fromBook) : [];
    const found = [...singles.slice(0, Math.max(MOST - 2, MOST - collected.length)), ...collected];
    if (!found.length && (issues.status === "rejected" || books.status === "rejected")) throw new Error("No comic source could be reached");
    return found;
}

/** Marks the results that are already in the app. */
async function withTitles(results: Found[], most = MOST): Promise<Candidate[]> {
    const found = results.slice(0, most);
    if (found.length === 0) return [];
    const known = await db
        .select({ id: schema.titles.id, kind: schema.titles.kind, source: schema.titles.source, sourceId: schema.titles.sourceId })
        .from(schema.titles)
        .where(sql`(${schema.titles.source}::text, ${schema.titles.kind}::text, ${schema.titles.sourceId}) in (${sql.join(
            found.map((f) => sql`(${f.source}, ${f.kind}, ${f.sourceId})`),
            sql`, `,
        )})`);
    const idOf = new Map(known.map((k) => [`${k.source}:${k.kind}:${k.sourceId}`, k.id]));
    return found.map((f) => ({ ...f, titleId: idOf.get(`${f.source}:${f.kind}:${f.sourceId}`) ?? null }));
}

/**
 * Titles of one kind matching a name, with the ones already in the app marked.
 * A book is best asked for as "title author", a comic as "series #number".
 */
export async function candidatesFor(query: string, kind: KindHint): Promise<Candidates> {
    if (!query.trim()) return { candidates: [], failed: false };
    if (kind === "board_game" && !bggConfigured()) return { candidates: [], failed: true };
    let found: Found[] = [];
    try {
        if (kind === "board_game") {
            found = (await boardGames(query)).map((g) => ({ kind: "board_game" as const, source: "bgg" as const, sourceId: g.sourceId, name: g.name, year: g.year, posterUrl: g.posterUrl }));
        } else if (kind === "video_game") {
            found = (await searchGames(query)).map((g) => ({ kind: "video_game" as const, source: "igdb" as const, sourceId: g.sourceId, name: g.name, year: g.year, posterUrl: g.posterUrl }));
        } else if (kind === "book") {
            found = (await searchBooks(query)).map(fromBook);
        } else if (kind === "comic") {
            found = await comics(query);
        } else {
            found = (await searchTmdb(query)).map((r) => ({ kind: r.kind, source: "tmdb" as const, sourceId: r.sourceId, name: r.name, year: r.year, posterUrl: r.posterUrl }));
        }
    } catch (error) {
        console.error("Candidate search failed:", error);
        return { candidates: [], failed: true };
    }
    return { candidates: await withTitles(found), failed: false };
}

/** True when the first result, and no other, is called exactly what was looked for. */
const onlyNamed = (candidates: Candidate[], query: string) => {
    const wanted = plainWords(query).join(" ");
    const named = candidates.filter((c) => plainWords(c.name).join(" ") === wanted);
    return named.length === 1 && named[0] === candidates[0];
};

type CodeMatch = { found: Found[]; name: string; kind: KindHint; format: Format | null };

/**
 * What a code itself says, for the two kinds with a catalogue that lists them:
 * a book's ISBN at Open Library, a comic's barcode at Metron. Null when it is
 * neither, or the catalogue does not have it.
 */
async function byCode(code: string): Promise<CodeMatch | null | "failed"> {
    const { main, extra } = splitBarcode(code);
    try {
        if (isIsbn(code)) {
            const book = await bookByIsbn(code);
            return book && { found: [fromBook(book)], name: book.name, kind: book.kind, format: book.format };
        }
        if (!extra || !metronConfigured()) return null;
        return comicMatch(await issuesByBarcode(main.replace(/^0/, ""), extra));
    } catch (error) {
        console.error("Lookup by code failed:", error);
        return "failed";
    }
}

const comicMatch = (issues: Issue[]): CodeMatch | null => (issues.length ? { found: issues.map(fromIssue), name: issues[0].name, kind: "comic", format: "comic_issue" } : null);

/** The series a comic's barcode names when its five small digits were not read. */
async function seriesByCode(code: string): Promise<CodeMatch | null> {
    if (!metronConfigured() || !/^0\d{12}$/.test(code)) return null;
    try {
        const match = comicMatch(await issuesByBarcode(code.slice(1), null));
        return match && { ...match, name: match.name.replace(/ #\S+$/, "") };
    } catch (error) {
        console.error("Comic series lookup failed:", error);
        return null;
    }
}

/** The films in a box, by the name on it. Null when no series of films has that name. */
export async function filmsInBox(query: string): Promise<{ name: string; films: Candidate[] } | null> {
    const box = await filmsOfCollection(boxSeries(query));
    if (!box || box.films.length < 2) return null;
    return { name: box.name, films: await withTitles(box.films.map(({ kind, sourceId, name, year, posterUrl }) => ({ kind, source: "tmdb" as const, sourceId, name, year, posterUrl })), MOST_IN_BOX) };
}

/** The same candidates, each with the copies of it the household already has. */
export async function withOwned(householdId: string, candidates: Candidate[]): Promise<Candidate[]> {
    const ids = candidates.flatMap((c) => c.titleId ?? []);
    if (ids.length === 0) return candidates;
    const copies = await db
        .select({ titleId: schema.copies.titleId, format: schema.copies.format, platform: schema.copies.platform })
        .from(schema.copies)
        .where(and(eq(schema.copies.householdId, householdId), inArray(schema.copies.titleId, ids)));
    return candidates.map((c) => ({ ...c, owned: [...new Set(copies.filter((copy) => copy.titleId === c.titleId).map(copyLabel))] }));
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

    // The catalogues answer for free, so they come before the 100 product lookups a day.
    const direct = confirmed.length ? null : await byCode(code);
    let match = direct === "failed" ? null : direct;

    let rawTitle = match?.name ?? stored?.rawTitle ?? null;
    let category = "";
    let lookupFailed = false;
    if (!match && !stored && !confirmed.length) {
        const found = await upcLookup(splitBarcode(code).main);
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

    const byNature: KindHint | null = isIsbn(code) ? "book" : splitBarcode(code).extra ? "comic" : null;
    const read = match ? { query: match.name, kind: match.kind, format: match.format } : rawTitle ? readProduct(rawTitle, category) : { query: "", kind: "screen" as KindHint, format: null };
    let format = (stored?.format as Format | null | undefined) ?? read.format;
    if (byNature && format && !["book", "comic"].includes(kindOfFormat(format))) format = null;
    // Something with a barcode on it is not an e-book, whatever its edition is filed as.
    if (format === "ebook") format = null;
    if (byNature === "comic") format ??= "comic_issue";
    let kind: KindHint = format ? kindOfFormat(format) : byNature && read.kind !== "comic" ? byNature : read.kind;
    if (confirmed[0]) kind = confirmed[0].kind === "movie" || confirmed[0].kind === "tv" ? "screen" : confirmed[0].kind;

    // Nothing knows the code, or it is some comic: it may be a series Metron has.
    const bare = !byNature && !confirmed.length && (!rawTitle || kind === "comic");
    if (bare) {
        match = await seriesByCode(code);
        if (match) {
            rawTitle ??= match.name;
            kind = "comic";
            format = "comic_issue";
        }
    }
    const lego = !confirmed.length && !match && rawTitle && isLegoProduct(rawTitle, category, { kind, format }) ? await findLegoProduct(user, rawTitle) : null;
    const search = confirmed.length || lego ? { candidates: [], failed: false } : match ? { candidates: await withTitles(match.found), failed: false } : await candidatesFor(read.query, kind);

    return {
        from: "barcode",
        code,
        rawTitle,
        lookupFailed: lookupFailed && !match,
        kind,
        format,
        platform: format && rawTitle ? platformFor(format, readConsole(`${rawTitle} ${category}`)) : null,
        edition: "",
        query: read.query || (match?.name ?? ""),
        confirmed,
        candidates: search.candidates,
        clear: search.candidates.length === 1 || onlyNamed(search.candidates, read.query),
        searchFailed: search.failed || direct === "failed",
        comic: kind !== "comic" || confirmed.length || isIsbn(code) ? null : !metronConfigured() ? "needs_metron" : bare ? "needs_digits" : null,
        lego,
        alreadyOwned: owned.map(copyLabel),
    };
}
