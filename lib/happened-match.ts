// lib/happened-match.ts — reads what somebody says happened, and finds the
// titles it is about among the things they track and their household has.
import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { askModel } from "./ai";
import type { CurrentUser } from "./auth";
import { episodeReached, happenedPrompt, HAPPENED_FORMAT, readHappened, type Happening } from "./happened";
import { today, type Kind, type Status } from "./labels";
import type { EpisodeRef } from "./progress";
import { findTitles, firstName, getHousehold } from "./queries";
import { readJson } from "./read-json";

const CHOICES = 4;

export type Match = {
    id: string;
    kind: Kind;
    name: string;
    meta: string;
    posterUrl: string | null;
    status: Status | null;
    /** For a show: where the sentence says the person has got to. */
    reached: EpisodeRef | null;
};

// Pressing Save draws the page again, which should not ask the model again.
const KEPT_MS = 10 * 60 * 1000;
const kept = new Map<string, { at: number; events: Promise<Happening[]> }>();

function readSentence(user: CurrentUser, said: string, home: string[]): Promise<Happening[]> {
    for (const [key, { at }] of kept) if (Date.now() - at > KEPT_MS) kept.delete(key);
    const day = today();
    const key = `${user.id}:${day}:${said.toLowerCase()}`;
    const known = kept.get(key);
    if (known) return known.events;
    const events = askModel(happenedPrompt(firstName(user.name), home, day), said, { format: HAPPENED_FORMAT, maxTokens: 900, temperature: 0 }).then((answer) => {
        const read = readHappened(readJson(answer), day);
        if (!read) throw new Error("The AI server's reading of what happened made no sense");
        return read;
    });
    kept.set(key, { at: Date.now(), events });
    events.catch(() => kept.delete(key));
    return events;
}

/** Each thing that happened, with the titles it may be about, the likeliest first. */
export async function whatHappened(user: CurrentUser, said: string): Promise<{ event: Happening; matches: Match[] }[]> {
    const { members } = await getHousehold(user.householdId);
    const events = await readSentence(user, said, members.map((m) => firstName(m.name)));
    return Promise.all(events.map(async (event) => ({ event, matches: await matchesFor(user, event) })));
}

async function matchesFor(user: CurrentUser, event: Happening): Promise<Match[]> {
    let found = await findTitles(user, event.title, CHOICES, event.kind ? [event.kind] : undefined);
    // A sentence does not always make clear whether a name is the film, the show or the game.
    if (found.length === 0 && event.kind) found = await findTitles(user, event.title, CHOICES);
    if (found.length === 0) return [];
    const { titles: t, entries: e } = schema;
    const rows = await db
        .select({ id: t.id, kind: t.kind, details: t.details, status: e.status, season: e.season, episode: e.episode })
        .from(t)
        .leftJoin(e, and(eq(e.titleId, t.id), eq(e.userId, user.id)))
        .where(inArray(t.id, found.map((f) => f.id)));
    const byId = new Map(rows.map((r) => [r.id, r]));
    return found.map((f) => {
        const row = byId.get(f.id)!;
        return { id: f.id, kind: row.kind, name: f.name, meta: f.meta, posterUrl: f.posterUrl, status: row.status, reached: row.kind === "tv" ? episodeReached(event, row, row.details) : null };
    });
}
