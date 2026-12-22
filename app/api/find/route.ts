// GET /api/find?q= — the signed-in person's titles matching what they are
// typing in the search on a phone. It reads this app's database only; searching
// everything there is goes through /discover.
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { findTitles } from "@/lib/queries";

export async function GET(req: NextRequest) {
    const headers = { "Cache-Control": "private, no-store" };
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401, headers });
    return NextResponse.json({ titles: await findTitles(user, req.nextUrl.searchParams.get("q") ?? "") }, { headers });
}
