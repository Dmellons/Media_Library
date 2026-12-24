"use server";
// app/actions.ts — every change a signed-in person can make.
//
// Each action reads the form it was posted with, checks who is asking, and
// touches only that person's entries or their household's things. Forms post
// here directly, so they work before the page's JavaScript has loaded.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { ensureTitle, parseTitleKey, syncProviderList } from "@/lib/catalog";
import { ratingColumns } from "@/lib/friends";
import { readPlayers } from "@/lib/game-night";
import { PHYSICAL_FORMATS, platformFor, STATUSES, type Status } from "@/lib/labels";
import { isMood, MOST_MOODS } from "@/lib/moods";
import { canTrack, isFinishedAt } from "@/lib/progress";
import { plexConfigured } from "@/lib/plex";
import { beginPlexSync, finishPlexSync } from "@/lib/plex-sync";
import { copyName, getCopy, getHousehold, getTitle, showPosition, showStanding } from "@/lib/queries";
import { forgetRemoval, removeWithUndo, undoRemoval } from "@/lib/undo";

const text = (form: FormData, name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim() : "";
};

const isId = (value: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

const parseStatus = (raw: string): Status | null => (STATUSES.includes(raw as Status) ? (raw as Status) : null);

/** Every screen shows library state, so a change anywhere refreshes them all. */
const refreshAll = () => revalidatePath("/", "layout");

type EntryPatch = Partial<typeof schema.entries.$inferInsert>;

/** Creates the person's entry for a title if there is none, then applies the patch. */
async function upsertEntry(userId: string, titleId: string, patch: EntryPatch) {
    await db
        .insert(schema.entries)
        .values({ userId, titleId, ...patch })
        .onConflictDoUpdate({
            target: [schema.entries.userId, schema.entries.titleId],
            set: { ...patch, updatedAt: new Date() },
        });
}

/** The dates and counts that follow from a change of status. */
async function statusPatch(userId: string, titleId: string, status: Status | null, when = new Date()): Promise<EntryPatch> {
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

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------

/** Adds a search result to the person's library, creating the title if it is new to the app. */
export async function addTitle(form: FormData) {
    const user = await requireUser();
    const key = parseTitleKey(text(form, "kind"), text(form, "source"), text(form, "sourceId"));
    if (!key) return;
    const titleId = await ensureTitle(key, text(form, "name").slice(0, 300) || "Untitled");
    const status = parseStatus(text(form, "status"));
    await upsertEntry(user.id, titleId, await statusPatch(user.id, titleId, status));
    refreshAll();
    if (text(form, "then") === "open") redirect(`/title/${titleId}`);
}

export async function setStatus(form: FormData) {
    const user = await requireUser();
    const title = await getTitle(text(form, "titleId"));
    if (!title) return;
    const status = parseStatus(text(form, "status"));
    await upsertEntry(user.id, title.id, await statusPatch(user.id, title.id, status));
    refreshAll();
}

export async function setRating(form: FormData) {
    const user = await requireUser();
    const title = await getTitle(text(form, "titleId"));
    if (!title) return;
    const n = Number(text(form, "rating"));
    const rating = Number.isInteger(n) && n >= 1 && n <= 10 ? n : null;
    const { insert, update } = ratingColumns(user, rating);
    await db
        .insert(schema.entries)
        .values({ userId: user.id, titleId: title.id, ...insert })
        .onConflictDoUpdate({ target: [schema.entries.userId, schema.entries.titleId], set: { ...update, updatedAt: new Date() } });
    refreshAll();
}

/** Lets friends see the rating of one title, or stops them. */
export async function setRatingShared(form: FormData) {
    const user = await requireUser();
    const title = await getTitle(text(form, "titleId"));
    if (!title) return;
    await db
        .update(schema.entries)
        .set({ ratingVisibility: text(form, "shared") === "true" ? "friends" : "private" })
        .where(and(eq(schema.entries.userId, user.id), eq(schema.entries.titleId, title.id)));
    refreshAll();
}

export async function toggleFavorite(form: FormData) {
    const user = await requireUser();
    const title = await getTitle(text(form, "titleId"));
    if (!title) return;
    await upsertEntry(user.id, title.id, { isFavorite: text(form, "favorite") === "true" });
    refreshAll();
}

/** "Watched": moves a show on by one episode, finishing it after the last one there will be. */
export async function watchedNext(form: FormData) {
    const user = await requireUser();
    const title = await getTitle(text(form, "titleId"));
    if (!title || title.kind !== "tv") return;
    const { progress, next } = await showStanding(user, title);
    let position;
    if (progress) {
        // Nothing next, or nothing that has aired: an old page, or a second press.
        if (!next?.aired) return refreshAll();
        position = { season: next.season, episode: next.episode };
    } else {
        // No episode counts: count up within the season the person says they are in.
        const at = await showPosition(user, title.id);
        position = { season: at.season ?? 1, episode: (at.episode ?? 0) + 1 };
    }
    const status: Status = isFinishedAt(position, title.details) ? "finished" : "in_progress";
    await upsertEntry(user.id, title.id, { ...(await statusPatch(user.id, title.id, status)), ...position });
    refreshAll();
}

/** "Watched up to here", from an episode in a season's list. */
export async function watchedThrough(form: FormData) {
    const user = await requireUser();
    const title = await getTitle(text(form, "titleId"));
    const position = { season: Number(text(form, "season")), episode: Number(text(form, "episode")) };
    if (!title || title.kind !== "tv" || !Number.isInteger(position.season) || !Number.isInteger(position.episode)) return;
    if (!canTrack(position.season, position.episode, title.details.seasonEpisodes)) return;
    const status: Status = isFinishedAt(position, title.details) ? "finished" : "in_progress";
    await upsertEntry(user.id, title.id, { ...(await statusPatch(user.id, title.id, status)), ...position });
    refreshAll();
}

/** Saves one thing from /log: what became of a film, show, game or book, how far through a show, and a rating if one was given. */
export async function logTitle(form: FormData) {
    const user = await requireUser();
    const title = await getTitle(text(form, "titleId"));
    const said = parseStatus(text(form, "status"));
    if (!title || !said) return;
    // As with plays, noon keeps a day on that day.
    const day = new Date(`${text(form, "date")}T12:00:00Z`);
    const when = Number.isNaN(day.getTime()) || day.getTime() > Date.now() ? new Date() : day;
    const position = { season: Number(text(form, "season")), episode: Number(text(form, "episode")) };
    const at = title.kind === "tv" && canTrack(position.season, position.episode, title.details.seasonEpisodes) ? position : null;
    // How far they got decides whether a show is finished, unless they gave up on it.
    const status: Status = at && said !== "dropped" ? (isFinishedAt(at, title.details) ? "finished" : "in_progress") : said;
    const n = Number(text(form, "rating"));
    const rated = Number.isInteger(n) && n >= 1 && n <= 10 ? ratingColumns(user, n) : null;
    const patch = { ...(await statusPatch(user.id, title.id, status, when)), ...at };
    await db
        .insert(schema.entries)
        .values({ userId: user.id, titleId: title.id, ...patch, ...rated?.insert })
        .onConflictDoUpdate({ target: [schema.entries.userId, schema.entries.titleId], set: { ...patch, ...rated?.update, updatedAt: new Date() } });
    refreshAll();
}

export async function setProgress(form: FormData) {
    const user = await requireUser();
    const title = await getTitle(text(form, "titleId"));
    if (!title) return;
    const whole = (raw: string) => {
        const n = Number(raw);
        return raw !== "" && Number.isInteger(n) && n >= 1 && n <= 9999 ? n : null;
    };
    await upsertEntry(user.id, title.id, { season: whole(text(form, "season")), episode: whole(text(form, "episode")) });
    refreshAll();
}

export async function saveReview(form: FormData) {
    const user = await requireUser();
    const title = await getTitle(text(form, "titleId"));
    if (!title) return;
    await upsertEntry(user.id, title.id, { review: text(form, "review").slice(0, 5000) || null });
    refreshAll();
}

/** The person's own word on how a title feels. Choosing none goes back to the AI server's. */
export async function setMoods(form: FormData) {
    const user = await requireUser();
    const title = await getTitle(text(form, "titleId"));
    if (!title) return;
    const moods = [...new Set(form.getAll("mood").filter(isMood))].slice(0, MOST_MOODS);
    await upsertEntry(user.id, title.id, { moods: moods.length > 0 ? moods : null });
    refreshAll();
}

/** Takes a title out of the person's library. The household's copies of it stay. */
export async function removeEntry(form: FormData) {
    const user = await requireUser();
    const title = await getTitle(text(form, "titleId"));
    if (!title) return;
    const [entry] = await db
        .select({ id: schema.entries.id })
        .from(schema.entries)
        .where(and(eq(schema.entries.userId, user.id), eq(schema.entries.titleId, title.id)))
        .limit(1);
    if (entry) await removeWithUndo(user, "entry", entry.id, `${title.name} from your library`);
    refreshAll();
}

/** Puts back what was removed last. */
export async function undoRemove(form: FormData) {
    const user = await requireUser();
    const removalId = text(form, "removalId");
    if (isId(removalId)) await undoRemoval(user, removalId);
    refreshAll();
}

export async function dismissRemoval(form: FormData) {
    const user = await requireUser();
    const removalId = text(form, "removalId");
    if (isId(removalId)) await forgetRemoval(user, removalId);
    refreshAll();
}

// ---------------------------------------------------------------------------
// Shelf
// ---------------------------------------------------------------------------

export async function addCopy(form: FormData) {
    const user = await requireUser();
    const title = await getTitle(text(form, "titleId"));
    // A game's disc or cartridge arrives with its console: "game_disc:PS5".
    const [rawFormat, platform] = text(form, "format").split(":");
    const format = rawFormat as (typeof schema.copyFormat.enumValues)[number];
    if (!title || !schema.copyFormat.enumValues.includes(format)) return;
    await db.insert(schema.copies).values({
        householdId: user.householdId,
        titleId: title.id,
        format,
        medium: PHYSICAL_FORMATS.has(format) ? "physical" : "digital",
        platform: platformFor(format, platform),
        edition: text(form, "edition").slice(0, 200) || null,
        addedBy: user.id,
    });
    // Owning something puts it in the library, with no status until there is a plan for it.
    await db.insert(schema.entries).values({ userId: user.id, titleId: title.id }).onConflictDoNothing();
    refreshAll();
}

export async function removeCopy(form: FormData) {
    const user = await requireUser();
    const copyId = text(form, "copyId");
    if (!isId(copyId)) return;
    await removeWithUndo(user, "copy", copyId, await copyName(user, copyId));
    refreshAll();
    if (text(form, "then") === "shelf") redirect("/shelf");
}

/** Deletes a photo and keeps the copy it is of. */
export async function removePhoto(form: FormData) {
    const user = await requireUser();
    const photoId = text(form, "photoId");
    if (!isId(photoId)) return;
    await removeWithUndo(user, "photo", photoId, "a photo");
    refreshAll();
}

/** Says which title a copy saved with just a name is, and remembers it for the copy's barcode. */
export async function matchCopy(form: FormData) {
    const user = await requireUser();
    const copy = await getCopy(user, text(form, "copyId"));
    const key = parseTitleKey(text(form, "kind"), text(form, "source"), text(form, "sourceId"));
    if (!copy || copy.titleId || !key) return;
    const titleId = await ensureTitle(key, text(form, "name").slice(0, 300) || "Untitled");
    await db.transaction(async (tx) => {
        await tx.update(schema.copies).set({ titleId, label: null }).where(eq(schema.copies.id, copy.id));
        await tx.insert(schema.entries).values({ userId: user.id, titleId }).onConflictDoNothing();
        if (copy.barcode) {
            await tx.insert(schema.barcodes).values({ code: copy.barcode, format: copy.format }).onConflictDoNothing();
            await tx.insert(schema.barcodeTitles).values({ code: copy.barcode, titleId }).onConflictDoNothing();
            await tx
                .update(schema.barcodes)
                .set({ confirmedByCount: sql`${schema.barcodes.confirmedByCount} + 1` })
                .where(eq(schema.barcodes.code, copy.barcode));
        }
    });
    refreshAll();
    redirect(`/title/${titleId}`);
}

// ---------------------------------------------------------------------------
// Plays
// ---------------------------------------------------------------------------

/** Records that the household played a board game. */
export async function logPlay(form: FormData) {
    const user = await requireUser();
    const title = await getTitle(text(form, "titleId"));
    if (!title || title.kind !== "board_game") return;
    // A play has a day, not a time. Noon keeps it on that day in any time zone nearby.
    const playedAt = new Date(`${text(form, "date")}T12:00:00Z`);
    if (Number.isNaN(playedAt.getTime()) || playedAt.getTime() > Date.now() + 36 * 60 * 60 * 1000) return;
    const minutes = Number(text(form, "minutes"));
    const { members } = await getHousehold(user.householdId);
    await db.insert(schema.plays).values({
        householdId: user.householdId,
        titleId: title.id,
        playedAt,
        durationMinutes: Number.isInteger(minutes) && minutes >= 1 && minutes <= 2880 ? minutes : null,
        players: readPlayers(text(form, "players"), members.map((m) => m.id)),
        notes: text(form, "notes").slice(0, 500) || null,
        loggedBy: user.id,
    });
    // A game played at a friend's belongs in the library too, with no status.
    await db.insert(schema.entries).values({ userId: user.id, titleId: title.id }).onConflictDoNothing();
    refreshAll();
}

export async function removePlay(form: FormData) {
    const user = await requireUser();
    const playId = text(form, "playId");
    if (!isId(playId)) return;
    await removeWithUndo(user, "play", playId, "a play");
    refreshAll();
}

// ---------------------------------------------------------------------------
// Plex
// ---------------------------------------------------------------------------

export async function requestOnPlex(form: FormData) {
    const user = await requireUser();
    const title = await getTitle(text(form, "titleId"));
    if (!title || !user.canRequestPlex) return;
    const [open] = await db
        .select({ id: schema.requests.id })
        .from(schema.requests)
        .where(and(eq(schema.requests.userId, user.id), eq(schema.requests.titleId, title.id), eq(schema.requests.status, "open")))
        .limit(1);
    if (!open) await db.insert(schema.requests).values({ userId: user.id, titleId: title.id });
    refreshAll();
}

/** Starts a sync and lets it carry on after the page has answered: a large library takes a while. */
async function startPlexSync() {
    if (!plexConfigured()) return;
    const syncId = await beginPlexSync();
    if (syncId) after(() => finishPlexSync(syncId));
}

export async function syncPlex() {
    const user = await requireUser();
    if (user.role !== "admin") return;
    await startPlexSync();
    refreshAll();
}

/** Says whether a household watches from the Plex server. */
export async function setHouseholdPlex(form: FormData) {
    const user = await requireUser();
    const householdId = text(form, "householdId");
    if (user.role !== "admin" || !/^[0-9a-f-]{36}$/i.test(householdId)) return;
    const hasPlex = text(form, "on") === "true";
    await db.transaction(async (tx) => {
        await tx.update(schema.households).set({ hasPlex }).where(eq(schema.households.id, householdId));
        if (!hasPlex) await tx.delete(schema.plexItems).where(eq(schema.plexItems.householdId, householdId));
    });
    if (hasPlex) await startPlexSync();
    refreshAll();
}

/** Says which account on the Plex server is somebody's, so what they watch there reaches their library. Only what they watch from now on counts. */
export async function setPlexAccount(form: FormData) {
    const user = await requireUser();
    const [personId, account] = [text(form, "userId"), text(form, "account")];
    if (user.role !== "admin" || !isId(personId) || !/^\d{0,19}$/.test(account)) return;
    await db
        .update(schema.users)
        .set({ plexAccountId: account || null, plexWatchedTo: account ? new Date() : null })
        // Pressing Save with nothing changed keeps the place it had reached.
        .where(and(eq(schema.users.id, personId), sql`${schema.users.plexAccountId} is distinct from ${account || null}`));
    refreshAll();
}

/** Also brings in everything a linked person watched on Plex before they were linked. */
export async function addPlexPast(form: FormData) {
    const user = await requireUser();
    const personId = text(form, "userId");
    if (user.role !== "admin" || !isId(personId)) return;
    await db.update(schema.users).set({ plexWatchedTo: null }).where(and(eq(schema.users.id, personId), sql`${schema.users.plexAccountId} is not null`));
    await startPlexSync();
    refreshAll();
}

/** For anyone who would rather Plex did not fill in their library. What it filled in stays. */
export async function stopPlexWatching() {
    const user = await requireUser();
    await db.update(schema.users).set({ plexAccountId: null, plexWatchedTo: null }).where(eq(schema.users.id, user.id));
    refreshAll();
}

/** Closes a request without the title being added. One that is added closes itself at the next sync. */
export async function declineRequest(form: FormData) {
    const user = await requireUser();
    const requestId = text(form, "requestId");
    if (user.role !== "admin" || !/^[0-9a-f-]{36}$/i.test(requestId)) return;
    await db
        .update(schema.requests)
        .set({ status: "declined", resolvedAt: new Date() })
        .where(and(eq(schema.requests.id, requestId), eq(schema.requests.status, "open")));
    refreshAll();
}

// ---------------------------------------------------------------------------
// Household settings
// ---------------------------------------------------------------------------

export async function setService(form: FormData) {
    const user = await requireUser();
    const providerId = text(form, "providerId");
    if (!/^[0-9a-f-]{36}$/i.test(providerId)) return;
    if (text(form, "on") === "true") {
        const [provider] = await db.select({ id: schema.providers.id }).from(schema.providers).where(eq(schema.providers.id, providerId)).limit(1);
        if (provider) await db.insert(schema.householdServices).values({ householdId: user.householdId, providerId }).onConflictDoNothing();
    } else {
        await db
            .delete(schema.householdServices)
            .where(and(eq(schema.householdServices.householdId, user.householdId), eq(schema.householdServices.providerId, providerId)));
    }
    refreshAll();
}

export async function saveHousehold(form: FormData) {
    const user = await requireUser();
    const name = text(form, "name").slice(0, 80);
    const region = text(form, "region").toUpperCase();
    const patch: Partial<typeof schema.households.$inferInsert> = {};
    if (name) patch.name = name;
    if (/^[A-Z]{2}$/.test(region)) patch.region = region;
    if (Object.keys(patch).length) await db.update(schema.households).set(patch).where(eq(schema.households.id, user.householdId));
    refreshAll();
}

/** Reads the streaming services TMDB lists for the household's region into the list to choose from. */
export async function loadServiceList() {
    const user = await requireUser();
    const household = await getHousehold(user.householdId);
    try {
        await syncProviderList(household.region);
    } catch (error) {
        console.error("Could not list streaming services:", error);
        redirect("/settings?services=unavailable");
    }
    refreshAll();
}
