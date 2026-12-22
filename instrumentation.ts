// instrumentation.ts — Next.js runs this once, when the server starts.

/**
 * How long one address gets to answer before Node moves on to the next. Node's
 * own limit is 250 ms, and when every address misses it the whole request
 * fails. This server's connections sometimes take longer, which stopped the
 * Plex sync and can stop any other lookup (TMDB, IGDB, the stores).
 */
const CONNECT_TIMEOUT_MS = 5000;

export async function register() {
    if (process.env.NEXT_RUNTIME === "nodejs") {
        const { setDefaultAutoSelectFamilyAttemptTimeout } = await import("node:net");
        setDefaultAutoSelectFamilyAttemptTimeout(CONNECT_TIMEOUT_MS);
    }
}
