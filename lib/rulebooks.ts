// lib/rulebooks.ts — the household's rulebooks, and asking the AI server about them.
import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { askModel } from "./ai";
import type { CurrentUser } from "./auth";
import { readJson } from "./read-json";
import { pagesFor, readRulesAnswer, RULES_FORMAT, RULES_PROMPT, rulesQuestion, type RulesAnswer } from "./rules";

type Viewer = Pick<CurrentUser, "id" | "householdId">;
const { rulebooks } = schema;

export async function rulebooksOf(viewer: Viewer, titleId: string): Promise<{ id: string; name: string; pages: number }[]> {
    return db
        .select({ id: rulebooks.id, name: rulebooks.name, pages: sql<number>`jsonb_array_length(${rulebooks.pages})` })
        .from(rulebooks)
        .where(and(eq(rulebooks.householdId, viewer.householdId), eq(rulebooks.titleId, titleId)))
        .orderBy(asc(rulebooks.createdAt));
}

/** What the household's rulebooks for a game say about a question. Null when it has none, or the answer made no sense. */
export async function askRules(viewer: Viewer, titleId: string, question: string): Promise<RulesAnswer | null> {
    const books = await db.select().from(rulebooks).where(and(eq(rulebooks.householdId, viewer.householdId), eq(rulebooks.titleId, titleId))).orderBy(asc(rulebooks.createdAt));
    const pages = pagesFor(question, books.flatMap((b) => b.pages.map((text, i) => ({ rulebookId: b.id, book: b.name, page: i + 1, text }))));
    if (pages.length === 0) return null;
    return readRulesAnswer(readJson(await askModel(RULES_PROMPT, rulesQuestion(question, pages), { format: RULES_FORMAT, maxTokens: 700, temperature: 0 })), pages);
}
