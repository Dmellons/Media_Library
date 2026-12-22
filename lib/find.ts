// lib/find.ts — how "search as you type" matches a name. Safe to import anywhere.
//
// lib/queries.ts applies the same folding to the names in the database, so
// "shogun" finds "Shōgun" and "spider man" finds "Spider-Man".

export const FIND_MIN = 2;
export const FIND_LENGTH = 100;

/** The words to look for: lower case, without accents, apostrophes or other punctuation. */
export function findWords(query: string): string[] {
    return query
        .slice(0, FIND_LENGTH)
        .normalize("NFD")
        .replace(/[\u0300-\u036f'’]/g, "")
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean)
        .slice(0, 8);
}

export type FoundTitle = {
    id: string;
    name: string;
    posterUrl: string | null;
    /** "Movie · 2024 · 2h 46m". */
    meta: string;
    /** The viewer's status and where the title is: "Queued · Max". */
    note: string;
};
