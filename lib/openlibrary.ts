// lib/openlibrary.ts — Open Library (books, and comics sold as books): search,
// ISBN lookup and details. It is free and needs no key.
//
// It allows one request a second to an app that does not send a contact
// address, which this one does not: an email is private. So requests wait in line.
import "server-only";
import { bookFrom, descriptionFrom, SEARCH_FIELDS, workId, type Book, type Edition, type RawWork, type RawWorkPage } from "./openlibrary-parse";
import { politely } from "./polite";

// OPENLIBRARY_BASE_URL exists so tests can point the client at a local stand-in.
const BASE = process.env.OPENLIBRARY_BASE_URL || "https://openlibrary.org";

const { inLine, remember } = politely(1000);

/** The answer to one read, or null for a page that does not exist. */
function read<T>(path: string): Promise<T | null> {
    return inLine(async () => {
        const res = await fetch(`${BASE}${path}`, {
            headers: { Accept: "application/json", "User-Agent": "MediaLibrary/1.0" },
            cache: "no-store",
            signal: AbortSignal.timeout(12_000),
        });
        if (res.ok) return (await res.json()) as T;
        await res.body?.cancel();
        if (res.status === 404) return null;
        throw new Error(`Open Library ${res.status} for ${path.split("?")[0]}`);
    });
}

async function search(params: Record<string, string>): Promise<Edition[]> {
    const found = await read<{ docs?: RawWork[] }>(`/search.json?${new URLSearchParams({ ...params, fields: SEARCH_FIELDS })}`);
    const books = (found?.docs ?? []).flatMap((doc) => bookFrom(doc) ?? []);
    // Adding a result reads the same work again a moment later.
    for (const book of books) void remember(`work:${book.sourceId}`, async () => book);
    return books;
}

/** Books and collected comics matching a title, an author or both. */
export function searchBooks(query: string): Promise<Edition[]> {
    const q = query.trim().replace(/\s+/g, " ");
    return remember(`search:${q.toLowerCase()}`, () => search({ q, limit: "20", lang: "en" }));
}

/** The book with this ISBN-13, with the format of that very edition when Open Library knows it. */
export const bookByIsbn = (isbn: string): Promise<Edition | null> => remember(`isbn:${isbn}`, async () => (await search({ q: `isbn:${isbn}`, limit: "1" }))[0] ?? null);

/** One work in full. Null when Open Library no longer has it. */
export async function bookDetails(sourceId: string): Promise<(Book & { overview: string | null }) | null> {
    if (!/^OL\d+W$/.test(sourceId)) return null;
    let id = sourceId;
    let page = await read<RawWorkPage>(`/works/${id}.json`);
    // Two entries for one book get merged; the old address then points at the one that was kept.
    const moved = page?.type?.key === "/type/redirect" ? workId(page.location) : null;
    if (moved) {
        id = moved;
        page = await read<RawWorkPage>(`/works/${id}.json`);
    }
    if (!page) return null;
    const found = await remember(`work:${id}`, async () => (await search({ q: `key:/works/${id}`, limit: "1" }))[0] ?? null);
    if (!found) return null;
    const { kind, name, year, posterUrl, genres, details, about } = found;
    return { kind, sourceId, name, year, posterUrl, genres, details, about, overview: descriptionFrom(page) };
}
