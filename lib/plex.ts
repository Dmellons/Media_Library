// lib/plex.ts — reads the household's Plex server. It only ever reads.
import "server-only";
import { plexItemFrom, sectionKind, type PlexItem, type RawPlexItem } from "./plex-library";
import { watchFrom, type RawWatch, type Watch } from "./plex-watched";

const PAGE = 500;

/** Something went wrong that an admin can act on; its message is shown to them. */
export class PlexError extends Error {}

export const plexConfigured = () => Boolean(process.env.PLEX_SERVER_BASE_URL && process.env.PLEX_TOKEN);

type Container = {
    totalSize?: number;
    Directory?: { key: string; type?: string; agent?: string }[];
    Metadata?: (RawPlexItem & RawWatch)[];
    Account?: { id?: number; name?: string }[];
};

async function plex(path: string, headers: Record<string, string> = {}): Promise<Container> {
    const base = process.env.PLEX_SERVER_BASE_URL?.replace(/\/+$/, "");
    const token = process.env.PLEX_TOKEN;
    if (!base || !token) throw new PlexError("PLEX_SERVER_BASE_URL and PLEX_TOKEN are not both set in .env.");
    let res: Response;
    try {
        res = await fetch(`${base}${path}`, {
            headers: { accept: "application/json", "X-Plex-Token": token, ...headers },
            cache: "no-store",
            signal: AbortSignal.timeout(60_000),
        });
    } catch (error) {
        throw new PlexError("The Plex server could not be reached.", { cause: error });
    }
    if (res.status === 401 || res.status === 403) throw new PlexError("Plex refused the token. PLEX_TOKEN in .env needs replacing.");
    if (!res.ok) throw new PlexError(`Plex answered with an error (${res.status}).`);
    const body = (await res.json().catch(() => null)) as { MediaContainer?: Container } | null;
    if (!body?.MediaContainer) throw new PlexError("The address in PLEX_SERVER_BASE_URL did not answer like a Plex server.");
    return body.MediaContainer;
}

/** Every row of a list, read a page at a time. */
async function* rowsOf(path: string) {
    for (let start = 0, total = 1; start < total; ) {
        const page = await plex(path, { "X-Plex-Container-Start": String(start), "X-Plex-Container-Size": String(PAGE) });
        const rows = page.Metadata ?? [];
        // A server that ignores paging sends everything at once, with no total.
        total = page.totalSize ?? start + rows.length;
        if (rows.length === 0 && start < total) throw new PlexError("Plex stopped part-way through its library.");
        yield* rows;
        start += rows.length;
    }
}

const sections = async () => (await plex("/library/sections")).Directory ?? [];

/**
 * Every film and show on the server. It throws rather than return part of the
 * library, because whatever is missing from the answer is taken as removed.
 */
export async function readPlexLibrary(): Promise<PlexItem[]> {
    const items: PlexItem[] = [];
    for (const section of await sections()) {
        const kind = sectionKind(section);
        if (!kind) continue;
        for await (const row of rowsOf(`/library/sections/${encodeURIComponent(section.key)}/all?includeGuids=1`)) items.push(plexItemFrom(kind, row));
    }
    return items;
}

// ---------------------------------------------------------------------------
// What people watched
// ---------------------------------------------------------------------------

/** The account the server belongs to, whose token PLEX_TOKEN is. */
export const OWNER_ACCOUNT = "1";

/** The people who can watch from the server: its owner, and whoever it is shared with. */
export async function plexAccounts(): Promise<{ id: string; name: string }[]> {
    const { Account = [] } = await plex("/accounts");
    return Account.flatMap(({ id, name }) => (id && name?.trim() ? [{ id: String(id), name: name.trim() }] : []));
}

/**
 * Everything an account has watched. For the owner it comes from the watched
 * marks in the library, so it is certain and includes what was ticked by hand.
 * Plex shows nobody else's marks, only a history of what they played, which may
 * list a film that was stopped part-way: then `sure` is false.
 */
export async function plexWatches(accountId: string): Promise<{ sure: boolean; watches: Watch[] }> {
    const watches: Watch[] = [];
    const keep = (raw: RawWatch) => {
        const watch = watchFrom(raw);
        if (watch) watches.push(watch);
    };
    if (accountId !== OWNER_ACCOUNT) {
        for await (const row of rowsOf(`/status/sessions/history/all?sort=viewedAt:desc&accountID=${encodeURIComponent(accountId)}`)) {
            if (String(row.accountID) === accountId) keep(row);
        }
        return { sure: false, watches };
    }
    for (const section of await sections()) {
        const kind = sectionKind(section);
        if (!kind) continue;
        // 1 is Plex's number for films and 4 for episodes.
        for await (const row of rowsOf(`/library/sections/${encodeURIComponent(section.key)}/all?type=${kind === "movie" ? 1 : 4}&unwatched=0`)) {
            if (row.viewCount) keep(row);
        }
    }
    return { sure: true, watches };
}
