// lib/plex.ts — reads the household's Plex server. It only ever reads.
import "server-only";
import { plexItemFrom, sectionKind, type PlexItem, type RawPlexItem } from "./plex-library";

const PAGE = 500;

/** Something went wrong that an admin can act on; its message is shown to them. */
export class PlexError extends Error {}

export const plexConfigured = () => Boolean(process.env.PLEX_SERVER_BASE_URL && process.env.PLEX_TOKEN);

type Container = {
    totalSize?: number;
    Directory?: { key: string; type?: string; agent?: string }[];
    Metadata?: RawPlexItem[];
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

/**
 * Every film and show on the server. It throws rather than return part of the
 * library, because whatever is missing from the answer is taken as removed.
 */
export async function readPlexLibrary(): Promise<PlexItem[]> {
    const { Directory: sections = [] } = await plex("/library/sections");
    const items: PlexItem[] = [];
    for (const section of sections) {
        const kind = sectionKind(section);
        if (!kind) continue;
        for (let start = 0, total = 1; start < total; ) {
            const page = await plex(`/library/sections/${encodeURIComponent(section.key)}/all?includeGuids=1`, {
                "X-Plex-Container-Start": String(start),
                "X-Plex-Container-Size": String(PAGE),
            });
            const rows = page.Metadata ?? [];
            // A server that ignores paging sends everything at once, with no total.
            total = page.totalSize ?? start + rows.length;
            if (rows.length === 0 && start < total) throw new PlexError("Plex stopped part-way through its library.");
            for (const row of rows) items.push(plexItemFrom(kind, row));
            start += rows.length;
        }
    }
    return items;
}
