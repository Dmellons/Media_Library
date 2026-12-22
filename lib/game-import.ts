// lib/game-import.ts — from "the games an account or a list has" to copies on
// the household's shelf. Finding only reads; nothing is saved until the person
// has looked the list over and pressed Add.
import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { CurrentUser } from "./auth";
import { ensureGames } from "./catalog";
import { normalizeGameName, sureMatch, withoutConsoles, withoutEdition, type Family, type GameChoice } from "./game-names";
import { gamesByIds, gamesBySteamApp, searchGames, type GameDetails } from "./igdb";
import { PHYSICAL_FORMATS, platformFor } from "./labels";
import type { OwnedGame } from "./stores";

export type ImportFormat = "steam" | "playstation" | "xbox" | "game_disc" | "game_cartridge";
export const IMPORT_FORMATS: readonly ImportFormat[] = ["steam", "playstation", "xbox", "game_disc", "game_cartridge"];

export type FoundGame = {
    /** What the store or the list called it. */
    name: string;
    note: string | null;
    subscription: boolean;
    format: ImportFormat;
    platform: string | null;
    /** The game it certainly is, or null when a person has to say. */
    match: GameChoice | null;
    choices: GameChoice[];
    /** False until the games have been searched for by name. */
    searched: boolean;
};

const choice = ({ sourceId, name, year, posterUrl, platforms }: GameDetails): GameChoice => ({ sourceId, name, year, posterUrl, platforms });

function familyOf(format: ImportFormat, platform: string | null): Family {
    if (format === "steam") return "pc";
    if (format === "playstation" || platform?.startsWith("PS")) return "playstation";
    if (format === "xbox" || platform?.startsWith("Xbox")) return "xbox";
    if (platform?.startsWith("Switch")) return "switch";
    return null;
}

/** One line for each game, with the Steam ones already matched by Steam's own ids. */
export async function startFinding(owned: (OwnedGame & { platform?: string | null })[], format: ImportFormat): Promise<FoundGame[]> {
    // A PS4 and a PS5 version are one game here, and a purchase counts over the same game from PS Plus.
    const unique = new Map<string, (typeof owned)[number]>();
    for (const g of owned) {
        const key = `${normalizeGameName(withoutConsoles(g.name)) || g.name}|${g.platform ?? ""}`;
        const had = unique.get(key);
        if (!had || (had.subscription && !g.subscription)) unique.set(key, g);
    }
    const games = [...unique.values()].sort((a, b) => a.name.localeCompare(b.name));

    const byApp = format === "steam" ? await gamesBySteamApp(games.flatMap((g) => g.storeId ?? [])) : new Map<string, string>();
    const ids = [...new Set(byApp.values())];
    const details = new Map<string, GameDetails>();
    for (let i = 0; i < ids.length; i += 100) for (const g of await gamesByIds(ids.slice(i, i + 100))) details.set(g.sourceId, g);

    return games.map((g) => {
        const known = details.get(byApp.get(g.storeId ?? "") ?? "");
        return {
            name: g.name,
            note: g.note,
            subscription: g.subscription,
            format,
            platform: g.platform ?? null,
            match: known ? choice(known) : null,
            choices: known ? [choice(known)] : [],
            searched: Boolean(known),
        };
    });
}

/** Searches IGDB for one listed game, trying the name without its edition when the full name finds nothing sure. */
export async function findByName(name: string, format: ImportFormat, platform: string | null): Promise<Pick<FoundGame, "match" | "choices">> {
    const family = familyOf(format, platform);
    const bare = withoutConsoles(name);
    let choices = (await searchGames(bare)).map(choice);
    let match = sureMatch(name, choices, family);
    const short = withoutEdition(bare);
    if (!match && short !== bare) {
        const more = (await searchGames(short)).map(choice);
        choices = [...choices, ...more.filter((m) => !choices.some((c) => c.sourceId === m.sourceId))];
        match = sureMatch(name, choices, family);
    }
    return { match, choices: choices.slice(0, 8) };
}

export type OwnedCopy = { sourceId: string | null; name: string; format: string; platform: string | null };

/** The household's game copies, so the list can say what is already there. */
export async function ownedGameCopies(user: Pick<CurrentUser, "householdId">): Promise<OwnedCopy[]> {
    const rows = await db
        .select({ source: schema.titles.source, sourceId: schema.titles.sourceId, name: schema.titles.name, format: schema.copies.format, platform: schema.copies.platform })
        .from(schema.copies)
        .innerJoin(schema.titles, eq(schema.titles.id, schema.copies.titleId))
        .where(and(eq(schema.copies.householdId, user.householdId), eq(schema.titles.kind, "video_game")));
    return rows.map(({ source, sourceId, ...r }) => ({ ...r, sourceId: source === "igdb" ? sourceId : null }));
}

export type ImportPick = { sourceId: string; format: ImportFormat; platform: string | null };

/**
 * Adds copies for the chosen games, and puts each in the person's library with
 * no status. A copy the household already has is left as it is, so running an
 * import again adds only what is new. Names come from IGDB, not the browser.
 */
export async function importGames(user: Pick<CurrentUser, "id" | "householdId">, picks: ImportPick[]): Promise<{ added: number; already: number; unknown: number }> {
    const details = await gamesByIds([...new Set(picks.map((p) => p.sourceId))]);
    const titleIds = await ensureGames(details);
    const key = (c: { titleId: string | null; format: string; platform: string | null }) => `${c.titleId}|${c.format}|${c.platform ?? ""}`;

    return db.transaction(async (tx) => {
        // Two people, or two tabs, importing at once must not both add a game.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${user.householdId}))`);
        const wanted = new Map<string, typeof schema.copies.$inferInsert>();
        let unknown = 0;
        for (const p of picks) {
            const titleId = titleIds.get(p.sourceId);
            if (!titleId) {
                unknown++;
                continue;
            }
            const platform = platformFor(p.format, p.platform);
            wanted.set(key({ titleId, format: p.format, platform }), {
                householdId: user.householdId,
                titleId,
                format: p.format,
                platform,
                medium: PHYSICAL_FORMATS.has(p.format) ? "physical" : "digital",
                addedBy: user.id,
            });
        }
        if (wanted.size === 0) return { added: 0, already: 0, unknown };
        const ids = [...new Set([...wanted.values()].map((c) => c.titleId!))];
        const have = await tx
            .select({ titleId: schema.copies.titleId, format: schema.copies.format, platform: schema.copies.platform })
            .from(schema.copies)
            .where(and(eq(schema.copies.householdId, user.householdId), inArray(schema.copies.titleId, ids)));
        const total = wanted.size;
        for (const c of have) wanted.delete(key(c));
        if (wanted.size) await tx.insert(schema.copies).values([...wanted.values()]);
        await tx.insert(schema.entries).values(ids.map((titleId) => ({ userId: user.id, titleId }))).onConflictDoNothing();
        return { added: wanted.size, already: total - wanted.size, unknown };
    });
}
