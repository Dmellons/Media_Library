// GET /api/auth/google — sends the browser to Google to sign in.
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { generateCodeVerifier, generateState } from "arctic";
import { cookieOptions, googleClient } from "@/lib/auth";

export async function GET() {
    const state = generateState();
    const verifier = generateCodeVerifier();
    const url = googleClient().createAuthorizationURL(state, verifier, ["openid", "email", "profile"]);

    // Checked on the way back, so a sign-in can only finish in the browser that started it.
    const jar = await cookies();
    const shortLived = { ...cookieOptions, maxAge: 10 * 60 };
    jar.set("ml_oauth_state", state, shortLived);
    jar.set("ml_oauth_verifier", verifier, shortLived);

    return NextResponse.redirect(url);
}
