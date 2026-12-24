// POST /api/auth/signout — ends the session.
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { appUrl } from "@/lib/app-url";
import { SESSION_COOKIE, deleteSession } from "@/lib/auth";

export async function POST(req: NextRequest) {
    // Only this site's own pages may sign someone out.
    const origin = req.headers.get("origin");
    if (origin && origin !== appUrl()) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const jar = await cookies();
    const token = jar.get(SESSION_COOKIE)?.value;
    if (token) await deleteSession(token);
    jar.delete(SESSION_COOKIE);
    return NextResponse.redirect(`${appUrl()}/`, { status: 303 });
}
