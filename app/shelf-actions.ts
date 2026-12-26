"use server";
// app/shelf-actions.ts — the details of what the household owns: copies, and
// things such as guitars.
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { aiConfigured, askModel } from "@/lib/ai";
import { requireUser } from "@/lib/auth";
import { today } from "@/lib/labels";
import { isLego } from "@/lib/lego";
import { readMoney, readOwned } from "@/lib/owned";
import { readPhoto } from "@/lib/photo";
import { getCopy } from "@/lib/queries";
import { readThing, THING_FORMAT, THING_PROMPT, type ThingReading } from "@/lib/thing-label";
import { getThing } from "@/lib/things";
import { removeWithUndo } from "@/lib/undo";

const text = (form: FormData, name: string, most: number) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim().slice(0, most) : "";
};

export async function saveCopyDetails(form: FormData) {
    const user = await requireUser();
    const copy = await getCopy(user, text(form, "copyId", 40));
    if (!copy) return;
    const label = text(form, "label", 200);
    await db
        .update(schema.copies)
        .set({ ...readOwned(form, today()), edition: text(form, "edition", 200) || null, ...(!copy.titleId && label && { label }) })
        .where(eq(schema.copies.id, copy.id));
    revalidatePath("/", "layout");
}

/** Says that a copy or a thing somebody borrowed is back. */
export async function markReturned(form: FormData) {
    const user = await requireUser();
    const [copy, thing] = await Promise.all([getCopy(user, text(form, "copyId", 40)), getThing(user, text(form, "thingId", 40))]);
    const back = { lentTo: null, lentAt: null };
    if (copy) await db.update(schema.copies).set(back).where(eq(schema.copies.id, copy.id));
    if (thing) await db.update(schema.things).set(back).where(eq(schema.things.id, thing.id));
    revalidatePath("/", "layout");
}

/** Adds a thing, or saves changes to one. Its photos follow one by one, because one request holds only so much. */
export async function saveThing(form: FormData): Promise<{ id: string } | { error: string }> {
    const user = await requireUser();
    const id = text(form, "thingId", 40);
    const category = text(form, "category", 40);
    const [make, model] = [text(form, "make", 80) || null, text(form, "model", 120) || null];
    const name = text(form, "name", 120) || [make, model].filter(Boolean).join(" ");
    if (!category) return { error: "Say what sort of thing it is." };
    if (!name) return { error: "Give it a name, or a make and model." };
    const year = Number(text(form, "year", 4));
    const values = {
        ...readOwned(form, today()),
        category,
        name,
        make,
        model,
        serial: text(form, "serial", 80) || null,
        year: Number.isInteger(year) && year >= 1000 && year <= new Date().getFullYear() + 1 ? year : null,
        value: readMoney(text(form, "value", 20)),
    };
    const t = schema.things;
    const [saved] = id
        ? await db.update(t).set({ ...values, updatedAt: new Date() }).where(and(eq(t.id, id), eq(t.householdId, user.householdId))).returning({ id: t.id })
        : await db.insert(t).values({ ...values, householdId: user.householdId, addedBy: user.id }).returning({ id: t.id });
    revalidatePath("/", "layout");
    return saved ?? { error: "It is no longer there." };
}

export async function removeThing(form: FormData) {
    const user = await requireUser();
    const thing = await getThing(user, text(form, "thingId", 40));
    if (thing) await removeWithUndo(user, "thing", thing.id, thing.name);
    revalidatePath("/", "layout");
    redirect(thing && isLego(thing) ? "/lego" : "/things");
}

const MOST_PHOTOS = 12;

/** Keeps a photo of a copy or a thing, sent as a JPEG under "photo". */
export async function addPhoto(form: FormData): Promise<{ ok: true } | { error: string }> {
    const user = await requireUser();
    const [copy, thing] = await Promise.all([getCopy(user, text(form, "copyId", 40)), getThing(user, text(form, "thingId", 40))]);
    const of = thing ?? copy;
    if (!of) return { error: "It is no longer there." };
    if (of.photoIds.length >= MOST_PHOTOS) return { error: `It has ${MOST_PHOTOS} photos already. Delete one first.` };
    const jpeg = await readPhoto(form.get("photo"));
    if (!jpeg) return { error: "That photo could not be used. Try another." };
    await db.insert(schema.photos).values({ householdId: user.householdId, ...(thing ? { thingId: thing.id } : { copyId: of.id }), jpeg, takenBy: user.id });
    revalidatePath("/", "layout");
    return { ok: true };
}

/** What the AI server reads on a photo of a thing or its label. The photo goes nowhere else. */
export async function readLabel(form: FormData): Promise<ThingReading | { error: string }> {
    await requireUser();
    if (!aiConfigured()) return { error: "Reading photos is not set up here." };
    const jpeg = await readPhoto(form.get("photo"));
    if (!jpeg) return { error: "That photo could not be used. Try another." };
    try {
        const reading = readThing(await askModel(THING_PROMPT, "What is this?", { jpeg, format: THING_FORMAT, maxTokens: 300, temperature: 0 }), new Date().getFullYear());
        return reading ?? { error: "Nothing could be read on that photo. Type it in, or try closer." };
    } catch (error) {
        console.error("Could not read a label:", error);
        return { error: "The AI server did not answer just now. Type it in instead." };
    }
}
