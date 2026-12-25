// lib/mood-labels.ts — has the AI server label titles by mood overnight, so that
// choosing by mood on Tonight waits for nobody.
import "server-only";
import { and, eq, isNotNull, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { aiConfigured, askModel } from "./ai";
import { MOOD_FORMAT, MOOD_PROMPT, MOOD_VERSION, moodQuestion, parseMoods } from "./moods";
import { readJson } from "./read-json";

/** About a second each, so a whole library takes one night. */
const MOST = 2000;
/** The server is off, or the model cannot do it: no use asking about the rest. */
const GIVE_UP_AFTER = 5;

/** Somebody tracks it or owns it, or it is on Plex. For a query on titles. */
export const heldBySomebody = sql`(exists (select 1 from ${schema.entries} e where e.title_id = ${schema.titles.id}) or exists (select 1 from ${schema.copies} c where c.title_id = ${schema.titles.id}) or exists (select 1 from ${schema.plexItems} p where p.title_id = ${schema.titles.id}))`;

let running = false;

/** Labels what people track, own or have on Plex and has no labels yet. Returns how many it labelled. */
export async function labelMoods(most = MOST): Promise<number> {
    if (!aiConfigured() || running) return 0;
    running = true;
    let done = 0;
    let failures = 0;
    try {
        const t = schema.titles;
        const waiting = await db
            .select({ id: t.id, kind: t.kind, name: t.name, year: t.year, genres: t.genres, overview: t.overview })
            .from(t)
            .where(and(
                isNotNull(t.overview),
                ne(t.overview, ""),
                sql`coalesce((${t.moods} ->> 'version')::int, 0) < ${MOOD_VERSION}`,
                heldBySomebody,
            ))
            // What somebody plans to watch is what Tonight shows, so it comes first.
            .orderBy(sql`exists (select 1 from ${schema.entries} e where e.title_id = ${t.id} and e.status = 'queued') desc`, t.createdAt)
            .limit(most);
        for (const title of waiting) {
            try {
                const labels = parseMoods(readJson(await askModel(MOOD_PROMPT, moodQuestion(title), { format: MOOD_FORMAT, maxTokens: 120, temperature: 0, background: true })));
                if (!labels) throw new Error("The answer held no moods");
                await db.update(t).set({ moods: labels }).where(eq(t.id, title.id));
                done++;
                failures = 0;
            } catch (error) {
                console.error(`Could not label title ${title.id}:`, error);
                if (++failures >= GIVE_UP_AFTER) break;
            }
        }
    } finally {
        running = false;
    }
    return done;
}
