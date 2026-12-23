// lib/invites.ts — what an invitation link looks like and how long it lasts.
// The database side is in lib/friends.ts.

export const INVITE_DAYS = 14;
/** Holds the invitation while its owner is away at Google signing in. */
export const INVITE_COOKIE = "ml_invite";

/** 24 random bytes as base64url. */
export const isInviteToken = (raw: string) => /^[A-Za-z0-9_-]{32}$/.test(raw);

export type InviteState = "open" | "used" | "expired";

export function inviteState(invite: { usedAt: Date | null; expiresAt: Date }, now = new Date()): InviteState {
    if (invite.usedAt) return "used";
    return invite.expiresAt > now ? "open" : "expired";
}

/** "Expires in 3 days", for a link that still works. */
export function expiryLabel(expiresAt: Date, now = new Date()): string {
    const days = Math.ceil((expiresAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
    return days <= 1 ? "Expires within a day" : `Expires in ${days} days`;
}
