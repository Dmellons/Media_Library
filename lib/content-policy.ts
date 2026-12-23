// lib/content-policy.ts — the Content-Security-Policy header: what a page here
// may load and run. The browser refuses anything else, so a script that found
// its way into a page (through a title's description, say) would not run.
//
// Something new that a page loads from another site needs a line here. When it
// is missing, the browser's console says "violates the following Content
// Security Policy directive" and names it.

// Cloudflare adds its Web Analytics script to the live site's pages on the way
// through. If that is turned off in Cloudflare, these two can go.
const ANALYTICS_SCRIPT = "https://static.cloudflareinsights.com/beacon.min.js/";
const ANALYTICS_REPORTS = "https://cloudflareinsights.com";

/** `nonce` is a new random value for each page; only inline scripts carrying it run. Next.js adds it to its own. */
export function contentSecurityPolicy(nonce: string, isDev: boolean): string {
    return [
        "default-src 'self'",
        // The dev server needs eval for its error reports, and its own inline styles.
        `script-src 'self' 'nonce-${nonce}' ${ANALYTICS_SCRIPT}${isDev ? " 'unsafe-eval'" : ""}`,
        `style-src 'self' ${isDev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
        // React writes `style={{…}}` into the page as attributes, which cannot carry a nonce.
        "style-src-attr 'unsafe-inline'",
        // Any secure site, because covers come from many: Open Library's are passed on to
        // the Internet Archive's numbered hosts, and migrated titles keep the address they had.
        // blob: is the photo just taken on the scan screen.
        "img-src 'self' blob: data: https:",
        `connect-src 'self' ${ANALYTICS_REPORTS}${isDev ? " ws:" : ""}`,
        // Trailers (components/trailer.tsx).
        "frame-src https://www.youtube-nocookie.com",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ].join("; ");
}
