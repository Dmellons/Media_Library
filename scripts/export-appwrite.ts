// scripts/export-appwrite.ts
//
// Takes a read-only snapshot of the old Watchlist's Appwrite data into
// data/export/. The migration reads only these files, so it can be re-run and
// never touches live data.
//
//   npm run export:appwrite
//
// Reads the Appwrite connection details from the old project's .env.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client, Databases, Query, Users, type Models } from "node-appwrite";

const required = (name: string): string => {
    const value = process.env[name];
    if (!value) throw new Error(`Missing ${name}. Run via "npm run export:appwrite".`);
    return value;
};

const client = new Client()
    .setEndpoint(required("NEXT_PUBLIC_APPWRITE_ENDPOINT_URL"))
    .setProject(required("NEXT_PUBLIC_APPWRITE_PROJECT_ID"))
    .setKey(required("APPWRITE_API_KEY"));
const databases = new Databases(client);
const users = new Users(client);

const DATABASE_ID = "watchlist";
const OUT = join(process.cwd(), "data", "export");

async function listAllDocuments(collectionId: string): Promise<unknown[]> {
    const out: Models.Document[] = [];
    let cursor: string | undefined;
    for (;;) {
        const page = await databases.listDocuments(DATABASE_ID, collectionId, [
            Query.limit(100),
            ...(cursor ? [Query.cursorAfter(cursor)] : []),
        ]);
        out.push(...page.documents);
        if (page.documents.length < 100) break;
        cursor = page.documents[page.documents.length - 1].$id;
    }
    return out;
}

async function listAllUsers(): Promise<unknown[]> {
    const out: Models.User<Models.Preferences>[] = [];
    let cursor: string | undefined;
    for (;;) {
        const page = await users.list([Query.limit(100), ...(cursor ? [Query.cursorAfter(cursor)] : [])]);
        out.push(...page.users);
        if (page.users.length < 100) break;
        cursor = page.users[page.users.length - 1].$id;
    }
    // Keep only what the migration needs; never password hashes or sessions.
    return out.map((u) => ({
        $id: u.$id,
        $createdAt: u.$createdAt,
        email: u.email,
        name: u.name,
        labels: u.labels ?? [],
        prefs: u.prefs ?? {},
        accessedAt: u.accessedAt,
    }));
}

const write = (name: string, rows: unknown[]) => {
    writeFileSync(join(OUT, `${name}.json`), JSON.stringify(rows, null, 2));
    console.log(`  ${name.padEnd(16)} ${rows.length}`);
};

async function main() {
    mkdirSync(OUT, { recursive: true });
    console.log(`Exporting to ${OUT}`);

    write("users", await listAllUsers());
    write("watchlist", await listAllDocuments(required("NEXT_PUBLIC_APPWRITE_WATCHLIST_COLLECTION_ID")));

    const optional: [string, string | undefined][] = [
        ["ratings", process.env.NEXT_PUBLIC_APPWRITE_RATINGS_COLLECTION_ID],
        ["physical_media", process.env.NEXT_PUBLIC_APPWRITE_PHYSICAL_MEDIA_COLLECTION_ID],
    ];
    for (const [name, id] of optional) write(name, id ? await listAllDocuments(id) : []);

    writeFileSync(join(OUT, "meta.json"), JSON.stringify({ exportedAt: new Date().toISOString() }, null, 2));
    console.log("Done. The Plex library is not exported; it is re-synced from Plex.");
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
