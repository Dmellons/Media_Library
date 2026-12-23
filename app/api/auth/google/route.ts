// GET /api/auth/google — sends the browser to Google to sign in. ?invite= is the
// invitation they came with, which is used when they come back.
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { generateCodeVerifier, generateState } from "arctic";
import { cookieOptions, googleClient } from "@/lib/auth";
import { INVITE_COOKIE, isInviteToken } from "@/lib/invites";

export async function GET(req: NextRequest) {
    const state = generateState();
    const verifier = generateCodeVerifier();
    const url = googleClient().createAuthorizationURL(state, verifier, ["openid", "email", "profile"]);

    // Checked on the way back, so a sign-in can only finish in the browser that started it.
    const jar = await cookies();
    const shortLived = { ...cookieOptions, maxAge: 10 * 60 };
    jar.set("ml_oauth_state", state, shortLived);
    jar.set("ml_oauth_verifier", verifier, shortLived);

    const invite = req.nextUrl.searchParams.get("invite");
    if (invite && isInviteToken(invite)) jar.set(INVITE_COOKIE, invite, shortLived);
    else jar.delete(INVITE_COOKIE);

    return NextResponse.redirect(url);
}
