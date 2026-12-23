// lib/content-policy.ts — the Content-Security-Policy header: what a page here
// may load and run. The browser refuses anything else, so a script that found
// its way into a page (through a title's description, say) would not run.
//
// Something new that a page loads from another site needs a line here. When it
// is missing, the browser's console says "violates the following Content
// Security Policy directive" and names it.

/** `nonce` is a new random value for each page; only inline scripts carrying it run. Next.js adds it to its own. */
export function contentSecurityPolicy(nonce: string, isDev: boolean): string {
    return [
        "default-src 'self'",
        // The dev server needs eval for its error reports, and its own inline styles.
        `script-src 'self' 'nonce-${nonce}'${isDev ? " 'unsafe-eval'" : ""}`,
        `style-src 'self' ${isDev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
        // React writes `style={{…}}` into the page as attributes, which cannot carry a nonce.
        "style-src-attr 'unsafe-inline'",
        // Any secure site, because covers come from many: Open Library's are passed on to
        // the Internet Archive's numbered hosts, and migrated titles keep the address they had.
        // blob: is the photo just taken on the scan screen.
        "img-src 'self' blob: data: https:",
        `connect-src 'self'${isDev ? " ws:" : ""}`,
        // Trailers (components/trailer.tsx).
        "frame-src https://www.youtube-nocookie.com",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ].join("; ");
}
