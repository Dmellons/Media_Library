// lib/meanings.ts — has a second, small model read what every title is about, so
// that Ask can find "something like Severance" or "a show about a lighthouse".
//
// EMBED_SERVER_URL is a server of its own (deploy/README.md): the one at
// AI_SERVER_URL runs a chat model, which cannot do this. Both are on the home
// network. Without the address, Ask works as it did before.
import "server-only";
import { createHash } from "node:crypto";
import { and, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { AskFilter, AskRow } from "./ask";
import { plainWords } from "./find";
import type { Kind } from "./labels";
import { closenessTo, fromBytes, searchText, titleText, toBytes, unitVector, type Described } from "./meaning";
import { heldBySomebody } from "./mood-labels";
import { searchTmdb } from "./tmdb";

export const meaningConfigured = () => Boolean(process.env.EMBED_SERVER_URL);

const base = () => process.env.EMBED_SERVER_URL!.replace(/\/+$/, "");

/** Someone is waiting for a few short texts, and Ask manages without them. */
const WAIT_MS = 8_000;
/** A batch of whole descriptions, which nobody waits for. */
const BATCH_MS = 60_000;
const BATCH = 16;
/** The server is off, or cannot do it: no use sending the rest. */
const GIVE_UP_AFTER = 3;

async function loadedModel(): Promise<string> {
    const res = await fetch(`${base()}/v1/models`, { cache: "no-store", signal: AbortSignal.timeout(2500) });
    if (!res.ok) throw new Error(`Embedding server ${res.status} for models`);
    const model = ((await res.json()) as { data?: { id: string }[] }).data?.[0]?.id;
    if (!model) throw new Error("The embedding server has no model loaded");
    return model;
}

async function embed(model: string, texts: string[], timeout: number): Promise<Float32Array[]> {
    const res = await fetch(`${base()}/v1/embeddings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, input: texts, encoding_format: "float" }),
        cache: "no-store",
        signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok) throw new Error(`Embedding server ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
    const { data = [] } = (await res.json()) as { data?: { index?: number; embedding?: unknown }[] };
    const vectors = texts.map((_, i) => unitVector((data.find((d) => d.index === i) ?? data[i])?.embedding));
    if (!vectors.every((v) => v !== null)) throw new Error("The embedding server's answer held no usable vectors");
    return vectors;
}

// ---------------------------------------------------------------------------
// Reading the library
// ---------------------------------------------------------------------------

const t = schema.titles;
const m = schema.titleMeanings;
const described = and(isNotNull(t.overview), ne(t.overview, ""), heldBySomebody);

let reading: Promise<number> | null = null;

/** Reads what people track, own or have on Plex and is new, or described differently, since the last time. Returns how many it read. */
export function readMeanings(): Promise<number> {
    if (!meaningConfigured()) return Promise.resolve(0);
    reading ??= readAll().finally(() => (reading = null));
    return reading;
}

async function readAll(): Promise<number> {
    const model = await loadedModel();
    const rows = await db
        .select({ id: t.id, name: t.name, overview: t.overview, readAs: m.readAs })
        .from(t)
        .leftJoin(m, eq(m.titleId, t.id))
        .where(described);
    const waiting = rows.flatMap((r) => {
        const text = titleText(model, r);
        const readAs = createHash("sha256").update(`${model}\n${text}`).digest("hex");
        return readAs === r.readAs ? [] : [{ id: r.id, text, readAs }];
    });
    let done = 0;
    let failures = 0;
    for (let i = 0; i < waiting.length; i += BATCH) {
        const batch = waiting.slice(i, i + BATCH);
        try {
            const vectors = await embed(model, batch.map((b) => b.text), BATCH_MS);
            await db
                .insert(m)
                .values(batch.map((b, at) => ({ titleId: b.id, model, readAs: b.readAs, vector: toBytes(vectors[at]) })))
                .onConflictDoUpdate({ target: m.titleId, set: { model: sql`excluded.model`, readAs: sql`excluded.read_as`, vector: sql`excluded.vector` } });
            done += batch.length;
            failures = 0;
        } catch (error) {
            console.error("Could not read what some titles are about:", error);
            if (++failures >= GIVE_UP_AFTER) break;
        }
    }
    return done;
}

export type MeaningStatus = { model: string | null; read: number; of: number };

/** For Settings. `model` is null when the server cannot be reached. */
export async function meaningStatus(): Promise<MeaningStatus> {
    const model = await loadedModel().catch(() => null);
    const [counts] = await db
        .select({ of: sql<number>`count(*)::int`, read: sql<number>`count(${m.titleId}) filter (where ${m.model} = ${model ?? ""})::int` })
        .from(t)
        .leftJoin(m, eq(m.titleId, t.id))
        .where(described);
    return { model, ...counts };
}

// ---------------------------------------------------------------------------
// Looking for something
// ---------------------------------------------------------------------------

export type Anchor = Described & { id: string | null; kind: Kind; year: number | null };

/** The title somebody compares with: their own first, then any the app knows, then TMDB's. */
async function findAnchor(filter: AskFilter, library: (AskRow & { overview: string | null })[]): Promise<Anchor | null> {
    const plain = (s: string) => plainWords(s).join(" ");
    const wanted = plain(filter.like);
    if (!wanted) return null;
    const best = <T extends { kind: Kind }>(found: T[]) => found.find((r) => filter.kinds.includes(r.kind)) ?? found[0] ?? null;
    const named = <T extends Described>(rows: T[]) => rows.filter((r) => r.overview && plain(r.name) === wanted);

    const mine = best(named(library));
    if (mine) return mine;
    const known = await db
        .select({ id: t.id, kind: t.kind, name: t.name, year: t.year, overview: t.overview })
        .from(t)
        .where(and(isNotNull(t.overview), sql`lower(${t.name}) = lower(${filter.like})`))
        .limit(10);
    const other = best(named(known));
    if (other) return other;

    const found = (await searchTmdb(filter.like).catch(() => [])).map((r) => ({ id: null, kind: r.kind, name: r.name, year: r.year, overview: r.overview }));
    // TMDB forgives a misspelling. When only games or books are wanted, its best guess is likely something else.
    const onScreen = filter.kinds.length === 0 || filter.kinds.some((k) => k === "movie" || k === "tv");
    return named(found)[0] ?? (onScreen ? (found.find((r) => r.overview) ?? null) : null);
}

/** Vectors for some words and some titles, for `npm run ask:check`. Saves nothing. */
export async function compareTexts(words: string, titles: Described[]): Promise<{ looked: Float32Array; titles: Float32Array[] }> {
    const model = await loadedModel();
    const [looked, ...rest] = await embed(model, [searchText(model, words), ...titles.map((x) => titleText(model, x))], WAIT_MS);
    return { looked, titles: rest };
}

export type Meaning = { closeness: Map<string, number>; anchor: Anchor | null };

/** How close everything in the library is to what the filter describes, or null when it describes nothing or that cannot be told now. */
export async function meaningFor(filter: AskFilter, library: (AskRow & { overview: string | null })[]): Promise<Meaning | null> {
    if (!meaningConfigured() || library.length === 0 || (!filter.like && !filter.about)) return null;
    try {
        const [model, anchor] = await Promise.all([loadedModel(), findAnchor(filter, library)]);
        const texts = [filter.like && (anchor ? titleText(model, anchor) : searchText(model, filter.like)), filter.about && searchText(model, filter.about)].filter(Boolean);
        const [looked, rows] = await Promise.all([
            embed(model, texts, WAIT_MS),
            db.select({ id: m.titleId, vector: m.vector }).from(m).where(and(eq(m.model, model), inArray(m.titleId, library.map((r) => r.id)))),
        ]);
        // Something added today is read now, for the next question.
        if (rows.length < library.filter((r) => r.overview).length) readMeanings().catch((error) => console.error("Could not read what titles are about:", error));
        if (rows.length === 0) return null;
        const closeness = closenessTo(looked, new Map(rows.map((r) => [r.id, fromBytes(r.vector)])));
        // What it is like is not an answer to "something like it".
        const same = plainWords(anchor?.name ?? filter.like).join(" ");
        if (filter.like) for (const r of library) if (r.id === anchor?.id || plainWords(r.name).join(" ") === same) closeness.set(r.id, -Infinity);
        return { closeness, anchor };
    } catch (error) {
        console.error("Could not compare titles by meaning:", error);
        return null;
    }
}
