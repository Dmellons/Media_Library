"use server";
// app/lego-actions.ts — finding a Lego set and adding it to the household's things.
import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { normalizeBarcode } from "@/lib/barcode";
import { boxNumber, LEGO, type LegoFound } from "@/lib/lego";
import { findLego } from "@/lib/lego-sets";
import { readPhoto } from "@/lib/photo";
import { getThing } from "@/lib/things";
import { removeWithUndo } from "@/lib/undo";

/** Sets by number or name. */
export async function legoSearch(text: string): Promise<LegoFound> {
    const user = await requireUser();
    return findLego(user, String(text ?? ""));
}

export type AddLego = {
    setNum: string;
    /** The photo of the box, a JPEG, to keep with it. */
    photo?: Blob | null;
    /** The barcode it was scanned by. */
    code?: string | null;
};

export async function addLego(input: AddLego): Promise<{ id: string; name: string } | { error: string }> {
    const user = await requireUser();
    const [set] = await db.select().from(schema.legoSets).where(eq(schema.legoSets.setNum, String(input.setNum ?? ""))).limit(1);
    if (!set) return { error: "That set could not be found. Look it up again." };
    const jpeg = input.photo ? await readPhoto(input.photo) : null;
    if (input.photo && !jpeg) return { error: "That photo could not be saved. Take another, or look the set up by its number." };
    const code = input.code ? normalizeBarcode(String(input.code)) : null;
    const id = await db.transaction(async (tx) => {
        const [thing] = await tx
            .insert(schema.things)
            .values({ householdId: user.householdId, category: LEGO, name: set.name, make: "LEGO", model: boxNumber(set.setNum), year: set.year, legoSetNum: set.setNum, addedBy: user.id })
            .returning({ id: schema.things.id });
        if (jpeg) await tx.insert(schema.photos).values({ householdId: user.householdId, thingId: thing.id, jpeg, takenBy: user.id });
        // A barcode the lookup service did not know says what it is from now on.
        if (code) await tx.update(schema.barcodes).set({ rawTitle: `LEGO ${set.name} ${boxNumber(set.setNum)}` }).where(and(eq(schema.barcodes.code, code), isNull(schema.barcodes.rawTitle)));
        return thing.id;
    });
    revalidatePath("/", "layout");
    return { id, name: set.name };
}

/** Takes back a set added a moment ago. */
export async function unaddLego(thingId: string): Promise<void> {
    const user = await requireUser();
    const thing = await getThing(user, String(thingId));
    if (thing?.legoSetNum) await removeWithUndo(user, "thing", thing.id, thing.name);
    revalidatePath("/", "layout");
}
