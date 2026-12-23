// scripts/check-reading.ts — says whether Open Library and Metron answer, and
// whether their answers still read the way lib/openlibrary-parse.ts and
// lib/metron-parse.ts expect. It makes two requests to each and changes nothing.
//
//   npm run reading:check                                       (The Hobbit, and Saga #1)
//   npm run reading:check -- 9780547928227 70985301593600111    (an ISBN, a comic's 17 digits)
import { issueFrom, issueInFull, type RawIssue, type RawIssueFull } from "../lib/metron-parse";
import { bookFrom, SEARCH_FIELDS, type RawWork } from "../lib/openlibrary-parse";

const OPEN_LIBRARY = process.env.OPENLIBRARY_BASE_URL || "https://openlibrary.org";
const METRON = process.env.METRON_BASE_URL || "https://metron.cloud/api";
const [isbn = "9780547928227", comic] = process.argv.slice(2);
const token = process.env.METRON_API_TOKEN;

async function read<T>(name: string, url: string, headers: Record<string, string> = {}): Promise<T> {
    const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "MediaLibrary/1.0", ...headers }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? `${name} refused the request (${res.status}).` : `${name} answered ${res.status}. Try again in a minute.`);
    return (await res.json()) as T;
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 1500));

async function books() {
    for (const q of [`isbn:${isbn}`, "the hobbit"]) {
        const params = new URLSearchParams({ q, limit: "5", fields: SEARCH_FIELDS });
        const { docs = [] } = await read<{ docs?: RawWork[] }>("Open Library", `${OPEN_LIBRARY}/search.json?${params}`);
        console.log(`Open Library works. ${docs.length} books for "${q}".`);
        for (const book of docs.flatMap((d) => bookFrom(d) ?? [])) console.log(`- ${book.name} (${book.year ?? "?"}), ${book.kind}, ${book.format ?? "format unknown"}`, JSON.stringify(book.details));
        await pause();
    }
}

async function comics() {
    if (!token) throw new Error("METRON_API_TOKEN is not set in .env, so single comics are off.");
    const headers = { Authorization: `Bearer ${token}` };
    const params = new URLSearchParams(comic ? { upc: comic } : { series_q: "saga", number: "1" });
    const { results = [] } = await read<{ results?: RawIssue[] }>("Metron", `${METRON}/issue/?${params}`, headers);
    const issues = results.flatMap((r) => issueFrom(r) ?? []);
    console.log(`The Metron token works. ${results.length} comics for "${comic ?? "Saga #1"}".`);
    for (const issue of issues.slice(0, 5)) console.log(`- ${issue.name} (${issue.year ?? "?"}), series from ${issue.seriesYear ?? "?"}`);
    if (!issues.length) return;
    await pause();
    const full = issueInFull(await read<RawIssueFull>("Metron", `${METRON}/issue/${issues[0].sourceId}/`, headers));
    console.log("The first in full:", JSON.stringify(full?.details), JSON.stringify(full?.about).slice(0, 400));
}

async function main() {
    // One failing says nothing about the other.
    for (const result of await Promise.allSettled([books(), comics()])) {
        if (result.status === "fulfilled") continue;
        console.error(result.reason instanceof Error ? result.reason.message : result.reason);
        process.exitCode = 1;
    }
}

void main();
