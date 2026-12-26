"use server";
// app/scan-actions.ts — the scan screen's calls to the server. Unlike the
// form actions in app/actions.ts these return data to the scanner screen.
import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { aiConfigured } from "@/lib/ai";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { isOneProduct, normalizeBarcode, type KindHint } from "@/lib/barcode";
import { candidatesFor, filmsInBox, lookupBarcode, withOwned, type Candidate, type Candidates, type ScanResult } from "@/lib/barcode-lookup";
import { ensureTitle, parseTitleKey } from "@/lib/catalog";
import { parseCover } from "@/lib/cover";
import { lookupCover, matchReading } from "@/lib/cover-lookup";
import type { LegoFound } from "@/lib/lego";
import { lookupLegoBox } from "@/lib/lego-sets";
import { PHYSICAL_FORMATS, platformFor } from "@/lib/labels";
import { readPhoto } from "@/lib/photo";
import { copyName, getTitle } from "@/lib/queries";
import { readShelfPhoto } from "@/lib/shelf-photo-lookup";
import type { ShelfReading } from "@/lib/shelf-photo";
import { removeWithUndo } from "@/lib/undo";

const MOST_IN_BOX = 30;

export async function scanLookup(raw: string): Promise<ScanResult | { error: string }> {
    const user = await requireUser();
    const code = normalizeBarcode(String(raw ?? ""));
    if (!code) return { error: "That is not a barcode. Check the digits under the bars." };
    return lookupBarcode(user, code);
}

/** What is in a box set, by the name on it. */
export async function boxLookup(query: string): Promise<{ name: string; films: Candidate[] } | null> {
    await requireUser();
    const q = String(query ?? "").trim().slice(0, 100);
    if (q.length < 2) return null;
    return filmsInBox(q).catch((error) => {
        console.error("Could not look up a box set:", error);
        return null;
    });
}

/** Takes back something added a moment ago, from the list on the scan screen. */
export async function unscan(copyId: string): Promise<void> {
    const user = await requireUser();
    if (!/^[0-9a-f-]{36}$/i.test(String(copyId))) return;
    await removeWithUndo(user, "copy", copyId, await copyName(user, copyId));
    revalidatePath("/", "layout");
}

// The model reads one photo at a time, so nobody may queue up several.
const reading = new Set<string>();

async function withPhoto<T>(form: FormData, read: (user: CurrentUser, jpeg: Buffer) => Promise<T | { error: string }>): Promise<T | { error: string }> {
    const user = await requireUser();
    if (!aiConfigured()) return { error: "Reading photos is not set up here. Scan the barcode instead." };
    const jpeg = await readPhoto(form.get("photo"));
    if (!jpeg) return { error: "That photo could not be used. Try another." };
    if (reading.has(user.id)) return { error: "Still reading your last photo. Try again in a moment." };
    reading.add(user.id);
    try {
        return await read(user, jpeg);
    } finally {
        reading.delete(user.id);
    }
}

/** Reads a photo of a cover, sent as a JPEG under "photo". */
export const coverLookup = async (form: FormData): Promise<ScanResult | { error: string }> => withPhoto(form, lookupCover);

/** Reads which Lego set is on a photo of its box. */
export const legoBoxLookup = async (form: FormData): Promise<LegoFound | { error: string }> => withPhoto(form, lookupLegoBox);

/** Reads every spine it can on a photo of a shelf. Nothing is looked up yet. */
export const shelfLookup = async (form: FormData): Promise<ShelfReading[] | { error: string }> => withPhoto(form, (_user, jpeg) => readShelfPhoto(jpeg));

/** Finds the title one spine names. Sent one at a time, because the catalogues ask not to be hurried. */
export async function findSpine(spine: ShelfReading): Promise<{ candidates: Candidate[]; clear: boolean; failed: boolean }> {
    const user = await requireUser();
    const reading = parseCover(JSON.stringify(Object(spine)));
    if (!reading || reading === "nothing") return { candidates: [], clear: false, failed: false };
    const { candidates, match, failed } = await matchReading(user, reading);
    return { candidates, clear: match !== null, failed };
}

export async function scanSearch(query: string, kind: KindHint): Promise<Candidates> {
    const user = await requireUser();
    const q = String(query ?? "").trim().slice(0, 100);
    const k: KindHint = (["video_game", "board_game", "book", "comic"] as const).find((known) => known === kind) ?? "screen";
    if (q.length < 2) return { candidates: [], failed: false };
    const found = await candidatesFor(q, k);
    return { ...found, candidates: await withOwned(user.householdId, found.candidates) };
}

export type SaveScan = {
    /** Null for a copy added from its cover alone. */
    code: string | null;
    format: string;
    platform?: string | null;
    edition?: string;
    /** The chosen title: one already in the app, or a search result. Leave both out to save the copy unidentified. */
    titleId?: string;
    candidate?: Pick<Candidate, "kind" | "source" | "sourceId" | "name">;
    /** For a box of several films or games, everything in it. The box itself is then saved under `label`. */
    box?: Pick<SaveScan, "titleId" | "candidate">[];
    /** For an unidentified copy, the name to show for it. */
    label?: string;
    /** The photo of its cover, a JPEG, to keep with the copy. */
    photo?: Blob | null;
};

/** The title a choice on the scan screen stands for, created if the app has not seen it. Null when nothing was chosen. */
async function chosenTitle({ titleId, candidate }: Pick<SaveScan, "titleId" | "candidate">, format: string): Promise<{ id: string; name: string } | { error: string } | null> {
    if (titleId) {
        const title = await getTitle(String(titleId));
        return title ? { id: title.id, name: title.name } : { error: "That title no longer exists." };
    }
    if (!candidate) return null;
    // Open Library cannot always tell a graphic novel from a book. The person holding it can.
    const isComic = candidate.source === "openlibrary" && format === "graphic_novel";
    const key = parseTitleKey(isComic ? "comic" : candidate.kind, candidate.source, candidate.sourceId);
    if (!key) return { error: "That match could not be used." };
    const name = String(candidate.name ?? "").slice(0, 300) || "Untitled";
    return { id: await ensureTitle(key, name), name };
}

export async function saveScan(input: SaveScan): Promise<{ ok: true; name: string; copyId: string } | { error: string }> {
    const user = await requireUser();
    const code = input.code ? normalizeBarcode(String(input.code)) : null;
    const format = String(input.format ?? "") as (typeof schema.copyFormat.enumValues)[number];
    if (input.code && !code) return { error: "That is not a barcode." };
    if (!schema.copyFormat.enumValues.includes(format)) return { error: "Choose a format." };
    const jpeg = input.photo ? await readPhoto(input.photo) : null;
    if (input.photo && !jpeg) return { error: "That photo could not be saved. Skip this one and take another." };

    let titleId: string | null = null;
    let name = String(input.label ?? "").trim().slice(0, 200);
    const inside = Array.isArray(input.box) ? input.box.slice(0, MOST_IN_BOX) : [];
    const insideIds: string[] = [];
    if (inside.length > 0) {
        if (!name) return { error: "Give the box a name." };
        for (const one of inside) {
            const chosen = await chosenTitle(one, format);
            if (!chosen || "error" in chosen) return chosen ?? { error: "That match could not be used." };
            if (!insideIds.includes(chosen.id)) insideIds.push(chosen.id);
        }
    } else {
        const chosen = await chosenTitle(input, format);
        if (chosen && "error" in chosen) return chosen;
        if (chosen) [titleId, name] = [chosen.id, chosen.name];
        else if (!name) return { error: "Give it a name so you can find it on the shelf." };
    }
    const titleIds = titleId ? [titleId] : insideIds;

    const remember = code !== null && isOneProduct(code, format);
    const copyId = await db.transaction(async (tx) => {
        const shared = {
            householdId: user.householdId,
            format,
            medium: PHYSICAL_FORMATS.has(format) ? ("physical" as const) : ("digital" as const),
            platform: platformFor(format, input.platform),
            addedBy: user.id,
        };
        const [copy] = await tx.insert(schema.copies).values({
            ...shared,
            titleId,
            label: titleId ? null : name,
            edition: String(input.edition ?? "").trim().slice(0, 200) || null,
            barcode: remember ? code : null,
        }).returning({ id: schema.copies.id });
        if (insideIds.length > 0) await tx.insert(schema.copies).values(insideIds.map((id) => ({ ...shared, titleId: id, boxSetId: copy.id })));
        if (jpeg) await tx.insert(schema.photos).values({ householdId: user.householdId, copyId: copy.id, jpeg, takenBy: user.id });
        // Owning something puts it in the library, with no status until there is a plan for it.
        if (titleIds.length > 0) await tx.insert(schema.entries).values(titleIds.map((id) => ({ userId: user.id, titleId: id }))).onConflictDoNothing();
        if (!code || !remember) return copy.id;
        await tx.insert(schema.barcodes).values({ code, format }).onConflictDoUpdate({ target: schema.barcodes.code, set: { format } });
        if (titleIds.length > 0) {
            await tx
                .insert(schema.barcodeTitles)
                .values(titleIds.map((id) => ({ code, titleId: id })))
                .onConflictDoNothing();
            await tx
                .update(schema.barcodes)
                .set({ confirmedByCount: sql`${schema.barcodes.confirmedByCount} + 1` })
                .where(eq(schema.barcodes.code, code));
        }
        return copy.id;
    });
    revalidatePath("/", "layout");
    return { ok: true, name, copyId };
}
