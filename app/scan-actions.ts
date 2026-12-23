"use server";
// app/scan-actions.ts — the scan screen's calls to the server. Unlike the
// form actions in app/actions.ts these return data to the scanner screen.
import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { aiConfigured } from "@/lib/ai";
import { requireUser } from "@/lib/auth";
import { isOneProduct, normalizeBarcode, type KindHint } from "@/lib/barcode";
import { candidatesFor, lookupBarcode, withOwned, type Candidate, type Candidates, type ScanResult } from "@/lib/barcode-lookup";
import { ensureTitle, parseTitleKey } from "@/lib/catalog";
import { lookupCover } from "@/lib/cover-lookup";
import { PHYSICAL_FORMATS, platformFor } from "@/lib/labels";
import { readPhoto } from "@/lib/photo";
import { getTitle } from "@/lib/queries";

export async function scanLookup(raw: string): Promise<ScanResult | { error: string }> {
    const user = await requireUser();
    const code = normalizeBarcode(String(raw ?? ""));
    if (!code) return { error: "That is not a barcode. Check the digits under the bars." };
    return lookupBarcode(user, code);
}

// The model reads one photo at a time, so nobody may queue up several.
const reading = new Set<string>();

/** Reads a photo of a cover, sent as a JPEG under "photo". */
export async function coverLookup(form: FormData): Promise<ScanResult | { error: string }> {
    const user = await requireUser();
    if (!aiConfigured()) return { error: "Reading covers is not set up here. Scan the barcode instead." };
    const jpeg = await readPhoto(form.get("photo"));
    if (!jpeg) return { error: "That photo could not be used. Try another." };
    if (reading.has(user.id)) return { error: "Still reading your last photo. Try again in a moment." };
    reading.add(user.id);
    try {
        return await lookupCover(user, jpeg);
    } finally {
        reading.delete(user.id);
    }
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
    /** For an unidentified copy, the name to show for it. */
    label?: string;
    /** The photo of its cover, a JPEG, to keep with the copy. */
    photo?: Blob | null;
};

export async function saveScan(input: SaveScan): Promise<{ ok: true; name: string } | { error: string }> {
    const user = await requireUser();
    const code = input.code ? normalizeBarcode(String(input.code)) : null;
    const format = String(input.format ?? "") as (typeof schema.copyFormat.enumValues)[number];
    if (input.code && !code) return { error: "That is not a barcode." };
    if (!schema.copyFormat.enumValues.includes(format)) return { error: "Choose a format." };
    const jpeg = input.photo ? await readPhoto(input.photo) : null;
    if (input.photo && !jpeg) return { error: "That photo could not be saved. Skip this one and take another." };

    let titleId: string | null = null;
    let name = String(input.label ?? "").trim().slice(0, 200);
    if (input.titleId) {
        const title = await getTitle(String(input.titleId));
        if (!title) return { error: "That title no longer exists." };
        titleId = title.id;
        name = title.name;
    } else if (input.candidate) {
        // Open Library cannot always tell a graphic novel from a book. The person holding it can.
        const isComic = input.candidate.source === "openlibrary" && format === "graphic_novel";
        const key = parseTitleKey(isComic ? "comic" : input.candidate.kind, input.candidate.source, input.candidate.sourceId);
        if (!key) return { error: "That match could not be used." };
        name = String(input.candidate.name ?? "").slice(0, 300) || "Untitled";
        titleId = await ensureTitle(key, name);
    } else if (!name) {
        return { error: "Give it a name so you can find it on the shelf." };
    }

    const remember = code !== null && isOneProduct(code, format);
    await db.transaction(async (tx) => {
        const [copy] = await tx.insert(schema.copies).values({
            householdId: user.householdId,
            titleId,
            label: titleId ? null : name,
            format,
            medium: PHYSICAL_FORMATS.has(format) ? "physical" : "digital",
            platform: platformFor(format, input.platform),
            edition: String(input.edition ?? "").trim().slice(0, 200) || null,
            barcode: remember ? code : null,
            addedBy: user.id,
        }).returning({ id: schema.copies.id });
        if (jpeg) await tx.insert(schema.photos).values({ householdId: user.householdId, copyId: copy.id, jpeg, takenBy: user.id });
        // Owning something puts it in the library, with no status until there is a plan for it.
        if (titleId) await tx.insert(schema.entries).values({ userId: user.id, titleId }).onConflictDoNothing();
        if (!code || !remember) return;
        await tx.insert(schema.barcodes).values({ code, format }).onConflictDoUpdate({ target: schema.barcodes.code, set: { format } });
        if (titleId) {
            await tx
                .insert(schema.barcodeTitles)
                .values({ code, titleId })
                .onConflictDoNothing();
            await tx
                .update(schema.barcodes)
                .set({ confirmedByCount: sql`${schema.barcodes.confirmedByCount} + 1` })
                .where(eq(schema.barcodes.code, code));
        }
    });
    revalidatePath("/", "layout");
    return { ok: true, name };
}
