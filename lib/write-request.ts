// lib/write-request.ts — reads what Jarvis asks to have changed. No database and
// no network, so it can be tested.
import type { Kind, Source } from "./labels";
import type { EpisodeRef } from "./progress";
import { KINDS_BY_TYPE } from "./read-api";

export type WriteRequest =
    | { action: "queue"; key: { source: Source; kind: Kind; sourceId: string } }
    | { action: "queue"; title: string; year: number | null; kinds: Kind[] }
    | { action: "watched"; id: string | null; title: string | null; year: number | null; kinds: Kind[]; at: EpisodeRef | null };

const isId = (value: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const text = (value: unknown, most: number) => (typeof value === "string" || typeof value === "number" ? String(value).trim().slice(0, most) : "");

/** The request, or what is wrong with it. */
export function readWriteRequest(body: unknown): WriteRequest | { error: string } {
    if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "The body must be a JSON object" };
    const b = body as Record<string, unknown>;
    const type = text(b.type, 20).toLowerCase() || "video";
    if (type === "all" || !Object.hasOwn(KINDS_BY_TYPE, type)) return { error: "type must be video, movie, tv, game, board_game, book or comic" };
    const kinds = KINDS_BY_TYPE[type];
    const title = text(b.title, 200);
    const year = Number.isInteger(b.year) && (b.year as number) > 1000 ? (b.year as number) : null;

    if (b.action === "queue") {
        const [source, sourceId] = [text(b.source, 20), text(b.source_id, 40)];
        if (source && sourceId) {
            if (kinds.length !== 1) return { error: "With source and source_id, type must say which it is, such as movie or tv" };
            return { action: "queue", key: { source: source as Source, kind: kinds[0], sourceId } };
        }
        return title ? { action: "queue", title, year, kinds } : { error: "Give a title, or source, source_id and type" };
    }
    if (b.action === "watched") {
        const id = text(b.id, 40);
        if (id && !isId(id)) return { error: "id must be an id from the read API" };
        if (!id && !title) return { error: "Give an id from the read API, or a title" };
        if (kinds.some((k) => k !== "movie" && k !== "tv")) return { error: "Only films and shows can be marked as watched" };
        const whole = (n: unknown) => Number.isInteger(n) && (n as number) >= 1;
        const given = b.season !== undefined || b.episode !== undefined;
        if (given && !(whole(b.season) && whole(b.episode))) return { error: "season and episode go together, as whole numbers from 1" };
        return { action: "watched", id: id || null, title: title || null, year, kinds, at: given ? { season: b.season as number, episode: b.episode as number } : null };
    }
    return { error: "action must be queue or watched" };
}

const plain = (name: string) => name.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").replace(/^the/, "");

/** The one result that is plainly the title meant, or null when it could be several. */
export function sameTitle<T extends { name: string; year: number | null }>(results: T[], title: string, year: number | null): T | null {
    const same = results.filter((r) => plain(r.name) === plain(title) && (year === null || r.year === year));
    return same.length === 1 ? same[0] : null;
}
