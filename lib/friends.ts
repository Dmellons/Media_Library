// lib/friends.ts — friends, the ratings they share, and invitations.
//
// A friend sees one thing: the ratings somebody chose to share. Statuses, notes,
// copies and everything else stay with the person and their household. Every read
// of another person's rating goes through sharedWith(), which holds that rule.
import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, gt, isNotNull, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, schema } from "@/db";
import type { CurrentUser } from "./auth";
import { INVITE_DAYS, isInviteToken } from "./invites";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Viewer = Pick<CurrentUser, "id" | "householdId">;

const isId = (raw: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(raw);

/** The one row two people share, whoever asked. */
const pair = (a: string, b: string) =>
    or(
        and(eq(schema.friendships.userId, a), eq(schema.friendships.friendId, b)),
        and(eq(schema.friendships.userId, b), eq(schema.friendships.friendId, a)),
    )!;

/** True for rows of `users` who are the viewer's accepted friends. */
const isFriend = (viewer: Viewer): SQL =>
    sql`exists (select 1 from ${schema.friendships} where ${schema.friendships.status} = 'accepted' and (
        (${schema.friendships.userId} = ${viewer.id} and ${schema.friendships.friendId} = ${schema.users.id}) or
        (${schema.friendships.friendId} = ${viewer.id} and ${schema.friendships.userId} = ${schema.users.id})))`;

/** Ratings the viewer may see because a friend shared them. Needs `entries` joined to its `users` row. */
const sharedWith = (viewer: Viewer) => and(isNotNull(schema.entries.rating), eq(schema.entries.ratingVisibility, "friends"), isFriend(viewer));

// ---------------------------------------------------------------------------
// Who is friends with whom
// ---------------------------------------------------------------------------

export async function friendsOf(viewer: Viewer) {
    return db
        .select({
            id: schema.users.id,
            name: schema.users.name,
            avatarUrl: schema.users.avatarUrl,
            shared: sql<number>`count(${schema.entries.id})::int`,
        })
        .from(schema.users)
        .leftJoin(schema.entries, and(eq(schema.entries.userId, schema.users.id), isNotNull(schema.entries.rating), eq(schema.entries.ratingVisibility, "friends")))
        .where(isFriend(viewer))
        .groupBy(schema.users.id)
        .orderBy(asc(schema.users.name));
}

/** People waiting for the viewer's answer. */
export async function requestsTo(viewer: Viewer) {
    return db
        .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, avatarUrl: schema.users.avatarUrl })
        .from(schema.friendships)
        .innerJoin(schema.users, eq(schema.users.id, schema.friendships.userId))
        .where(and(eq(schema.friendships.friendId, viewer.id), eq(schema.friendships.status, "pending")))
        .orderBy(schema.friendships.createdAt);
}

export async function requestCount(viewer: Viewer): Promise<number> {
    return db.$count(schema.friendships, and(eq(schema.friendships.friendId, viewer.id), eq(schema.friendships.status, "pending")));
}

/** People the viewer is waiting for, by the address they typed: a name is theirs to give once they accept. */
export async function requestsFrom(viewer: Viewer) {
    return db
        .select({ id: schema.users.id, email: schema.users.email })
        .from(schema.friendships)
        .innerJoin(schema.users, eq(schema.users.id, schema.friendships.friendId))
        .where(and(eq(schema.friendships.userId, viewer.id), eq(schema.friendships.status, "pending")))
        .orderBy(schema.friendships.createdAt);
}

/** One of the viewer's friends, or null for anyone else. */
export async function getFriend(viewer: Viewer, friendId: string) {
    if (!isId(friendId)) return null;
    const [friend] = await db
        .select({ id: schema.users.id, name: schema.users.name, avatarUrl: schema.users.avatarUrl })
        .from(schema.users)
        .where(and(eq(schema.users.id, friendId), isFriend(viewer)))
        .limit(1);
    return friend ?? null;
}

export type AskOutcome = "sent" | "friends" | "already" | "unknown" | "household" | "self";

/** Asks someone with an account here to be friends. If they had already asked, that settles it. */
export async function askToBeFriends(viewer: Viewer, email: string): Promise<AskOutcome> {
    const [other] = await db
        .select({ id: schema.users.id, householdId: schema.users.householdId })
        .from(schema.users)
        .where(eq(schema.users.email, email.toLowerCase()))
        .limit(1);
    if (!other) return "unknown";
    if (other.id === viewer.id) return "self";
    if (other.householdId === viewer.householdId) return "household";
    const added = await db.insert(schema.friendships).values({ userId: viewer.id, friendId: other.id }).onConflictDoNothing().returning({ userId: schema.friendships.userId });
    if (added.length) return "sent";
    return (await acceptRequest(viewer, other.id)) ? "friends" : "already";
}

/** Accepts a request the viewer was sent. False when there is none. */
export async function acceptRequest(viewer: Viewer, fromId: string): Promise<boolean> {
    if (!isId(fromId)) return false;
    const rows = await db
        .update(schema.friendships)
        .set({ status: "accepted" })
        .where(and(eq(schema.friendships.userId, fromId), eq(schema.friendships.friendId, viewer.id), eq(schema.friendships.status, "pending")))
        .returning({ userId: schema.friendships.userId });
    return rows.length > 0;
}

/** Ends a friendship, declines a request or takes one back: whatever there is between the two. */
export async function endFriendship(viewer: Viewer, otherId: string): Promise<void> {
    if (isId(otherId)) await db.delete(schema.friendships).where(pair(viewer.id, otherId));
}

// ---------------------------------------------------------------------------
// Shared ratings
// ---------------------------------------------------------------------------

/** What the viewer's friends gave a title. */
export async function friendRatings(viewer: Viewer, titleId: string) {
    return db
        .select({ id: schema.users.id, name: schema.users.name, rating: sql<number>`${schema.entries.rating}` })
        .from(schema.entries)
        .innerJoin(schema.users, eq(schema.users.id, schema.entries.userId))
        .where(and(eq(schema.entries.titleId, titleId), sharedWith(viewer)))
        .orderBy(desc(schema.entries.rating), schema.users.name);
}

export type SharedSort = "recent" | "rating";
export const SHARED_PAGE = 60;

/** Ratings shared with the viewer, by one friend or all of them, beside the viewer's own. */
export async function sharedRatings(viewer: Viewer, opts: { friendId?: string; sort?: SharedSort; limit?: number } = {}) {
    const mine = alias(schema.entries, "mine");
    const recent = sql`${schema.entries.ratedAt} desc nulls last`;
    return db
        .select({
            titleId: schema.titles.id,
            kind: schema.titles.kind,
            name: schema.titles.name,
            year: schema.titles.year,
            posterUrl: schema.titles.posterUrl,
            runtimeMinutes: schema.titles.runtimeMinutes,
            details: schema.titles.details,
            friendId: schema.users.id,
            friendName: schema.users.name,
            rating: sql<number>`${schema.entries.rating}`,
            myRating: mine.rating,
        })
        .from(schema.entries)
        .innerJoin(schema.users, eq(schema.users.id, schema.entries.userId))
        .innerJoin(schema.titles, eq(schema.titles.id, schema.entries.titleId))
        .leftJoin(mine, and(eq(mine.titleId, schema.entries.titleId), eq(mine.userId, viewer.id)))
        .where(and(sharedWith(viewer), opts.friendId ? eq(schema.users.id, opts.friendId) : undefined))
        .orderBy(...(opts.sort === "rating" ? [desc(schema.entries.rating), recent] : [recent]), schema.titles.name, schema.users.name)
        .limit(opts.limit ?? SHARED_PAGE);
}

/**
 * The columns that change with a rating. A first rating is shared or not as the
 * person has chosen on Friends; changing one leaves who sees it alone.
 */
export function ratingColumns(user: Pick<CurrentUser, "ratingVisibility">, rating: number | null) {
    const columns = { rating, ratedAt: rating === null ? null : new Date() };
    return {
        insert: { ...columns, ratingVisibility: user.ratingVisibility },
        update: {
            ...columns,
            ratingVisibility: sql`case when ${schema.entries.rating} is null then ${user.ratingVisibility}::rating_visibility else ${schema.entries.ratingVisibility} end`,
        },
    };
}

/** How many ratings the viewer has given, and how many friends can see. */
export async function myRatingCounts(viewer: Viewer): Promise<{ rated: number; shared: number }> {
    const [row] = await db
        .select({ rated: sql<number>`count(*)::int`, shared: sql<number>`(count(*) filter (where ${schema.entries.ratingVisibility} = 'friends'))::int` })
        .from(schema.entries)
        .where(and(eq(schema.entries.userId, viewer.id), isNotNull(schema.entries.rating)));
    return row;
}

/** Shares every rating the viewer has given, or none of them, and does the same with the ones they give next. */
export async function setSharing(viewer: Viewer, visibility: "private" | "friends"): Promise<void> {
    await db.transaction(async (tx) => {
        await tx.update(schema.users).set({ ratingVisibility: visibility }).where(eq(schema.users.id, viewer.id));
        await tx.update(schema.entries).set({ ratingVisibility: visibility }).where(and(eq(schema.entries.userId, viewer.id), ne(schema.entries.ratingVisibility, visibility)));
    });
}

// ---------------------------------------------------------------------------
// Invitations
// ---------------------------------------------------------------------------

export async function createInvite(viewer: Viewer, label: string | null): Promise<void> {
    await db.insert(schema.invites).values({
        token: randomBytes(24).toString("base64url"),
        createdBy: viewer.id,
        label,
        expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000),
    });
}

/** The viewer's invitations that still work, the newest first. */
export async function openInvites(viewer: Viewer) {
    return db
        .select({ id: schema.invites.id, token: schema.invites.token, label: schema.invites.label, expiresAt: schema.invites.expiresAt })
        .from(schema.invites)
        .where(and(eq(schema.invites.createdBy, viewer.id), isNull(schema.invites.usedAt), gt(schema.invites.expiresAt, new Date())))
        .orderBy(desc(schema.invites.createdAt));
}

/** Makes a link stop working. */
export async function cancelInvite(viewer: Viewer, inviteId: string): Promise<void> {
    if (!isId(inviteId)) return;
    await db.delete(schema.invites).where(and(eq(schema.invites.id, inviteId), eq(schema.invites.createdBy, viewer.id), isNull(schema.invites.usedAt)));
}

/** An invitation and who sent it, whatever state it is in. */
export async function findInvite(token: string) {
    if (!isInviteToken(token)) return null;
    const [invite] = await db
        .select({
            usedAt: schema.invites.usedAt,
            expiresAt: schema.invites.expiresAt,
            senderId: schema.users.id,
            senderName: schema.users.name,
            senderHouseholdId: schema.users.householdId,
        })
        .from(schema.invites)
        .innerJoin(schema.users, eq(schema.users.id, schema.invites.createdBy))
        .where(eq(schema.invites.token, token))
        .limit(1);
    return invite ?? null;
}

/**
 * Uses up an invitation and makes its sender and this person friends. False,
 * with nothing changed, when it is over or was sent from the person's own
 * household. Two people opening one link at once cannot both use it: the second
 * waits for the first, then finds it used.
 */
export async function redeemInvite(tx: Tx, token: string, userId: string): Promise<boolean> {
    if (!isInviteToken(token)) return false;
    const [invite] = await tx
        .update(schema.invites)
        .set({ usedAt: new Date(), usedBy: userId })
        .where(and(
            eq(schema.invites.token, token),
            isNull(schema.invites.usedAt),
            gt(schema.invites.expiresAt, new Date()),
            sql`not exists (select 1 from ${schema.users} sender, ${schema.users} guest where sender.id = ${schema.invites.createdBy} and guest.id = ${userId} and sender.household_id = guest.household_id)`,
        ))
        .returning({ senderId: schema.invites.createdBy });
    if (!invite) return false;
    await tx.insert(schema.friendships).values({ userId: invite.senderId, friendId: userId, status: "accepted" }).onConflictDoNothing();
    await tx.update(schema.friendships).set({ status: "accepted" }).where(pair(invite.senderId, userId));
    return true;
}
