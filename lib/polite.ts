// lib/polite.ts — asking a small, free service for as little as possible.
//
// BoardGameGeek, Open Library and Metron all limit how often they may be
// asked. Each gets its own line (one request at a time, spaced apart) and its
// own short memory, so the same question is not asked twice in an hour.

const KEPT_MS = 60 * 60 * 1000;
const KEPT_MOST = 500;

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function politely(spacingMs: number) {
    let line: Promise<unknown> = Promise.resolve();
    const kept = new Map<string, { at: number; value: Promise<unknown> }>();

    return {
        /** Runs one request at a time, `spacingMs` apart. */
        inLine<T>(job: () => Promise<T>): Promise<T> {
            const result = line.then(job);
            line = result.catch(() => {}).then(() => wait(spacingMs));
            return result;
        },
        /** Remembers an answer for an hour, and shares one that is still on its way. A failure is not kept. */
        remember<T>(key: string, read: () => Promise<T>): Promise<T> {
            const hit = kept.get(key);
            if (hit && Date.now() - hit.at < KEPT_MS) return hit.value as Promise<T>;
            const value = read();
            kept.delete(key);
            kept.set(key, { at: Date.now(), value });
            value.catch(() => {
                if (kept.get(key)?.value === value) kept.delete(key);
            });
            if (kept.size > KEPT_MOST) kept.delete(kept.keys().next().value!);
            return value;
        },
    };
}
