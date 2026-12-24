"use server";
// app/bgg-actions.ts — the BoardGameGeek import screen's calls to the server.
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { BGG_BATCH, bggConfigured, NotReadyError } from "@/lib/bgg";
import { addOwned, addPlays, readCollection, readUsername, type BggCollection } from "@/lib/bgg-import";
import { NoSuchPlayerError } from "@/lib/bgg-parse";

const LATER = "BoardGameGeek could not be read just now. Try again in a minute: nothing is added twice.";

export async function findOnBgg(name: string): Promise<BggCollection | { error: string }> {
    const user = await requireUser();
    const username = readUsername(name);
    if (!username || !bggConfigured()) return { error: "That does not look like a BoardGameGeek name." };
    try {
        return await readCollection(user, username);
    } catch (error) {
        if (error instanceof NoSuchPlayerError) return { error: `BoardGameGeek has nobody called “${username}”. It is the name on the profile page there, not an email.` };
        if (error instanceof NotReadyError) return { error: "BoardGameGeek is still putting the list together. Try again in a minute." };
        console.error("BoardGameGeek collection failed:", error);
        return { error: LATER };
    }
}

export async function addFromBgg(sourceIds: string[]): Promise<{ added: number; unknown: number } | { error: string }> {
    const user = await requireUser();
    const ids = [...new Set(sourceIds.map(String))].filter((id) => /^\d{1,12}$/.test(id)).slice(0, BGG_BATCH);
    if (ids.length === 0) return { added: 0, unknown: 0 };
    try {
        return await addOwned(user, ids);
    } catch (error) {
        console.error("Adding games from BoardGameGeek failed:", error);
        return { error: LATER };
    } finally {
        revalidatePath("/", "layout");
    }
}

export async function addPlaysFromBgg(page: number): Promise<{ added: number; more: boolean } | { error: string }> {
    const user = await requireUser();
    const [row] = await db.select({ username: schema.users.bggUsername }).from(schema.users).where(eq(schema.users.id, user.id)).limit(1);
    if (!row?.username || !Number.isInteger(page) || page < 1) return { added: 0, more: false };
    try {
        return await addPlays(user, row.username, page);
    } catch (error) {
        console.error("Adding plays from BoardGameGeek failed:", error);
        return { error: LATER };
    } finally {
        revalidatePath("/", "layout");
    }
}
