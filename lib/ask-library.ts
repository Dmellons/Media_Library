// lib/ask-library.ts — answers a question about what the household already has.
// lib/ask.ts holds the rules; this reads the library and talks to the AI server.
import "server-only";
import { and, eq, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { askModel } from "./ai";
import { describeFilter, filterFormat, filterPrompt, matching, PICK_FORMAT, PICK_PROMPT, pickLine, PICKS, readFilter, readPicks, type AskRow } from "./ask";
import type { CurrentUser } from "./auth";
import type { Status } from "./labels";
import { moodsOf } from "./moods";
import { availableNow, whereFor, type Where } from "./queries";
import { readJson } from "./read-json";

type Viewer = Pick<CurrentUser, "id" | "householdId">;

/** How many of the matches the model chooses from. */
const SHORTLIST = 30;

type LibraryRow = AskRow & { overview: string | null; posterUrl: string | null; where: Where };

/** What the viewer tracks, and what the household owns or has on Plex. */
async function wholeLibrary(viewer: Viewer): Promise<LibraryRow[]> {
    const { titles: t, entries: e, users: u, copies: c, plexItems: p } = schema;
    const [rows, others] = await Promise.all([
        db
            .select({
                id: t.id, kind: t.kind, name: t.name, year: t.year, genres: t.genres, overview: t.overview, posterUrl: t.posterUrl, runtimeMinutes: t.runtimeMinutes, details: t.details, labels: t.moods,
                status: e.status, rating: e.rating, isFavorite: sql<boolean>`coalesce(${e.isFavorite}, false)`, ownMoods: e.moods,
            })
            .from(t)
            .leftJoin(e, and(eq(e.titleId, t.id), eq(e.userId, viewer.id)))
            .where(sql`(${e.id} is not null
                or exists (select 1 from ${c} where ${c.titleId} = ${t.id} and ${c.householdId} = ${viewer.householdId})
                or exists (select 1 from ${p} where ${p.titleId} = ${t.id} and ${p.householdId} = ${viewer.householdId}))`),
        db
            .select({ titleId: e.titleId, status: e.status })
            .from(e)
            .innerJoin(u, eq(u.id, e.userId))
            .where(and(eq(u.householdId, viewer.householdId), ne(u.id, viewer.id))),
    ]);
    const byTitle = new Map<string, (Status | null)[]>();
    for (const o of others) byTitle.set(o.titleId, [...(byTitle.get(o.titleId) ?? []), o.status]);
    const where = await whereFor(viewer, rows.map((r) => r.id));
    return rows.map(({ labels, ownMoods, ...r }) => {
        const at = where.get(r.id) ?? { services: [], copies: [], onPlex: false };
        return { ...r, moods: moodsOf(ownMoods, labels), attention: labels?.attention ?? null, others: byTitle.get(r.id) ?? [], owned: at.copies.length > 0, ready: availableNow(at), where: at };
    });
}

export type Answer = {
    /** How the question was understood. */
    understood: string[];
    /** How many titles fit, before choosing among them. */
    fits: number;
    picks: { id: string; reason: string | null }[];
};

async function answer(viewer: Viewer, question: string): Promise<Answer> {
    const library = await wholeLibrary(viewer);
    const genres = [...new Set(library.flatMap((r) => r.genres))].sort();
    const filter = readFilter(readJson(await askModel(filterPrompt(genres, new Date().getFullYear()), question, { format: filterFormat(genres), maxTokens: 400, temperature: 0 })), genres);
    if (!filter) throw new Error("The AI server's reading of a question made no sense");

    const found = matching(library, filter);
    const understood = describeFilter(filter);
    const shortlist = found.slice(0, SHORTLIST);
    const asIs = shortlist.slice(0, PICKS).map((r) => ({ id: r.id, reason: null }));
    // An order that was asked for is the answer; one match needs no choosing.
    if (filter.sort !== "fit" || shortlist.length < 2) return { understood, fits: found.length, picks: asIs };
    try {
        const reply = await askModel(PICK_PROMPT, `They asked: ${question}\n\n${shortlist.map(pickLine).join("\n")}`, { format: PICK_FORMAT, maxTokens: 700, temperature: 0.3 });
        const picks = readPicks(readJson(reply), shortlist.length).map(({ at, reason }) => ({ id: shortlist[at].id, reason }));
        return { understood, fits: found.length, picks: picks.length > 0 ? picks : asIs };
    } catch (error) {
        console.error("Could not choose among the matches:", error);
        return { understood, fits: found.length, picks: asIs };
    }
}

// Going back to an answer, or reloading it, should not ask again.
const KEPT_MS = 10 * 60 * 1000;
const kept = new Map<string, { at: number; answer: Promise<Answer> }>();

export function askLibrary(viewer: Viewer, question: string): Promise<Answer> {
    for (const [key, { at }] of kept) if (Date.now() - at > KEPT_MS) kept.delete(key);
    const key = `${viewer.id}:${question.toLowerCase()}`;
    const known = kept.get(key);
    if (known) return known.answer;
    const asked = answer(viewer, question);
    kept.set(key, { at: Date.now(), answer: asked });
    asked.catch(() => kept.delete(key));
    return asked;
}

/** The picks as they are now: a status may have changed since the question was answered. */
export async function pickCards(viewer: Viewer, picks: Answer["picks"]) {
    if (picks.length === 0) return [];
    const { titles: t, entries: e } = schema;
    const ids = picks.map((p) => p.id);
    const [rows, where] = await Promise.all([
        db
            .select({ id: t.id, kind: t.kind, name: t.name, year: t.year, posterUrl: t.posterUrl, runtimeMinutes: t.runtimeMinutes, details: t.details, status: e.status })
            .from(t)
            .leftJoin(e, and(eq(e.titleId, t.id), eq(e.userId, viewer.id)))
            .where(sql`${t.id} in ${ids}`),
        whereFor(viewer, ids),
    ]);
    const byId = new Map(rows.map((r) => [r.id, r]));
    return picks.flatMap(({ id, reason }) => {
        const row = byId.get(id);
        return row ? [{ ...row, reason, where: where.get(id) ?? { services: [], copies: [], onPlex: false } }] : [];
    });
}
