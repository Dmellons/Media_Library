// lib/app-url.ts — where the app is.

/** The address browsers reach the app at. Google redirects back to it. */
export function appUrl(): string {
    if (process.env.NODE_ENV === "production" && process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
    return `http://localhost:${process.env.PORT ?? 3010}`;
}
