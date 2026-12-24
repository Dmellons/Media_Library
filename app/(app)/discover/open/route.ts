// GET /discover/open?kind=&source=&sourceId=&name= — opens a search result's
// page, creating the shared title row first if nobody has looked at it before.
// It adds nothing to anyone's library.
import { NextRequest, NextResponse } from "next/server";
import { appUrl } from "@/lib/app-url";
import { getCurrentUser } from "@/lib/auth";
import { ensureTitle, parseTitleKey } from "@/lib/catalog";

export async function GET(req: NextRequest) {
    if (!(await getCurrentUser())) return NextResponse.redirect(`${appUrl()}/signin`);
    const p = req.nextUrl.searchParams;
    const key = parseTitleKey(p.get("kind"), p.get("source"), p.get("sourceId"));
    if (!key) return NextResponse.redirect(`${appUrl()}/discover`);
    const id = await ensureTitle(key, (p.get("name") ?? "").slice(0, 300) || "Untitled");
    return NextResponse.redirect(`${appUrl()}/title/${id}`);
}
