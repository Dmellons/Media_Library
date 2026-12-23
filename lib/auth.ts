// lib/auth.ts — Google sign-in and sessions.
//
// Sign-in is Google only. After Google confirms who someone is, the browser
// gets a random session token in an httpOnly cookie; the database keeps only
// its hash. Every server component and route identifies the caller through
// getCurrentUser().
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Google } from "arctic";
import { and, eq, gt } from "drizzle-orm";
import { db, schema } from "@/db";
import { redeemInvite } from "./friends";

export const SESSION_COOKIE = "ml_session";
const SESSION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const isProduction = process.env.NODE_ENV === "production";

/** The address browsers reach the app at. Google redirects back to it. */
export function appUrl(): string {
    if (isProduction && process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
    return `http://localhost:${process.env.PORT ?? 3010}`;
}

export function googleClient(): Google {
    const id = process.env.GOOGLE_CLIENT_ID;
    const secret = process.env.GOOGLE_CLIENT_SECRET;
    if (!id || !secret) throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set in .env");
    return new Google(id, secret, `${appUrl()}/api/auth/callback/google`);
}

/** Options shared by every cookie this module sets. */
export const cookieOptions = {
    path: "/",
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isProduction,
};

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

/** Creates a session and returns the token to put in the cookie. */
export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + SESSION_DAYS * DAY_MS);
    await db.insert(schema.sessions).values({ tokenHash: hash(token), userId, expiresAt });
    return { token, expiresAt };
}

export async function deleteSession(token: string): Promise<void> {
    await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, hash(token)));
}

export type CurrentUser = {
    id: string;
    householdId: string;
    email: string;
    name: string;
    avatarUrl: string | null;
    role: "admin" | "member";
    canRequestPlex: boolean;
    /** Who sees a rating this person gives, until they say otherwise for that title. */
    ratingVisibility: "private" | "friends";
};

/**
 * The signed-in user, or null. Cached for the length of one request, so
 * layouts, pages and components can all call it freely.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (!token) return null;

    const [row] = await db
        .select({
            id: schema.users.id,
            householdId: schema.users.householdId,
            email: schema.users.email,
            name: schema.users.name,
            avatarUrl: schema.users.avatarUrl,
            role: schema.users.role,
            canRequestPlex: schema.users.canRequestPlex,
            ratingVisibility: schema.users.ratingVisibility,
            expiresAt: schema.sessions.expiresAt,
        })
        .from(schema.sessions)
        .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
        .where(and(eq(schema.sessions.tokenHash, hash(token)), gt(schema.sessions.expiresAt, new Date())))
        .limit(1);
    if (!row) return null;

    // Sliding expiry: someone who keeps using the app stays signed in.
    if (row.expiresAt.getTime() - Date.now() < (SESSION_DAYS / 2) * DAY_MS) {
        await db
            .update(schema.sessions)
            .set({ expiresAt: new Date(Date.now() + SESSION_DAYS * DAY_MS) })
            .where(eq(schema.sessions.tokenHash, hash(token)));
    }

    return {
        id: row.id,
        householdId: row.householdId,
        email: row.email,
        name: row.name,
        avatarUrl: row.avatarUrl,
        role: row.role,
        canRequestPlex: row.canRequestPlex,
        ratingVisibility: row.ratingVisibility,
    };
});

// ---------------------------------------------------------------------------
// Matching a Google account to a user
// ---------------------------------------------------------------------------

export type GoogleProfile = { sub: string; email: string; name?: string; picture?: string };

export type SignInResult = { ok: true; userId: string } | { ok: false; reason: "invite_only" | "invite_over" };

/**
 * Finds the user for a Google account: by Google id; failing that by email,
 * which is how people who came from Watchlist are joined to their migrated
 * library the first time they sign in. Anyone else needs an invitation, and gets
 * a household of their own. The only exception is ADMIN_EMAILS, so that a new
 * installation has someone to send the first invitation.
 *
 * Someone who already has an account and signs in through an invitation becomes
 * the sender's friend; one that is over does not stop them signing in.
 */
export async function userForGoogleProfile(profile: GoogleProfile, inviteToken?: string): Promise<SignInResult> {
    const email = profile.email.toLowerCase();
    const seen = { lastSeenAt: new Date(), ...(profile.picture ? { avatarUrl: profile.picture } : {}) };

    const [byGoogle] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.googleId, profile.sub)).limit(1);
    const [known] = byGoogle ? [byGoogle] : await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1);
    if (known) {
        await db.update(schema.users).set({ ...seen, googleId: profile.sub }).where(eq(schema.users.id, known.id));
        if (inviteToken) await db.transaction((tx) => redeemInvite(tx, inviteToken, known.id));
        return { ok: true, userId: known.id };
    }

    const admins = (process.env.ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase());
    const isAdmin = admins.includes(email);
    if (!inviteToken && !isAdmin) return { ok: false, reason: "invite_only" };

    const name = profile.name?.trim() || email.split("@")[0];
    const userId = await db.transaction(async (tx) => {
        const [household] = await tx.insert(schema.households).values({ name: `${name}'s household` }).returning({ id: schema.households.id });
        const [user] = await tx.insert(schema.users).values({
            householdId: household.id,
            googleId: profile.sub,
            email,
            name,
            avatarUrl: profile.picture ?? null,
            role: isAdmin ? "admin" : "member",
            lastSeenAt: new Date(),
        }).returning({ id: schema.users.id });
        // The account exists only if the invitation is good: otherwise nothing above is kept.
        const invited = inviteToken ? await redeemInvite(tx, inviteToken, user.id) : false;
        if (!invited && !isAdmin) throw new InviteOver();
        return user.id;
    }).catch((error) => {
        if (error instanceof InviteOver) return null;
        throw error;
    });
    return userId ? { ok: true, userId } : { ok: false, reason: "invite_over" };
}

class InviteOver extends Error {}

/**
 * The signed-in user, or a redirect to the sign-in page. Every signed-in page
 * calls this itself: a layout and its page render side by side, so a check in
 * the layout alone does not protect the page.
 */
export async function requireUser(): Promise<CurrentUser> {
    const user = await getCurrentUser();
    if (!user) redirect("/signin");
    return user;
}
