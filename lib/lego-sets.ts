// lib/lego-sets.ts — which Lego set a number, a name or a photo of a box is.
//
// Rebrickable publishes a list of every set, free and without a key, and asks
// apps to use it rather than its API. The whole list is kept in `lego_sets` and
// read again once a week, so a lookup asks nobody. Say that the data is theirs
// wherever it shows.
import "server-only";
import { gunzipSync } from "node:zlib";
import { and, desc, eq, gt, inArray, max, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { askModel, CannotSeeError } from "./ai";
import type { CurrentUser } from "./auth";
import { bearsOut, LEGO_FORMAT, LEGO_PROMPT, namesSet, numbersIn, readBox, readSetNumber, readSets, setWords, type BoxReading, type FoundSet, type LegoFound, type LegoSet } from "./lego";
import { folded } from "./queries";

type Viewer = Pick<CurrentUser, "householdId">;

// REBRICKABLE_BASE_URL exists so tests can point this at a local stand-in.
const BASE = process.env.REBRICKABLE_BASE_URL || "https://cdn.rebrickable.com/media/downloads";
const DAY_MS = 24 * 60 * 60 * 1000;
/** The list is about a megabyte packed. Anything far larger is not the list. */
const MOST_BYTES = 50_000_000;
const AT_ONCE = 1000;
const MOST_FOUND = 24;
/** Below this a set is likely a giveaway, a polybag or a tag, and is listed after the rest. */
const SMALL = 100;
/** After a failure, how long until the list is asked for again. */
const REST_MS = 5 * 60 * 1000;

async function file(name: string): Promise<string> {
    const res = await fetch(`${BASE}/${name}.csv.gz`, { headers: { "User-Agent": "MediaLibrary/1.0" }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`Rebrickable ${res.status} for ${name}`);
    return gunzipSync(Buffer.from(await res.arrayBuffer()), { maxOutputLength: MOST_BYTES }).toString("utf8");
}

async function readList(): Promise<number> {
    const sets = readSets(await file("sets"), await file("themes"));
    if (sets.length === 0) throw new Error("Rebrickable's list of sets had no sets in it");
    const readAt = new Date();
    const t = schema.legoSets;
    // A set that has left the list stays, because somebody may own it.
    await db.transaction(async (tx) => {
        for (let i = 0; i < sets.length; i += AT_ONCE) {
            await tx
                .insert(t)
                .values(sets.slice(i, i + AT_ONCE).map((s) => ({ ...s, readAt })))
                .onConflictDoUpdate({
                    target: t.setNum,
                    set: { name: sql`excluded.name`, year: sql`excluded.year`, theme: sql`excluded.theme`, pieces: sql`excluded.pieces`, imageUrl: sql`excluded.image_url`, readAt },
                });
        }
    });
    return sets.length;
}

let reading: Promise<number> | null = null;
let failedAt = 0;

/** Reads the list again if it is older than `days`. Returns how many sets it had, or null when it is recent enough. */
export async function refreshLegoSets(days = 7): Promise<number | null> {
    const [{ at }] = await db.select({ at: max(schema.legoSets.readAt) }).from(schema.legoSets);
    if (at && Date.now() - at.getTime() < days * DAY_MS) return null;
    if (!reading) {
        if (Date.now() - failedAt < REST_MS) throw new Error("Rebrickable's list of sets could not be read a moment ago");
        reading = readList()
            .catch((error) => {
                failedAt = Date.now();
                throw error;
            })
            .finally(() => (reading = null));
    }
    return reading;
}

async function byNumbers(numbers: string[]): Promise<LegoSet[]> {
    if (numbers.length === 0) return [];
    const t = schema.legoSets;
    // "75192" is 75192-1, and any other set sold under that number.
    const rows = await db.select().from(t).where(or(inArray(t.setNum, numbers), inArray(sql`split_part(${t.setNum}, '-', 1)`, numbers))).orderBy(t.setNum).limit(MOST_FOUND);
    return rows;
}

/** Sets with all these words in their name or theme. `theme` narrows a name already known. */
async function byName(text: string, theme = ""): Promise<LegoSet[]> {
    const title = setWords(text);
    const words = [...title, ...setWords(theme)];
    if (title.length === 0) return [];
    const t = schema.legoSets;
    const all = folded(sql`${t.name} || ' ' || coalesce(${t.theme}, '')`);
    const name = folded(sql`${t.name}`);
    return db
        .select()
        .from(t)
        // The list has key rings, books and clothes too. They have no pieces.
        .where(and(gt(t.pieces, 0), ...words.map((word) => sql`${all} like ${`%${word}%`}`)))
        .orderBy(sql`(trim(${name}) = ${title.join(" ")}) desc`, sql`(${t.pieces} >= ${SMALL}) desc`, desc(t.year), t.setNum)
        .limit(MOST_FOUND);
}

async function withOwned(viewer: Viewer, sets: LegoSet[]): Promise<FoundSet[]> {
    if (sets.length === 0) return [];
    const { things: t } = schema;
    const rows = await db
        .select({ setNum: t.legoSetNum, n: sql<number>`count(*)::int` })
        .from(t)
        .where(and(eq(t.householdId, viewer.householdId), inArray(t.legoSetNum, sets.map((s) => s.setNum))))
        .groupBy(t.legoSetNum);
    const owned = new Map(rows.map((r) => [r.setNum, r.n]));
    return sets.map(({ setNum, name, year, theme, pieces, imageUrl }) => ({ setNum, name, year, theme, pieces, imageUrl, owned: owned.get(setNum) ?? 0 }));
}

/** Runs a lookup with the list there to look in. A set too new for the list has it read again, at most once a day. */
async function look(viewer: Viewer, query: string, numbered: boolean, find: () => Promise<{ sets: LegoSet[]; clear: boolean }>): Promise<LegoFound> {
    let failed = false;
    const read = (days: number) =>
        refreshLegoSets(days).catch((error) => {
            console.error("Could not read the list of Lego sets:", error);
            failed = true;
            return null;
        });
    const [any] = await db.select({ setNum: schema.legoSets.setNum }).from(schema.legoSets).limit(1);
    if (!any) await read(0);
    let found = await find();
    if (any && numbered && found.sets.length === 0 && (await read(1))) found = await find();
    return { query, sets: await withOwned(viewer, found.sets), clear: found.clear, failed: failed && !any };
}

/** Sets for what somebody typed: a set number, or words of the name. */
export async function findLego(viewer: Viewer, text: string): Promise<LegoFound> {
    const query = text.trim().slice(0, 100);
    const number = readSetNumber(query);
    return look(viewer, query, number !== null, async () => {
        const numbered = number ? await byNumbers([number]) : [];
        const sets = numbered.length ? numbered : await byName(query);
        return { sets, clear: numbered.length === 1 };
    });
}

/** The set a shop's name for a product is, such as "LEGO Icons Galaxy Explorer 10497 Building Kit (1,254 Pieces)". */
export async function findLegoProduct(viewer: Viewer, rawTitle: string): Promise<LegoFound> {
    const numbers = numbersIn(rawTitle);
    return look(viewer, numbers[0] ?? rawTitle.slice(0, 100), numbers.length > 0, async () => {
        const all = await byNumbers(numbers);
        // A year or a price in the name may be some other set's number.
        const named = all.filter((s) => namesSet(rawTitle, s));
        return { sets: named.length ? named : all, clear: named.length === 1 };
    });
}

/** The set on a photo of a box, from what the model read there. */
export async function findLegoBox(viewer: Viewer, reading: BoxReading): Promise<LegoFound> {
    return look(viewer, reading.number ?? reading.name, reading.number !== null, async () => {
        const numbered = await byNumbers(reading.number ? [reading.number] : []);
        const sure = numbered.filter((s) => bearsOut(reading, s));
        if (sure.length) return { sets: sure, clear: sure.length === 1 };
        // The number may have a digit wrong, so what the name finds comes first.
        const themed = reading.name && reading.theme ? await byName(reading.name, reading.theme) : [];
        const named = themed.length ? themed : await byName(reading.name);
        const sets = [...named, ...numbered.filter((n) => !named.some((s) => s.setNum === n.setNum))].slice(0, MOST_FOUND);
        // Several sets share a name, and seldom a number of pieces.
        const counted = named.filter((s) => s.pieces === reading.pieces);
        if (counted.length === 1) return { sets: [counted[0], ...sets.filter((s) => s !== counted[0])], clear: true };
        return { sets, clear: numbered.length === 0 && named.length === 1 };
    });
}

/** Reads a photo of a box. It goes to the household's own AI server and nowhere else. */
export async function lookupLegoBox(viewer: Viewer, jpeg: Buffer): Promise<LegoFound | { error: string }> {
    let answer: string;
    try {
        answer = await askModel(LEGO_PROMPT, "Which LEGO set is this?", { jpeg, format: LEGO_FORMAT, maxTokens: 300, temperature: 0 });
    } catch (error) {
        console.error("Could not read a Lego box:", error);
        return { error: error instanceof CannotSeeError ? "The model on the AI server cannot read photos. Type the set number instead." : "The AI server could not be reached. Try again in a moment, or type the set number instead." };
    }
    const reading = readBox(answer);
    return reading ? findLegoBox(viewer, reading) : { error: "No set number or name could be read. Fill the frame with the front of the box, avoid glare, and try again." };
}
