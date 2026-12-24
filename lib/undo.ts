// lib/undo.ts — taking things out of the library in a way that can be undone.
//
// What is removed is really deleted, so no other query has to know about it. The
// rows go into one `removals` row first, as Postgres writes them in JSON, and
// Undo puts the same rows back. A removal is kept for a day.
import "server-only";
import { and, desc, eq, gt, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { CurrentUser } from "./auth";

type Viewer = Pick<CurrentUser, "id" | "householdId">;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** What can be removed, each with who may remove it. Rows that go with it are listed after it. */
const KINDS = {
    entry: { table: "entries", owner: "user_id" },
    copy: { table: "copies", owner: "household_id" },
    photo: { table: "photos", owner: "household_id" },
    play: { table: "plays", owner: "household_id" },
    thing: { table: "things", owner: "household_id" },
    rulebook: { table: "rulebooks", owner: "household_id" },
} as const;
export type RemovalKind = keyof typeof KINDS;

const OFFERED_FOR = "10 minutes";
const KEPT_FOR = "1 day";

/** Deletes one row of the viewer's, or their household's, and remembers it. Someone else's id does nothing. */
export async function removeWithUndo(viewer: Viewer, kind: RemovalKind, id: string, name: string): Promise<void> {
    const { table, owner } = KINDS[kind];
    const mine = owner === "user_id" ? viewer.id : viewer.householdId;
    await db.transaction(async (tx) => {
        await tx.delete(schema.removals).where(lt(schema.removals.removedAt, sql`now() - ${KEPT_FOR}::interval`));
        const rows = await take(tx, table, sql`id = ${id} and ${sql.identifier(owner)} = ${mine}`);
        if (rows.length === 0) return;
        // Photos go with what they are of, and films with the box they came in, so they are read first.
        await tx.insert(schema.removals).values({ userId: viewer.id, name: name.slice(0, 300), rows });
        if (table === "copies") await tx.execute(sql`delete from copies where box_set_id = ${id} and household_id = ${mine}`);
        await tx.execute(sql`delete from ${sql.identifier(table)} where id = ${id} and ${sql.identifier(owner)} = ${mine}`);
    });
}

async function take(tx: Tx, table: string, where: ReturnType<typeof sql>): Promise<schema.RemovedRow[]> {
    const { rows } = await tx.execute<{ row: Record<string, unknown> }>(sql`select to_jsonb(t) as row from ${sql.identifier(table)} t where ${where} for update`);
    const taken = rows.map(({ row }) => ({ table, row }));
    if (table !== "copies" && table !== "things") return taken;
    for (const { row } of [...taken]) {
        const id = String(row.id);
        if (table === "things") taken.push(...(await take(tx, "photos", sql`thing_id = ${id}`)));
        else taken.push(...(await take(tx, "photos", sql`copy_id = ${id}`)), ...(await take(tx, "copies", sql`box_set_id = ${id}`)));
    }
    return taken;
}

/** The viewer's latest removal, while Undo is offered for it. */
export async function lastRemoval(viewer: Viewer): Promise<{ id: string; name: string } | null> {
    const [last] = await db
        .select({ id: schema.removals.id, name: schema.removals.name })
        .from(schema.removals)
        .where(and(eq(schema.removals.userId, viewer.id), gt(schema.removals.removedAt, sql`now() - ${OFFERED_FOR}::interval`)))
        .orderBy(desc(schema.removals.removedAt))
        .limit(1);
    return last ?? null;
}

/** Puts a removal back. Anything added again since then is left as it is now. */
export async function undoRemoval(viewer: Viewer, removalId: string): Promise<void> {
    await db.transaction(async (tx) => {
        const [removal] = await tx
            .delete(schema.removals)
            .where(and(eq(schema.removals.id, removalId), eq(schema.removals.userId, viewer.id)))
            .returning({ rows: schema.removals.rows });
        const tables = new Set<string>(Object.values(KINDS).map((k) => k.table));
        for (const { table, row } of removal?.rows ?? []) {
            if (!tables.has(table)) continue;
            const t = sql.identifier(table);
            await tx.execute(sql`insert into ${t} select * from jsonb_populate_record(null::${t}, ${JSON.stringify(row)}::jsonb) on conflict do nothing`);
        }
    });
}

export async function forgetRemoval(viewer: Viewer, removalId: string): Promise<void> {
    await db.delete(schema.removals).where(and(eq(schema.removals.id, removalId), eq(schema.removals.userId, viewer.id)));
}
