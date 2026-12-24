// lib/bgg-import.ts — brings a person's games and plays over from BoardGameGeek.
//
// It is done in pieces the screen asks for one after another, because
// BoardGameGeek takes one request a second. Running it again adds only what is new.
import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { CurrentUser } from "./auth";
import { BGG_BATCH, boardGamesByIds, collectionOf, PLAYS_PAGE, playsBy } from "./bgg";
import type { CollectionGame, PlayedGame } from "./bgg-parse";
import { firstName, getHousehold } from "./queries";

type Viewer = Pick<CurrentUser, "id" | "householdId">;

/** BoardGameGeek names are letters, numbers, spaces and a few signs. */
export const readUsername = (raw: unknown): string | null => {
    const name = String(raw ?? "").trim();
    return /^[\p{L}\p{N} _.\-]{2,40}$/u.test(name) ? name : null;
};

export type BggCollection = { games: (CollectionGame & { owned: boolean })[]; plays: number };

/** What the person owns there, and how many plays they have recorded. The name is remembered for next time. */
export async function readCollection(user: Viewer, username: string): Promise<BggCollection> {
    const games = await collectionOf(username);
    const { total } = await playsBy(username, 1);
    await db.update(schema.users).set({ bggUsername: username }).where(eq(schema.users.id, user.id));
    const have = await db
        .select({ sourceId: schema.titles.sourceId })
        .from(schema.copies)
        .innerJoin(schema.titles, eq(schema.titles.id, schema.copies.titleId))
        .where(and(eq(schema.copies.householdId, user.householdId), eq(schema.titles.source, "bgg")));
    const owned = new Set(have.map((h) => h.sourceId));
    return { games: games.map((g) => ({ ...g, owned: owned.has(g.sourceId) })), plays: total };
}

/** Title ids by BoardGameGeek id, creating those new to the app. A game BoardGameGeek no longer has is missing from the answer. */
async function ensureBoardGames(sourceIds: string[]): Promise<Map<string, string>> {
    const ids = [...new Set(sourceIds)];
    const known = async () => {
        if (ids.length === 0) return new Map<string, string>();
        const rows = await db
            .select({ id: schema.titles.id, sourceId: schema.titles.sourceId })
            .from(schema.titles)
            .where(and(eq(schema.titles.source, "bgg"), eq(schema.titles.kind, "board_game"), inArray(schema.titles.sourceId, ids)));
        return new Map(rows.map((r) => [r.sourceId, r.id]));
    };
    const have = await known();
    const missing = ids.filter((id) => !have.has(id));
    if (missing.length === 0) return have;
    for (let i = 0; i < missing.length; i += BGG_BATCH) {
        const games = await boardGamesByIds(missing.slice(i, i + BGG_BATCH));
        if (games.length) await db.insert(schema.titles).values(games.map((g) => ({ ...g, kind: "board_game" as const, source: "bgg" as const, refreshedAt: new Date() }))).onConflictDoNothing();
    }
    return known();
}

/** One at a time for a household: two tabs importing at once must not both add a game or a play. */
const lock = (householdId: string) => sql`select pg_advisory_xact_lock(hashtext(${householdId}))`;

/** Puts up to 20 games on the household's shelf, and in the person's library with no status. */
export async function addOwned(user: Viewer, sourceIds: string[]): Promise<{ added: number; unknown: number }> {
    const titles = await ensureBoardGames(sourceIds);
    const ids = [...titles.values()];
    if (ids.length === 0) return { added: 0, unknown: sourceIds.length };
    return db.transaction(async (tx) => {
        await tx.execute(lock(user.householdId));
        const have = await tx.select({ titleId: schema.copies.titleId }).from(schema.copies).where(and(eq(schema.copies.householdId, user.householdId), inArray(schema.copies.titleId, ids)));
        const wanted = ids.filter((id) => !have.some((h) => h.titleId === id));
        if (wanted.length) await tx.insert(schema.copies).values(wanted.map((titleId) => ({ householdId: user.householdId, titleId, format: "board_game" as const, medium: "physical" as const, addedBy: user.id })));
        await tx.insert(schema.entries).values(ids.map((titleId) => ({ userId: user.id, titleId }))).onConflictDoNothing();
        return { added: wanted.length, unknown: sourceIds.length - ids.length };
    });
}

/** Adds one page of the person's plays. `more` is true while there are older ones to ask for. */
export async function addPlays(user: Viewer, username: string, page: number): Promise<{ added: number; more: boolean }> {
    const { total, plays } = await playsBy(username, page);
    const titles = await ensureBoardGames(plays.map((p) => p.sourceId));
    const { members } = await getHousehold(user.householdId);
    return { added: await savePlays(user, username, members, plays, titles), more: page * PLAYS_PAGE < total && page < 50 };
}

/**
 * Saves plays that are not here yet. A game two people of the household each
 * recorded, or that was logged here by hand, is not added a second time: the
 * plays of that game already here on that day are taken to be the same ones.
 */
export async function savePlays(user: Viewer, username: string, members: { id: string; name: string }[], plays: PlayedGame[], titles: Map<string, string>): Promise<number> {
    const rows = plays.flatMap((p) => {
        const titleId = titles.get(p.sourceId);
        if (!titleId) return [];
        const row = {
            householdId: user.householdId,
            titleId,
            // As with plays logged here: noon keeps it on that day.
            playedAt: new Date(`${p.date}T12:00:00Z`),
            durationMinutes: p.minutes,
            players: playersOf(p, user.id, username, members),
            notes: p.notes,
            loggedBy: user.id,
        };
        return Array.from({ length: p.times }, (_, i) => ({ ...row, bggPlayId: i ? `${p.id}#${i + 1}` : p.id }));
    });
    if (rows.length === 0) return 0;
    const ids = [...new Set(rows.map((r) => r.titleId))];
    return db.transaction(async (tx) => {
        await tx.execute(lock(user.householdId));
        const here = await tx
            .select({ titleId: schema.plays.titleId, playedAt: schema.plays.playedAt, bggPlayId: schema.plays.bggPlayId, loggedBy: schema.plays.loggedBy })
            .from(schema.plays)
            .where(and(eq(schema.plays.householdId, user.householdId), inArray(schema.plays.titleId, ids)));
        const day = (r: { titleId: string; playedAt: Date }) => `${r.titleId}|${r.playedAt.toISOString().slice(0, 10)}`;
        const brought = new Set(here.map((h) => h.bggPlayId));
        const others = new Map<string, number>();
        for (const h of here) if (h.bggPlayId === null || h.loggedBy !== user.id) others.set(day(h), (others.get(day(h)) ?? 0) + 1);
        const fresh = rows.filter((r) => {
            if (brought.has(r.bggPlayId)) return false;
            const same = others.get(day(r)) ?? 0;
            if (same > 0) others.set(day(r), same - 1);
            return same === 0;
        });
        if (fresh.length) await tx.insert(schema.plays).values(fresh).onConflictDoNothing();
        await tx.insert(schema.entries).values(ids.map((titleId) => ({ userId: user.id, titleId }))).onConflictDoNothing();
        return fresh.length;
    });
}

/** Who played: the person by their BoardGameGeek name, others of the household by their first name, and the rest as guests. */
function playersOf(play: PlayedGame, me: string, username: string, members: { id: string; name: string }[]): schema.PlayParticipant[] {
    const taken = new Set<string>();
    return play.players.slice(0, 30).map((p) => {
        const named = members.filter((m) => [m.name, firstName(m.name)].some((n) => n.toLowerCase() === p.name.toLowerCase()));
        const isMe = p.username?.toLowerCase() === username.toLowerCase();
        const userId = isMe ? me : named.length === 1 ? named[0].id : undefined;
        const won = p.won && { won: true };
        if (!userId || taken.has(userId)) return { guestName: p.name.slice(0, 60), ...won };
        taken.add(userId);
        return { userId, ...won };
    });
}
