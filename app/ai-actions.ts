"use server";
// app/ai-actions.ts — questions a title page puts to the AI server: a game's
// rules, and where a show's story stands.
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { aiConfigured, askModel } from "@/lib/ai";
import { requireUser } from "@/lib/auth";
import { seasonWithEpisodes } from "@/lib/catalog";
import { getTitle, showPosition, titleSeasons } from "@/lib/queries";
import { readJson } from "@/lib/read-json";
import { readRecap, RECAP_FORMAT, RECAP_PROMPT, storySoFar, type Recap } from "@/lib/recap";
import { askRules, rulebooksOf } from "@/lib/rulebooks";
import { readPages, RULES_LENGTH, type RulesAnswer } from "@/lib/rules";
import { removeWithUndo } from "@/lib/undo";

const NOT_ANSWERING = "The AI server is not answering just now. Try again in a minute.";
const MOST_BOOKS = 6;

/** Saves the words of a rulebook. The browser has read them out of the PDF, which stays on the phone. */
export async function addRulebook(titleId: string, name: string, pages: string[]): Promise<{ error: string } | null> {
    const user = await requireUser();
    const title = await getTitle(String(titleId));
    if (!title || title.kind !== "board_game") return { error: "That game is not here any more." };
    const clean = readPages(pages);
    if (!clean) return { error: "No text could be read from that PDF. It may be a scan, which is a picture of each page. The publisher's own PDF usually works." };
    if ((await rulebooksOf(user, title.id)).length >= MOST_BOOKS) return { error: `A game can have ${MOST_BOOKS} rulebooks. Remove one first.` };
    await db.insert(schema.rulebooks).values({ householdId: user.householdId, titleId: title.id, name: String(name ?? "").trim().replace(/\.pdf$/i, "").slice(0, 120) || "Rulebook", pages: clean, addedBy: user.id });
    revalidatePath("/", "layout");
    return null;
}

export async function removeRulebook(form: FormData) {
    const user = await requireUser();
    const id = String(form.get("rulebookId") ?? "");
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return;
    await removeWithUndo(user, "rulebook", id, "the rulebook");
    revalidatePath("/", "layout");
}

export async function askRulebook(titleId: string, question: string): Promise<RulesAnswer | { error: string }> {
    const user = await requireUser();
    const title = await getTitle(String(titleId));
    const asked = String(question ?? "").trim().slice(0, RULES_LENGTH);
    if (!title || !asked || !aiConfigured()) return { error: "Type a question about the rules." };
    try {
        return (await askRules(user, title.id, asked)) ?? { error: "That could not be answered. Try asking it another way." };
    } catch (error) {
        console.error("The rules question failed:", error);
        return { error: NOT_ANSWERING };
    }
}

/** The story of a show up to the last episode the person watched, and nothing after it. */
export async function recapShow(titleId: string): Promise<Recap | { error: string }> {
    const user = await requireUser();
    const title = await getTitle(String(titleId));
    if (!title || title.kind !== "tv" || !aiConfigured()) return { error: "There is nothing to recap." };
    const { season, episode } = await showPosition(user, title.id);
    if (!season || !episode) return { error: "Say which episode you watched last, and try again." };
    try {
        // This season and the one before, episode by episode. Older ones by their own description.
        const recent = new Map((await Promise.all([season - 1, season].filter((n) => n >= 1).map((n) => seasonWithEpisodes(title, n)))).flatMap((s) => (s ? [[s.number, s] as const] : [])));
        const story = storySoFar((await titleSeasons(title.id)).map((s) => ({ number: s.number, overview: s.overview, episodes: recent.get(s.number)?.episodes ?? [] })), { season, episode });
        if (!story) return { error: "TMDB has no descriptions of the episodes you have watched, so there is nothing to go by." };
        return readRecap(readJson(await askModel(RECAP_PROMPT, story, { format: RECAP_FORMAT, maxTokens: 700, temperature: 0.2 }))) ?? { error: "The AI server's answer made no sense. Try again." };
    } catch (error) {
        console.error("The recap failed:", error);
        return { error: NOT_ANSWERING };
    }
}
