"use server";
// app/suggestion-actions.ts — asking for suggestions and answering them. What a
// person answers here shapes the next batch (lib/suggest.ts).
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { aiConfigured } from "@/lib/ai";
import { requireUser } from "@/lib/auth";
import { ratingColumns } from "@/lib/friends";
import { askForSuggestions, makeSuggestions } from "@/lib/suggest";
import { ASK_LENGTH } from "@/lib/taste";

const text = (form: FormData, name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim() : "";
};

const refreshAll = () => revalidatePath("/", "layout");

type Feedback = (typeof schema.suggestionFeedback.enumValues)[number];

/** Records what the person said about a title, wherever it was suggested to them. False if it never was. */
async function answer(userId: string, titleId: string, feedback: Feedback): Promise<boolean> {
    if (!/^[0-9a-f-]{36}$/i.test(titleId)) return false;
    const rows = await db
        .update(schema.suggestions)
        .set({ feedback, feedbackAt: feedback === "none" ? null : new Date() })
        .where(and(eq(schema.suggestions.userId, userId), eq(schema.suggestions.titleId, titleId)))
        .returning({ id: schema.suggestions.id });
    return rows.length > 0;
}

/** "Add to queue". Something already in the library keeps the status it has. */
export async function queueSuggestion(form: FormData) {
    const user = await requireUser();
    const titleId = text(form, "titleId");
    if (!(await answer(user.id, titleId, "added"))) return;
    await db.insert(schema.entries).values({ userId: user.id, titleId, status: "queued" }).onConflictDoNothing();
    refreshAll();
}

/**
 * "Seen it", with a rating if they gave one. It goes in the library as finished,
 * with no finish date, because nobody said when.
 */
export async function seenSuggestion(form: FormData) {
    const user = await requireUser();
    const titleId = text(form, "titleId");
    const n = Number(text(form, "rating"));
    const rating = Number.isInteger(n) && n >= 1 && n <= 10 ? n : null;
    if (!(await answer(user.id, titleId, "seen_it"))) return;
    const columns = rating === null ? null : ratingColumns(user, rating);
    await db
        .insert(schema.entries)
        .values({ userId: user.id, titleId, status: "finished", ...columns?.insert, timesFinished: 1 })
        .onConflictDoUpdate({
            target: [schema.entries.userId, schema.entries.titleId],
            set: { status: "finished", ...columns?.update, timesFinished: sql`greatest(${schema.entries.timesFinished}, 1)`, updatedAt: new Date() },
        });
    refreshAll();
}

/** "Not for me", "More like this", and taking either back. */
export async function rateSuggestion(form: FormData) {
    const user = await requireUser();
    const feedback = text(form, "feedback");
    if (feedback !== "not_interested" && feedback !== "more_like_this" && feedback !== "none") return;
    await answer(user.id, text(form, "titleId"), feedback);
    refreshAll();
}

/** "Show me others": a new batch in place of the one on screen. */
export async function moreSuggestions() {
    const user = await requireUser();
    const outcome = await makeSuggestions(user).catch((error) => {
        console.error("Could not make suggestions:", error);
        return "unreachable" as const;
    });
    refreshAll();
    redirect(outcome === "saved" ? "/discover" : `/discover?more=${outcome === "unreachable" ? "unreachable" : "none"}`);
}

// The model answers one question at a time, so nobody may queue up several.
const asking = new Set<string>();

export async function askSuggestions(form: FormData) {
    const user = await requireUser();
    const prompt = text(form, "prompt").replace(/\s+/g, " ").slice(0, ASK_LENGTH);
    if (!prompt || !aiConfigured()) return;
    const back = (problem?: string) => `/discover?${new URLSearchParams({ asked: prompt, ...(problem ? { problem } : {}) })}`;
    if (asking.has(user.id)) redirect(back("busy"));

    asking.add(user.id);
    let problem: string | undefined;
    try {
        if ((await askForSuggestions(user, prompt)) === "nothing_new") problem = "nothing";
    } catch (error) {
        console.error("Could not answer a request for suggestions:", error);
        problem = "unreachable";
    } finally {
        asking.delete(user.id);
    }
    refreshAll();
    redirect(back(problem));
}
