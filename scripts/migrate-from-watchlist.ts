// scripts/migrate-from-watchlist.ts
//
// Dry run of the Watchlist -> Media Library migration. Reads data/export/
// (written by `npm run export:appwrite`), reports what would be created, and
// writes nothing.
//
//   npm run migrate:dry-run
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { transform, verify, type MigrationConfig } from "../migration/transform";

const dir = join(process.cwd(), "data", "export");
const read = (name: string) => {
    const file = join(dir, `${name}.json`);
    if (!existsSync(file)) throw new Error(`Missing ${file}. Run "npm run export:appwrite" first.`);
    return JSON.parse(readFileSync(file, "utf8"));
};

/** HOUSEHOLDS=Name=email,email;Name=email,email */
function parseHouseholds(raw: string | undefined): MigrationConfig["households"] {
    return (raw ?? "")
        .split(";")
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
            const [name, emails = ""] = part.split("=");
            return { name: name.trim(), emails: emails.split(",").map((e) => e.trim()).filter(Boolean) };
        });
}

const config: MigrationConfig = {
    households: parseHouseholds(process.env.HOUSEHOLDS),
    adminEmails: (process.env.ADMIN_EMAILS ?? "").split(",").map((e) => e.trim()).filter(Boolean),
};

const result = transform(
    { users: read("users"), watchlist: read("watchlist"), ratings: read("ratings") },
    config,
);
const { report } = result;

const count = <T>(rows: T[], key: (row: T) => string) =>
    rows.reduce<Record<string, number>>((acc, row) => ((acc[key(row)] = (acc[key(row)] ?? 0) + 1), acc), {});

console.log(`Export taken ${read("meta").exportedAt}\n`);
console.log("Would create");
console.log(`  households  ${result.households.length}  (${result.households.filter((h) => result.users.filter((u) => u.householdKey === h.key).length > 1).length} shared)`);
console.log(`  users       ${result.users.length}  (${result.users.filter((u) => u.role === "admin").length} admin, ${result.users.filter((u) => u.canRequestPlex).length} can request Plex)`);
console.log(`  titles      ${result.titles.length} `, count(result.titles, (t) => t.kind));
console.log(`  entries     ${result.entries.length} `, count(result.entries, (e) => e.status ?? "no status"));
console.log(`  copies      ${result.copies.length} `, count(result.copies, (c) => c.format));
console.log(`  requests    ${result.requests.length}`);
console.log(`  services    ${result.services.length}`);

console.log("\nHow the old items were handled");
console.log(`  old items                         ${report.oldItems}`);
console.log(`  duplicates merged                 ${report.duplicatesMerged}`);
console.log(`  Steam imports left without status ${report.steamGamesLeftWithoutStatus}`);
console.log(`  no status, treated as queued      ${report.statusDefaultedToQueued}`);
console.log(`  ratings folded into entries       ${report.ratingsFolded}  (${report.ratingsWithoutEntry} had no matching entry)`);
console.log(`  skipped                           ${report.skipped.length}`);
for (const s of report.skipped) console.log(`    - ${s.title} (${s.id}): ${s.reason}`);

console.log("\nPer user (old items -> entries, merged)");
for (const u of [...report.perUser].sort((a, b) => b.oldItems - a.oldItems)) {
    const user = result.users.find((x) => x.legacyId === u.legacyId)!;
    console.log(`  ${user.name.padEnd(24)} ${String(u.oldItems).padStart(4)} -> ${String(u.entries).padStart(4)}, ${u.merged} merged`);
}

console.log("\nKept from the old data");
console.log(`  rated ${result.entries.filter((e) => e.rating != null).length}, reviewed ${result.entries.filter((e) => e.review).length}, favourites ${result.entries.filter((e) => e.isFavorite).length}`);
console.log(`  titles without a poster ${result.titles.filter((t) => !t.posterUrl).length}, without a release date ${result.titles.filter((t) => !t.releaseDate).length}`);

const problems = verify(result);
console.log(problems.length ? `\nPROBLEMS (${problems.length})` : "\nAll checks passed. Nothing was written.");
for (const p of problems) console.log(`  ! ${p}`);
process.exit(problems.length ? 1 : 0);
