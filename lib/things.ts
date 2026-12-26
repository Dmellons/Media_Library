// lib/things.ts — the household's things that are not titles, such as guitars.
import "server-only";
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { CurrentUser } from "./auth";
import { copyLabel } from "./labels";
import type { LegoSet } from "./lego";

type Viewer = Pick<CurrentUser, "id" | "householdId">;

// The table is named by hand: in a query on one table Drizzle leaves it out, and "id" would be the photo's.
const photoIds = sql<string[]>`coalesce((select array_agg(p.id::text order by p.created_at) from photos p where p.thing_id = things.id), '{}')`;

export type Thing = typeof schema.things.$inferSelect & { photoIds: string[]; /** What the list of sets says, for a Lego set. */ lego: LegoSet | null };

export async function allThings(viewer: Viewer): Promise<Thing[]> {
    const t = schema.things;
    const rows = await db.select({ thing: t, photoIds, lego: schema.legoSets }).from(t).leftJoin(schema.legoSets, eq(schema.legoSets.setNum, t.legoSetNum)).where(eq(t.householdId, viewer.householdId)).orderBy(asc(sql`lower(${t.category})`), asc(sql`lower(${t.name})`));
    return rows.map((r) => ({ ...r.thing, photoIds: r.photoIds, lego: r.lego }));
}

export async function getThing(viewer: Viewer, id: string): Promise<Thing | null> {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
    const t = schema.things;
    const [row] = await db.select({ thing: t, photoIds, lego: schema.legoSets }).from(t).leftJoin(schema.legoSets, eq(schema.legoSets.setNum, t.legoSetNum)).where(and(eq(t.id, id), eq(t.householdId, viewer.householdId))).limit(1);
    return row ? { ...row.thing, photoIds: row.photoIds, lego: row.lego } : null;
}

export type Lent = { href: string; name: string; what: string; to: string; at: string | null };

/** Everything of the household's that somebody else has, the longest away first. */
export async function lentOut(viewer: Viewer): Promise<Lent[]> {
    const { copies: c, titles, things: t } = schema;
    const [copies, things] = await Promise.all([
        db
            .select({ id: c.id, format: c.format, platform: c.platform, label: c.label, title: titles.name, to: c.lentTo, at: c.lentAt })
            .from(c)
            .leftJoin(titles, eq(titles.id, c.titleId))
            .where(and(eq(c.householdId, viewer.householdId), isNotNull(c.lentTo))),
        db.select({ id: t.id, name: t.name, category: t.category, to: t.lentTo, at: t.lentAt }).from(t).where(and(eq(t.householdId, viewer.householdId), isNotNull(t.lentTo))),
    ]);
    return [
        ...copies.map((r) => ({ href: `/shelf/copy/${r.id}`, name: r.title ?? r.label ?? "Unidentified", what: copyLabel(r), to: r.to!, at: r.at })),
        ...things.map((r) => ({ href: `/things/${r.id}`, name: r.name, what: r.category, to: r.to!, at: r.at })),
    ].sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
}

const COMMON = ["Guitar", "Bass", "Amplifier", "Pedal", "Keyboard", "Drum", "Microphone", "Camera", "Lens"];

/** Suggestions for what a new thing is: the household's own words first. */
export async function categoriesOf(viewer: Viewer): Promise<string[]> {
    const own = await db.selectDistinct({ category: schema.things.category }).from(schema.things).where(eq(schema.things.householdId, viewer.householdId));
    const words = own.map((r) => r.category);
    return [...words, ...COMMON.filter((c) => !words.some((w) => w.toLowerCase() === c.toLowerCase()))];
}
