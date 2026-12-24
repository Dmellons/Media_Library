// lib/entries.ts — changing what one person has recorded about a title: used by
// the site's own buttons (app/actions.ts) and by Jarvis (lib/write-api.ts).
// Whoever calls these has already checked who is asking.
import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { CurrentUser } from "./auth";
import type { Status } from "./labels";
import { isFinishedAt, type EpisodeRef } from "./progress";
import { showPosition, showStanding } from "./queries";

type Viewer = Pick<CurrentUser, "id" | "householdId">;
type Show = { id: string; details: schema.TitleDetails };

export type EntryPatch = Partial<typeof schema.entries.$inferInsert>;

/** Creates the person's entry for a title if there is none, then applies the patch. */
export async function upsertEntry(userId: string, titleId: string, patch: EntryPatch) {
    await db
        .insert(schema.entries)
        .values({ userId, titleId, ...patch })
        .onConflictDoUpdate({
            target: [schema.entries.userId, schema.entries.titleId],
            set: { ...patch, updatedAt: new Date() },
        });
}

/** The dates and counts that follow from a change of status. */
export async function statusPatch(userId: string, titleId: string, status: Status | null, when = new Date()): Promise<EntryPatch> {
    const [current] = await db
        .select({ status: schema.entries.status, startedAt: schema.entries.startedAt, timesFinished: schema.entries.timesFinished })
        .from(schema.entries)
        .where(and(eq(schema.entries.userId, userId), eq(schema.entries.titleId, titleId)))
        .limit(1);
    const patch: EntryPatch = { status };
    if (status === "in_progress" && !current?.startedAt) patch.startedAt = when;
    if (status === "finished" && current?.status !== "finished") {
        patch.finishedAt = when;
        patch.timesFinished = (current?.timesFinished ?? 0) + 1;
    }
    return patch;
}

/** Records that a show was watched up to this episode, which finishes it when nothing more is coming. */
export async function watchedTo(user: Viewer, title: Show, position: EpisodeRef): Promise<void> {
    const status: Status = isFinishedAt(position, title.details) ? "finished" : "in_progress";
    await upsertEntry(user.id, title.id, { ...(await statusPatch(user.id, title.id, status)), season: position.season, episode: position.episode });
}

/** Moves a show on by one episode, and says which. Null when there is nothing next, or nothing that has aired. */
export async function watchNext(user: Viewer, title: Show): Promise<EpisodeRef | null> {
    const { progress, next } = await showStanding(user, title);
    let position: EpisodeRef;
    if (progress) {
        // Nothing to watch: an old page, or a second press.
        if (!next?.aired) return null;
        position = { season: next.season, episode: next.episode };
    } else {
        // No episode counts: count up within the season the person says they are in.
        const at = await showPosition(user, title.id);
        position = { season: at.season ?? 1, episode: (at.episode ?? 0) + 1 };
    }
    await watchedTo(user, title, position);
    return position;
}
