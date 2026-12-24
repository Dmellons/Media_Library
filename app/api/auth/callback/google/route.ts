// GET /api/auth/callback/google — Google sends the browser back here.
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { decodeIdToken } from "arctic";
import { appUrl } from "@/lib/app-url";
import { SESSION_COOKIE, cookieOptions, createSession, googleClient, userForGoogleProfile } from "@/lib/auth";
import { INVITE_COOKIE } from "@/lib/invites";

type IdTokenClaims = { sub?: string; email?: string; email_verified?: boolean; name?: string; picture?: string };

const back = (error?: string) => NextResponse.redirect(`${appUrl()}/${error ? `signin?error=${error}` : ""}`);

export async function GET(req: NextRequest) {
    const jar = await cookies();
    const code = req.nextUrl.searchParams.get("code");
    const state = req.nextUrl.searchParams.get("state");
    const expectedState = jar.get("ml_oauth_state")?.value;
    const verifier = jar.get("ml_oauth_verifier")?.value;
    const invite = jar.get(INVITE_COOKIE)?.value;
    jar.delete(INVITE_COOKIE);
    jar.delete("ml_oauth_state");
    jar.delete("ml_oauth_verifier");

    // The person pressed Cancel at Google.
    if (req.nextUrl.searchParams.get("error")) return back("cancelled");
    if (!code || !state || !expectedState || !verifier || state !== expectedState) return back("expired");

    let claims: IdTokenClaims;
    try {
        const tokens = await googleClient().validateAuthorizationCode(code, verifier);
        // The token came straight from Google over TLS in exchange for our
        // secret, so its contents can be trusted without a signature check.
        claims = decodeIdToken(tokens.idToken()) as IdTokenClaims;
    } catch (error) {
        console.error("Google sign-in failed:", error);
        return back("google");
    }

    if (!claims.sub || !claims.email || claims.email_verified !== true) return back("unverified");

    const result = await userForGoogleProfile({ sub: claims.sub, email: claims.email, name: claims.name, picture: claims.picture }, invite);
    if (!result.ok) return back(result.reason);

    const session = await createSession(result.userId);
    jar.set(SESSION_COOKIE, session.token, { ...cookieOptions, maxAge: 180 * 24 * 60 * 60 });
    return back();
}
