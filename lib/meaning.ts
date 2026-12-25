// lib/meaning.ts — comparing titles by what they are about.
//
// An embedding model turns a text into a list of numbers (a vector), so that
// texts that mean similar things get similar numbers. A household's library is a
// few thousand titles, which the app compares itself in a few milliseconds, so
// Postgres needs no extension. lib/meanings.ts talks to the model and the
// database. Pure functions, so they can be tested.

export type Described = { name: string; overview: string | null };

/** About 300 words. Small models read a few hundred tokens, and a plot is told by then. */
const LONGEST = 1200;

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * How each family of models wants its input, by a word in the model's name. They
 * were trained with these and find worse without them. One that is not listed gets
 * the plain text.
 */
const WORDING: [RegExp, { title: (name: string, text: string) => string; search: (words: string) => string }][] = [
    [/gemma/i, { title: (name, text) => `title: ${name} | text: ${text}`, search: (words) => `task: search result | query: ${words}` }],
    [/nomic/i, { title: (name, text) => `search_document: ${name}. ${text}`, search: (words) => `search_query: ${words}` }],
    [/qwen/i, { title: (name, text) => `${name}. ${text}`, search: (words) => `Instruct: Find the film, show, game or book that fits the description\nQuery:${words}` }],
];
const wordingFor = (model: string) => WORDING.find(([name]) => name.test(model))?.[1] ?? { title: (name: string, text: string) => `${name}. ${text}`, search: (words: string) => words };

/**
 * What the model reads about a title: its name and its story. Kind, genres and
 * moods are left out, because lib/ask.ts matches those by themselves, and with them
 * in the text a film came out closer to any other film than to a game about the same thing.
 */
export const titleText = (model: string, t: Described): string => wordingFor(model).title(oneLine(t.name), oneLine(t.overview ?? "").slice(0, LONGEST));

/** What the model reads for something a person is looking for. */
export const searchText = (model: string, words: string): string => wordingFor(model).search(oneLine(words));

/** Scaled to length 1, so that comparing two is one multiplication per number. Null when it is no usable vector. */
export function unitVector(value: unknown): Float32Array | null {
    if (!Array.isArray(value) || value.length === 0 || !value.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
    const length = Math.hypot(...value);
    return length > 0 ? Float32Array.from(value, (n) => n / length) : null;
}

export const toBytes = (v: Float32Array): Buffer => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
/** Copied, because a Float32Array has to start at a multiple of four and a Buffer from the database may not. */
export const fromBytes = (b: Buffer): Float32Array => new Float32Array(Uint8Array.from(b).buffer);

/** From 1, the same meaning, down to -1. Vectors of two different models cannot be compared, and give null. */
export function likeness(a: Float32Array, b: Float32Array): number | null {
    if (a.length !== b.length) return null;
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
}

/** How close each title is to everything looked for, on average. */
export function closenessTo(looked: Float32Array[], titles: Map<string, Float32Array>): Map<string, number> {
    const found = new Map<string, number>();
    for (const [id, vector] of titles) {
        const each = looked.map((l) => likeness(l, vector));
        if (each.length > 0 && each.every((n) => n !== null)) found.set(id, each.reduce((a, b) => a + b, 0) / each.length);
    }
    return found;
}
