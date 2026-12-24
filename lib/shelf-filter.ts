// lib/shelf-filter.ts — narrowing the Shelf by name, format, genre and status.
// The choices live in the address, so a filtered shelf survives a reload.
// Safe to import anywhere.
import { FIND_LENGTH, findWords, plainWords } from "./find";
import { SCOPES, STATUS_LABELS, type Scope, type Status } from "./labels";

export const FILTERS = ["format", "genre", "status"] as const;
export type FilterName = (typeof FILTERS)[number];
/** What is chosen. Within one list any match will do; a title has to match every list that has a choice. */
export type ShelfFilter = { q: string } & Record<FilterName, string[]>;
export type FilterOption = { value: string; label: string; count: number };

export type Filterable = { name: string; authors?: string[]; formats: string[]; genres: string[]; status: Status | null };

type Params = Record<string, string | string[] | undefined>;

export function readFilter(params: Params): ShelfFilter {
    const all = (name: string) => [...new Set([params[name] ?? []].flat())].slice(0, 30);
    return { q: (all("q")[0] ?? "").trim().slice(0, FIND_LENGTH), format: all("format"), genre: all("genre"), status: all("status") };
}

export const filterCount = (f: ShelfFilter) => FILTERS.reduce((n, name) => n + f[name].length, 0);
export const isFiltering = (f: ShelfFilter) => Boolean(f.q) || filterCount(f) > 0;

/** Puts the choices into an address, in place of any already there. */
export function writeFilter(params: URLSearchParams, f: ShelfFilter): URLSearchParams {
    params.delete("q");
    if (f.q) params.set("q", f.q);
    for (const name of FILTERS) {
        params.delete(name);
        for (const value of f[name]) params.append(name, value);
    }
    return params;
}

const valuesOf = (row: Filterable): Record<FilterName, string[]> => ({ format: row.formats, genre: row.genres, status: [row.status ?? "none"] });

/** Whether a row stays, leaving out one list when asked to. */
export function matches(row: Filterable, f: ShelfFilter, except?: FilterName): boolean {
    const text = plainWords([row.name, ...(row.authors ?? [])].join(" ")).join(" ");
    const values = valuesOf(row);
    return findWords(f.q).every((word) => text.includes(word)) && FILTERS.every((name) => name === except || f[name].length === 0 || f[name].some((v) => values[name].includes(v)));
}

/**
 * What each list offers, with how many titles each choice would show beside
 * the other lists' choices. The order goes by the whole shelf and nothing
 * leaves the list, so buttons stay put while somebody is choosing.
 */
export function filterOptions(rows: Filterable[], f: ShelfFilter): Record<FilterName, FilterOption[]> {
    const optionsFor = (name: FilterName): FilterOption[] => {
        const found = new Map(f[name].map((v) => [v, { all: 0, count: 0 }]));
        for (const row of rows) {
            const counts = matches(row, f, name);
            for (const v of new Set(valuesOf(row)[name])) {
                const n = found.get(v) ?? { all: 0, count: 0 };
                found.set(v, { all: n.all + 1, count: n.count + Number(counts) });
            }
        }
        const scope = (v: string) => (name === "status" ? SCOPES.indexOf(v as Scope) : 0);
        return [...found]
            .sort(([a, x], [b, y]) => scope(a) - scope(b) || y.all - x.all || a.localeCompare(b))
            .map(([value, { count }]) => ({ value, count, label: name === "status" ? statusLabel(value) : value }));
    };
    return { format: optionsFor("format"), genre: optionsFor("genre"), status: optionsFor("status") };
}

const statusLabel = (value: string) => (value === "none" ? "No status" : (STATUS_LABELS[value as Scope] ?? value));
