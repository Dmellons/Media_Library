// lib/openlibrary-parse.ts — turns what Open Library sends into title rows.
// Kept free of network and database code so it can be tested on its own.
//
// Open Library keeps a "work" (Dune) apart from its "editions" (the 1990
// paperback). A title here is a work; which edition somebody has is their copy.
import type { TitleAbout, TitleDetails } from "@/db/schema";
import { ABOUT_VERSION, compact } from "./about";

/** One work in a search answer, with only the fields SEARCH_FIELDS asks for. */
export type RawWork = {
    key?: string;
    title?: string;
    subtitle?: string;
    author_name?: string[];
    first_publish_year?: number;
    cover_i?: number;
    subject?: string[];
    number_of_pages_median?: number;
    publisher?: string[];
    series_name?: string[];
    /** The edition that matched best: for an ISBN, the one with that number. */
    editions?: { docs?: { title?: string; cover_i?: number; publisher?: string[]; format?: string[] }[] };
};

export const SEARCH_FIELDS =
    "key,title,subtitle,author_name,first_publish_year,cover_i,subject,number_of_pages_median,series_name,editions,editions.title,editions.cover_i,editions.publisher,editions.format";

export type BookFormat = "hardcover" | "paperback" | "ebook" | "audiobook" | "graphic_novel";

export type Book = {
    kind: "book" | "comic";
    sourceId: string;
    name: string;
    year: number | null;
    posterUrl: string | null;
    genres: string[];
    details: TitleDetails;
    about: TitleAbout;
};
export type Edition = Book & { format: BookFormat | null };

const unique = (values: (string | null | undefined)[]) => [...new Set(values.map((v) => v?.trim()).filter((v): v is string => Boolean(v)))];

const cover = (id: number | undefined) => (id && id > 0 ? `https://covers.openlibrary.org/b/id/${id}-M.jpg` : null);

const COMIC = /\bcomics?\b|comic books?|graphic novels?|\bmanga\b/i;

/**
 * Whether a work is a comic. A famous novel's many editions carry the odd
 * "graphic novel" subject from an adaptation, so a stray mention is not enough.
 */
export function isComic(subjects: string[] = []): boolean {
    const mentions = subjects.filter((s) => COMIC.test(s)).length;
    return mentions > 0 && mentions / subjects.length >= 0.15;
}

/** Subjects are free text ("Fiction, science fiction, general"), so only ones that name a genre are kept, in one wording. */
const GENRES: [RegExp, string][] = [
    [/science[- ]fiction/i, "Science Fiction"],
    [/\bfantasy\b/i, "Fantasy"],
    [/myster(y|ies)|detective/i, "Mystery"],
    [/thrillers?|suspense/i, "Thriller"],
    [/\bhorror\b/i, "Horror"],
    [/romance|love stories/i, "Romance"],
    [/historical fiction|fiction, historical/i, "Historical Fiction"],
    [/superhero/i, "Superhero"],
    [/\bmanga\b/i, "Manga"],
    [/humou?r|comedy/i, "Humor"],
    [/adventure/i, "Adventure"],
    [/young adult/i, "Young Adult"],
    [/juvenile|children'?s (stories|fiction|literature)/i, "Children's"],
    [/\bpoetry\b/i, "Poetry"],
    [/autobiograph|\bmemoirs?\b/i, "Memoir"],
    [/^biograph|, biography$/i, "Biography"],
    [/cook(ing|ery|books?)/i, "Cooking"],
    [/self[- ]help/i, "Self-Help"],
    [/\bphilosophy\b/i, "Philosophy"],
    [/\bhistory$/i, "History"],
];
const GENRES_KEPT = 4;

export function genresFrom(subjects: string[] = []): string[] {
    return GENRES.map(([re, name]) => ({ name, n: subjects.filter((s) => re.test(s)).length }))
        .filter((g) => g.n > 0)
        .sort((a, b) => b.n - a.n)
        .slice(0, GENRES_KEPT)
        .map((g) => g.name);
}

/** What an edition's packaging says ("Mass Market Paperback", "Library binding") as a copy's format. */
export function formatFrom(formats: string[] = [], comic = false): BookFormat | null {
    const text = formats.join(" ").toLowerCase();
    if (/audio|\bcd\b|cassette/.test(text)) return "audiobook";
    if (/e-?book|electronic|kindle|epub/.test(text)) return "ebook";
    if (comic) return "graphic_novel";
    if (/hard ?(cover|back|bound)|library binding|\bcloth\b/.test(text)) return "hardcover";
    if (/paper ?back|soft ?(cover|back)|mass market|trade paper/.test(text)) return "paperback";
    return null;
}

export const workId = (key: string | undefined) => key?.match(/^\/works\/(OL\d+W)$/)?.[1] ?? null;

export function bookFrom(raw: RawWork): Edition | null {
    const sourceId = workId(raw.key);
    const name = raw.title?.trim();
    if (!sourceId || !name) return null;
    const comic = isComic(raw.subject);
    const edition = raw.editions?.docs?.[0];
    const authors = unique(raw.author_name ?? []);
    return {
        kind: comic ? "comic" : "book",
        sourceId,
        name,
        year: raw.first_publish_year ?? null,
        posterUrl: cover(raw.cover_i) ?? cover(edition?.cover_i),
        genres: genresFrom(raw.subject),
        details: compact<TitleDetails>({ authors: authors.slice(0, 3), pages: raw.number_of_pages_median || undefined }),
        about: compact<TitleAbout>({
            version: ABOUT_VERSION,
            authors,
            series: unique(raw.series_name ?? []),
            links: [{ label: "Open Library", url: `https://openlibrary.org/works/${sourceId}` }],
        }),
        format: formatFrom(edition?.format, comic),
    };
}

/** A work's own page: the only place its description is. */
export type RawWorkPage = { type?: { key?: string }; location?: string; subtitle?: string; description?: string | { value?: string } };

/** The description without the source notes and links readers add under a rule. */
export function descriptionFrom(page: RawWorkPage): string | null {
    const text = typeof page.description === "string" ? page.description : page.description?.value;
    return (
        text
            ?.replace(/\r/g, "")
            .split(/\n\s*-{4,}/)[0]
            .replace(/\(\[source\]\[\d+\]\)|^\s*\[\d+\]:.*$/gim, "")
            .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
            .replace(/\*\*|__/g, "")
            .replace(/\n{3,}/g, "\n\n")
            .trim() || null
    );
}
