// lib/bgg-parse.ts — reads what BoardGameGeek's XML API sends. No network and
// no database, so it can be tested on its own.
//
// BoardGameGeek writes 0 for a number nobody has filled in, so a 0 is treated
// as missing throughout.
import { XMLParser } from "fast-xml-parser";
import type { TitleAbout, TitleDetails } from "@/db/schema";
import { ABOUT_VERSION, compact } from "./about";

export type BoardGame = {
    sourceId: string;
    name: string;
    year: number | null;
    overview: string | null;
    /** The small cover, for lists. The full-size one is in `details.imageUrl`. */
    posterUrl: string | null;
    genres: string[];
    runtimeMinutes: number | null;
    details: TitleDetails;
    about: TitleAbout;
};

/** One line of a search: a game under one of the names it is known by. */
export type BoardGameHit = { sourceId: string; name: string; primary: boolean; year: number | null };

type Attr = { value?: string };
type RawItem = {
    id?: string;
    type?: string;
    thumbnail?: string;
    image?: string;
    description?: string;
    name?: { type?: string; value?: string }[];
    link?: { type?: string; value?: string; inbound?: string }[];
    poll?: { name?: string; totalvotes?: string; results?: { numplayers?: string; result?: { value?: string; numvotes?: string }[] }[] }[];
    yearpublished?: Attr;
    minplayers?: Attr;
    maxplayers?: Attr;
    playingtime?: Attr;
    minplaytime?: Attr;
    maxplaytime?: Attr;
    minage?: Attr;
    statistics?: { ratings?: { usersrated?: Attr; average?: Attr; averageweight?: Attr; ranks?: { rank?: { name?: string; value?: string }[] } } };
};

const LISTS = new Set(["item", "name", "link", "poll", "results", "result", "rank", "play", "player"]);
const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "",
    parseAttributeValue: false,
    parseTagValue: false,
    htmlEntities: true,
    // An attribute can have the same name as one of these elements: <poll name="…">.
    isArray: (name, _path, _isLeaf, isAttribute) => !isAttribute && LISTS.has(name),
});

function items(xml: string): RawItem[] {
    const root = parser.parse(xml)?.items;
    // Anything without an <items> element is an error page or a "please wait", never an empty answer.
    if (root === undefined) throw new Error("BoardGameGeek sent something that is not a list of games");
    return root.item ?? [];
}

const number = (raw: string | undefined) => {
    const n = Number(raw);
    return raw && Number.isFinite(n) && n !== 0 ? n : undefined;
};
const positive = (raw: string | undefined) => {
    const n = number(raw);
    return n && n > 0 ? n : undefined;
};
const tenth = (n: number | undefined) => (n === undefined ? undefined : Math.round(n * 10) / 10);

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", eacute: "é", bull: "•", times: "×" };

/** Descriptions are escaped twice, so what the parser returns still holds "&#10;" and "&mdash;". */
export function plainText(raw: string): string {
    return raw
        .replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec, hex, name) => {
            if (name) return NAMED[name.toLowerCase()] ?? all;
            const code = dec ? Number(dec) : parseInt(hex, 16);
            return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
        })
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

/** Fewer votes than this say nothing about how many a game is best with. */
const ENOUGH_VOTES = 5;

/** Which player counts the voters like. "5+" (more than the box says) is left out. */
function playerVotes(item: RawItem): { bestWith: number[]; goodWith: number[] } {
    const poll = item.poll?.find((p) => p.name === "suggested_numplayers");
    const out = { bestWith: [] as number[], goodWith: [] as number[] };
    for (const row of poll?.results ?? []) {
        if (!/^\d+$/.test(row.numplayers ?? "")) continue;
        const votes = (value: string) => Number(row.result?.find((r) => r.value === value)?.numvotes ?? 0);
        const [best, good, bad] = [votes("Best"), votes("Recommended"), votes("Not Recommended")];
        if (best + good + bad < ENOUGH_VOTES || best + good <= bad) continue;
        out.goodWith.push(Number(row.numplayers));
        if (best > good && best > bad) out.bestWith.push(Number(row.numplayers));
    }
    return out;
}

const https = (url: string | undefined) => (url && /^https:\/\//.test(url.trim()) ? url.trim() : undefined);

function shape(item: RawItem): BoardGame | null {
    const name = (item.name?.find((n) => n.type === "primary") ?? item.name?.[0])?.value;
    if (!item.id || !name) return null;
    const isExpansion = item.type === "boardgameexpansion";
    const linked = (type: string, inbound = false) =>
        [...new Set((item.link ?? []).filter((l) => l.type === type && (l.inbound === "true") === inbound).map((l) => l.value ?? ""))].filter(Boolean);
    const ratings = item.statistics?.ratings;
    const average = positive(ratings?.average?.value);
    const votes = positive(ratings?.usersrated?.value);
    const longest = positive(item.maxplaytime?.value) ?? positive(item.playingtime?.value);
    const shortest = positive(item.minplaytime?.value);
    const categories = linked("boardgamecategory").filter((c) => c !== "Expansion for Base-game");

    return {
        sourceId: item.id,
        name,
        year: number(item.yearpublished?.value) ?? null,
        overview: (item.description && plainText(item.description)) || null,
        posterUrl: https(item.thumbnail) ?? null,
        genres: categories,
        runtimeMinutes: longest ?? null,
        details: compact<TitleDetails>({
            minPlayers: positive(item.minplayers?.value),
            maxPlayers: positive(item.maxplayers?.value),
            ...playerVotes(item),
            minMinutes: shortest && longest && shortest < longest ? shortest : undefined,
            minAge: positive(item.minage?.value),
            complexity: tenth(positive(ratings?.averageweight?.value)),
            isExpansion: isExpansion || undefined,
            imageUrl: https(item.image),
        }),
        about: compact<TitleAbout>({
            version: ABOUT_VERSION,
            score: average && votes ? { value: tenth(average)!, votes } : undefined,
            rank: positive(ratings?.ranks?.rank?.find((r) => r.name === "boardgame")?.value),
            designers: linked("boardgamedesigner").filter((d) => d !== "(Uncredited)"),
            artists: linked("boardgameartist").filter((a) => a !== "(Uncredited)"),
            publishers: linked("boardgamepublisher").slice(0, 6),
            mechanics: linked("boardgamemechanic"),
            // On an expansion the inbound links are the games it goes with; on a game the others are its expansions.
            expands: linked("boardgameexpansion", true),
            expansions: isExpansion ? [] : linked("boardgameexpansion"),
            links: [{ label: "BoardGameGeek", url: `https://boardgamegeek.com/boardgame/${item.id}` }],
        }),
    };
}

export const parseThings = (xml: string): BoardGame[] => items(xml).map(shape).filter((g): g is BoardGame => g !== null);

export function parseSearch(xml: string): BoardGameHit[] {
    return items(xml).flatMap((item) =>
        (item.name ?? [])
            .filter((n) => item.id && n.value)
            .map((n) => ({ sourceId: item.id!, name: n.value!, primary: n.type === "primary", year: number(item.yearpublished?.value) ?? null })),
    );
}

// ---------------------------------------------------------------------------
// Someone's own collection and plays
// ---------------------------------------------------------------------------

/** BoardGameGeek has nobody by that name. */
export class NoSuchPlayerError extends Error {}

export type CollectionGame = { sourceId: string; name: string; year: number | null; posterUrl: string | null };

/** The games somebody says they own, by name, each once however many copies are listed. */
export function parseCollection(xml: string): CollectionGame[] {
    const doc = parser.parse(xml);
    const said = doc?.errors?.error?.message;
    if (said !== undefined) {
        if (/username/i.test(String(said))) throw new NoSuchPlayerError(String(said));
        throw new Error(`BoardGameGeek could not give the collection: ${said}`);
    }
    if (doc?.items === undefined) throw new Error("BoardGameGeek sent something that is not a collection");
    type Listed = { objectid?: string; name?: ({ "#text"?: string } | string)[]; yearpublished?: string; thumbnail?: string; status?: { own?: string } };
    const games = new Map<string, CollectionGame>();
    for (const item of (doc.items.item ?? []) as Listed[]) {
        const first = item.name?.[0];
        const name = typeof first === "string" ? first : first?.["#text"];
        if (!item.objectid || !name || item.status?.own === "0" || games.has(item.objectid)) continue;
        games.set(item.objectid, { sourceId: item.objectid, name: String(name), year: number(item.yearpublished) ?? null, posterUrl: https(item.thumbnail) ?? null });
    }
    return [...games.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export type PlayedGame = {
    id: string;
    sourceId: string;
    /** YYYY-MM-DD. */
    date: string;
    /** BoardGameGeek counts several games on one evening as one play with a quantity. */
    times: number;
    minutes: number | null;
    notes: string | null;
    players: { username: string | null; name: string; won: boolean }[];
};

/** One page of somebody's plays, newest first, and how many there are in all. One without a day is left out. */
export function parsePlays(xml: string): { total: number; plays: PlayedGame[] } {
    const root = parser.parse(xml)?.plays;
    if (root === undefined) throw new Error("BoardGameGeek sent something that is not a list of plays");
    type Raw = {
        id?: string; date?: string; quantity?: string; length?: string; comments?: string;
        item?: { objectid?: string }[];
        players?: { player?: { username?: string; name?: string; win?: string }[] };
    };
    const plays = ((root.play ?? []) as Raw[]).flatMap((p): PlayedGame[] => {
        const sourceId = p.item?.[0]?.objectid;
        if (!p.id || !sourceId || !/^[12]\d{3}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(p.date ?? "")) return [];
        const minutes = positive(p.length);
        return [{
            id: p.id,
            sourceId,
            date: p.date!,
            times: Math.min(20, Math.max(1, Math.floor(number(p.quantity) ?? 1))),
            minutes: minutes && minutes <= 2880 ? Math.round(minutes) : null,
            notes: (typeof p.comments === "string" && plainText(p.comments).slice(0, 500)) || null,
            players: (p.players?.player ?? []).flatMap((who) => {
                const username = who.username?.trim() || null;
                const name = who.name?.trim() || username;
                return name ? [{ username, name, won: who.win === "1" }] : [];
            }),
        }];
    });
    return { total: number(root.total) ?? 0, plays };
}

const words = (text: string) =>
    text
        .normalize("NFD")
        .replace(/[\u0300-\u036f'’]/g, "")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();

/** How near a name is to what was searched for: 0 is the same name, 3 only contains it. */
export function nameDistance(query: string, name: string): number {
    const [q, n] = [words(query), words(name)];
    if (n === q) return 0;
    if (n.startsWith(`${q} `)) return 1;
    return ` ${n} `.includes(` ${q} `) ? 2 : 3;
}

/**
 * The games worth reading in full, nearest name first. BoardGameGeek returns
 * every match unsorted, hundreds for a word like "catan", and gives neither a
 * cover nor a rating until each is read.
 */
export function nearestHits(query: string, hits: BoardGameHit[], most: number): string[] {
    const nearest = new Map<string, { distance: number; length: number }>();
    for (const hit of hits) {
        // A match on a translated or older name counts a little less.
        const at = { distance: nameDistance(query, hit.name) + (hit.primary ? 0 : 0.5), length: hit.name.length };
        const known = nearest.get(hit.sourceId);
        if (!known || at.distance < known.distance) nearest.set(hit.sourceId, at);
    }
    return [...nearest]
        .sort(([, a], [, b]) => a.distance - b.distance || a.length - b.length)
        .slice(0, most)
        .map(([id]) => id);
}

/** Puts the games people actually play first: many share a name, and most of those are obscure. */
export function rankGames(query: string, games: BoardGame[]): BoardGame[] {
    const value = (g: BoardGame) => Math.log10((g.about.score?.votes ?? 0) + 1) - Math.min(nameDistance(query, g.name), 2) * 0.75 - (g.details.isExpansion ? 1 : 0);
    return [...games].sort((a, b) => value(b) - value(a));
}
