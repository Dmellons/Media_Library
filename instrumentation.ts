// instrumentation.ts — Next.js runs this once, when the server starts.

/**
 * How long one address gets to answer before Node moves on to the next. Node's
 * own limit is 250 ms, and when every address misses it the whole request
 * fails. This server's connections sometimes take longer, which stopped the
 * Plex sync and can stop any other lookup (TMDB, IGDB, the stores).
 */
const CONNECT_TIMEOUT_MS = 5000;

/** How often to look for something worth an alert (lib/alerts.ts). */
const ALERTS_EVERY_MS = 15 * 60 * 1000;

export async function register() {
    if (process.env.NEXT_RUNTIME === "nodejs") {
        const { setDefaultAutoSelectFamilyAttemptTimeout } = await import("node:net");
        setDefaultAutoSelectFamilyAttemptTimeout(CONNECT_TIMEOUT_MS);

        const { alertsConfigured, sendAlerts } = await import("./lib/alerts");
        if (alertsConfigured()) {
            setInterval(() => sendAlerts().catch((error) => console.error("Could not look for alerts:", error)), ALERTS_EVERY_MS).unref();
        }
    }
}
