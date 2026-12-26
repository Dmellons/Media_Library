/**
 * The screen above this one, for going back when there is no history to go
 * back through (a link opened from a message). Null for the four tabs.
 */
export function parentOf(pathname: string): string | null {
    if (["/", "/library", "/shelf", "/discover"].includes(pathname)) return null;
    const season = pathname.match(/^\/title\/[^/]+(?=\/season\/)/);
    if (season) return season[0];
    if (pathname.startsWith("/title/")) return "/library";
    if (pathname === "/shelf/import/board-games") return "/shelf/import";
    if (pathname.startsWith("/shelf/")) return "/shelf";
    if (pathname === "/things" || pathname === "/lego") return "/shelf";
    if (pathname.startsWith("/lego/")) return "/lego";
    if (pathname.startsWith("/things/")) return "/things";
    if (pathname.startsWith("/friends/")) return "/friends";
    if (pathname.startsWith("/settings/")) return "/settings";
    return "/";
}
