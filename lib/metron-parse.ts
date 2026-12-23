// lib/metron-parse.ts — turns what Metron sends into title rows, and what a
// person types into a question for it. Kept free of network and database code
// so it can be tested on its own.
import type { TitleAbout, TitleDetails } from "@/db/schema";
import { ABOUT_VERSION, compact } from "./about";

type Named = { name?: string | null };
type RawSeries = { name?: string; year_began?: number; series_type?: Named; genres?: Named[] };
/** An issue as the list has it. */
export type RawIssue = { id?: number; number?: string; cover_date?: string | null; store_date?: string | null; image?: string | null; series?: RawSeries };
/** An issue's own page. */
export type RawIssueFull = RawIssue & {
    publisher?: Named;
    imprint?: Named | null;
    /** The collection's title, for a trade paperback and the like. */
    title?: string;
    /** The stories' names. */
    name?: string[];
    rating?: Named;
    page?: number | null;
    desc?: string;
    arcs?: Named[];
    credits?: { creator?: string; role?: Named[] }[];
    characters?: Named[];
    resource_url?: string;
};

export type Issue = { sourceId: string; name: string; year: number | null; posterUrl: string | null; seriesName: string; seriesYear: number | null };
export type IssueFull = {
    name: string;
    year: number | null;
    releaseDate: string | null;
    overview: string | null;
    posterUrl: string | null;
    genres: string[];
    details: TitleDetails;
    about: TitleAbout;
};

const unique = (values: (string | null | undefined)[]) => [...new Set(values.map((v) => v?.trim()).filter((v): v is string => Boolean(v)))];
const names = (rows: (Named | null | undefined)[] | undefined) => unique((rows ?? []).map((r) => r?.name));
const isoDate = (value: string | null | undefined) => (value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null);
const image = (url: string | null | undefined) => (url?.startsWith("https://") ? url : null);

export function issueFrom(raw: RawIssue): Issue | null {
    const series = raw.series?.name?.trim();
    if (!raw.id || !series) return null;
    const date = isoDate(raw.cover_date) ?? isoDate(raw.store_date);
    return {
        sourceId: String(raw.id),
        name: raw.number ? `${series} #${raw.number}` : series,
        year: date ? Number(date.slice(0, 4)) : null,
        posterUrl: image(raw.image),
        seriesName: series,
        seriesYear: raw.series?.year_began ?? null,
    };
}

/** The credits worth a line of their own, in the order a cover gives them. */
const JOBS: [job: string, role: RegExp][] = [
    ["Writer", /^(writer|script|plot|story)$/i],
    ["Artist", /^(artist|penciller|illustrator|breakdowns)$/i],
    ["Inker", /^(inker|finishes)$/i],
    ["Colorist", /^colou?rist$/i],
    ["Letterer", /^letterer$/i],
    ["Cover", /^cover$/i],
];
const COLLECTION = /paperback|hardcover|omnibus|graphic novel/i;

export function issueInFull(raw: RawIssueFull): IssueFull | null {
    const issue = issueFrom(raw);
    if (!issue) return null;
    const { seriesName, seriesYear } = issue;
    const title = raw.title?.trim();
    const collected = COLLECTION.test(raw.series?.series_type?.name ?? "");
    const rating = raw.rating?.name?.trim();
    const crew = JOBS.map(([job, role]) => ({ job, names: unique((raw.credits ?? []).filter((c) => c.role?.some((r) => role.test(r.name ?? ""))).map((c) => c.creator)).slice(0, 4) })).filter((c) => c.names.length);
    return {
        name: collected ? [seriesName, title || (raw.number && `Vol. ${raw.number}`)].filter(Boolean).join(": ") : issue.name,
        year: issue.year,
        releaseDate: isoDate(raw.store_date) ?? isoDate(raw.cover_date),
        overview: raw.desc?.trim() || null,
        posterUrl: issue.posterUrl,
        genres: names(raw.series?.genres),
        details: compact<TitleDetails>({ authors: crew.find((c) => c.job === "Writer")?.names.slice(0, 3), pages: raw.page || undefined }),
        about: compact<TitleAbout>({
            version: ABOUT_VERSION,
            crew,
            publishers: names([raw.publisher, raw.imprint]),
            series: [seriesYear ? `${seriesName} (${seriesYear})` : seriesName],
            stories: unique(raw.name ?? []),
            arcs: names(raw.arcs),
            characters: names(raw.characters),
            ageRatings: rating && !/unknown/i.test(rating) ? { Metron: rating } : undefined,
            links: raw.resource_url?.startsWith("https://") ? [{ label: "Metron", url: raw.resource_url }] : undefined,
        }),
    };
}

export type IssueQuery = {
    series: string;
    number: string | null;
    /** The year the series began, or the issue came out: "Batman (2016) #50". */
    year: number | null;
    /** Written with a "#", so it can only be a single comic. */
    certain: boolean;
};

/** "Saga #12", "Batman (2016) 50" or "Saga", as a series and an issue number. */
export function readIssueQuery(text: string): IssueQuery {
    const year = text.match(/\((\d{4})\)/)?.[1];
    const rest = text.replace(/\(\d{4}\)/, " ").replace(/\s+/g, " ").trim();
    const marked = rest.match(/^(.+?)\s*(?:#|\bissue\s+#?|\bno\.\s*)(\d+(?:\.\w+)?)\b/i);
    const plain = marked ? null : rest.match(/^(.*\D)\s(\d{1,3})$/);
    const [, series, number] = marked ?? plain ?? [null, rest, null];
    return { series: series!.replace(/[\s,:–-]+$/, ""), number: number ? number.replace(/^0+(?=\d)/, "") : null, year: year ? Number(year) : null, certain: Boolean(marked) };
}

const plainName = (name: string) =>
    name
        .normalize("NFD")
        .replace(/[\u0300-\u036f'’]/g, "")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim()
        .replace(/^the /, "");

/** The series with exactly this name first, then names that start with it; of those, the year asked for, then the newest. */
export function rankIssues(query: IssueQuery, issues: Issue[]): Issue[] {
    const wanted = plainName(query.series);
    const nearness = (i: Issue) => {
        const name = plainName(i.seriesName);
        return name === wanted ? 0 : name.startsWith(`${wanted} `) ? 1 : 2;
    };
    const wrongYear = (i: Issue) => Number(query.year !== null && i.seriesYear !== query.year && i.year !== query.year);
    return [...issues].sort((a, b) => nearness(a) - nearness(b) || wrongYear(a) - wrongYear(b) || (b.seriesYear ?? 0) - (a.seriesYear ?? 0));
}
