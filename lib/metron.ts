// lib/metron.ts — Metron (single comics): search, barcode lookup and details.
//
// Metron allows 20 requests a minute and 5,000 a day, with an API token from a
// free account's page. Answers are remembered for an hour, and a saved comic is
// read again only once a month (lib/catalog.ts).
import "server-only";
import { issueFrom, issueInFull, rankIssues, readIssueQuery, type Issue, type IssueFull, type RawIssue, type RawIssueFull } from "./metron-parse";
import { politely } from "./polite";

// METRON_BASE_URL exists so tests can point the client at a local stand-in.
const BASE = process.env.METRON_BASE_URL || "https://metron.cloud/api";

export const metronConfigured = () => Boolean(process.env.METRON_API_TOKEN);

const { inLine, remember } = politely(500);

function read<T>(path: string): Promise<T | null> {
    return inLine(async () => {
        const token = process.env.METRON_API_TOKEN;
        if (!token) throw new Error("METRON_API_TOKEN is not set");
        const res = await fetch(`${BASE}/${path}`, {
            headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "User-Agent": "MediaLibrary/1.0" },
            cache: "no-store",
            signal: AbortSignal.timeout(12_000),
        });
        if (res.ok) return (await res.json()) as T;
        await res.body?.cancel();
        if (res.status === 404) return null;
        if (res.status === 401 || res.status === 403) throw new Error(`Metron refused METRON_API_TOKEN (${res.status})`);
        throw new Error(`Metron ${res.status} for ${path.split("?")[0]}`);
    });
}

const list = (params: Record<string, string>): Promise<Issue[]> => {
    const query = new URLSearchParams(params).toString();
    return remember(query, async () => ((await read<{ results?: RawIssue[] }>(`issue/?${query}`))?.results ?? []).flatMap((raw) => issueFrom(raw) ?? []));
};

/**
 * Single comics for "Saga #12". A series alone finds each matching series'
 * first issue: Metron lists by series name, 100 at a time, so all of Batman
 * would bury the one that was meant.
 */
export async function searchIssues(text: string): Promise<Issue[]> {
    const query = readIssueQuery(text);
    if (!query.series) return [];
    const found = rankIssues(query, await list({ series_q: query.series, number: query.number ?? "1" }));
    if (found.length || !query.number || query.certain) return found;
    // The number was part of the name: "Spider-Man 2099".
    const whole = { ...query, series: text.trim(), number: null };
    return rankIssues(whole, await list({ series_q: whole.series, number: "1" }));
}

/**
 * The comics a barcode may be. The first 12 digits name the series and the
 * five small ones the issue: 012 is the number, then the cover and the printing.
 */
export async function issuesByBarcode(series: string, extra: string | null): Promise<Issue[]> {
    if (!extra) return (await list({ upc_starts_with: series })).slice(-50).reverse();
    const exact = await list({ upc: series + extra });
    // A variant cover or a later printing Metron does not list is still the same issue.
    return exact.length ? exact : list({ upc_starts_with: series, number: String(Number(extra.slice(0, 3))) });
}

export const issueDetails = (sourceId: string): Promise<IssueFull | null> =>
    remember(`issue:${sourceId}`, async () => {
        if (!/^\d{1,12}$/.test(sourceId)) return null;
        const raw = await read<RawIssueFull>(`issue/${sourceId}/`);
        return raw && issueInFull(raw);
    });
