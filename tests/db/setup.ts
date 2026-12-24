// tests/db/setup.ts — a database of its own for one test file, and people in it.
//
// Import `database` first and the code under test inside it: db/index.ts reads
// DATABASE_URL when it is loaded. TEST_DATABASE_URL names a Postgres where the
// tests may create and drop databases; without it they are skipped.
import { randomBytes } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

export const skip = process.env.TEST_DATABASE_URL ? false : "TEST_DATABASE_URL is not set";

/** Creates an empty database with every migration applied, and a way to drop it again. */
export async function database() {
    const server = process.env.TEST_DATABASE_URL!;
    const name = `ml_test_${randomBytes(6).toString("hex")}`;
    const url = new URL(server);
    url.pathname = `/${name}`;

    const run = async (statement: string) => {
        const client = new Client({ connectionString: server });
        await client.connect();
        await client.query(statement);
        await client.end();
    };
    await run(`create database ${name}`);
    const client = new Client({ connectionString: url.href });
    await client.connect();
    await migrate(drizzle(client), { migrationsFolder: "db/migrations" });
    await client.end();

    process.env.DATABASE_URL = url.href;
    const { db, schema } = await import("../../db");
    const drop = async () => {
        await db.$client.end();
        await run(`drop database ${name} with (force)`);
    };
    return { db, schema, drop };
}

export type TestDb = Awaited<ReturnType<typeof database>>;
type Db = Pick<TestDb, "db" | "schema">;

/** Alex and Sam share a home. Robin is Alex's friend and Kit has only asked to be; each lives alone. */
export async function people({ db, schema }: Db) {
    const homes = await db.insert(schema.households).values([{ name: "Home" }, { name: "Robin's" }, { name: "Kit's" }]).returning();
    const person = (name: string, home: number) => ({ householdId: homes[home].id, name, email: `${name.toLowerCase()}@example.com` });
    const [alex, sam, robin, kit] = await db.insert(schema.users).values([person("Alex", 0), person("Sam", 0), person("Robin", 1), person("Kit", 2)]).returning();
    await db.insert(schema.friendships).values([
        { userId: alex.id, friendId: robin.id, status: "accepted" },
        { userId: kit.id, friendId: alex.id },
    ]);
    return { alex, sam, robin, kit };
}

let made = 0;
export async function aTitle({ db, schema }: Db, values: Partial<typeof schema.titles.$inferInsert> = {}) {
    const [title] = await db.insert(schema.titles).values({ kind: "movie", source: "tmdb", sourceId: String(++made), name: `Title ${made}`, ...values }).returning();
    return title;
}
