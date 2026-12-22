"use server";
// app/import-actions.ts — the game import screen's calls to the server. Like
// the scanner's, these return data to the screen. Long work is asked for in
// small pieces so the screen can show how far it has got.
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { findByName, importGames, IMPORT_FORMATS, ownedGameCopies, startFinding, type FoundGame, type ImportFormat, type ImportPick, type OwnedCopy } from "@/lib/game-import";
import { readGameList, type GameChoice } from "@/lib/game-names";
import { platformFor } from "@/lib/labels";
import { playstationGames, readNpsso, resolveSteamId, steamGames, StoreError } from "@/lib/stores";

export type Found = { games: FoundGame[]; owned: OwnedCopy[] } | { error: string };

const isFormat = (f: unknown): f is ImportFormat => IMPORT_FORMATS.includes(f as ImportFormat);

async function found(what: string, read: () => Promise<FoundGame[]>, user: { householdId: string }): Promise<Found> {
    try {
        const games = await read();
        return { games, owned: await ownedGameCopies(user) };
    } catch (error) {
        if (error instanceof StoreError) return { error: error.message };
        console.error(`${what} import failed:`, error);
        return { error: `${what} could not be read just now. Try again in a minute.` };
    }
}

export async function findSteam(profile: string): Promise<Found> {
    const user = await requireUser();
    return found(
        "Steam",
        async () => {
            const steamId = await resolveSteamId(String(profile ?? "").slice(0, 200));
            const games = await startFinding(await steamGames(steamId), "steam");
            await db.update(schema.users).set({ steamId }).where(eq(schema.users.id, user.id));
            return games;
        },
        user,
    );
}

/** The code signs in to a PlayStation account. It is used here and forgotten: never stored, never logged. */
export async function findPlayStation(code: string): Promise<Found> {
    const user = await requireUser();
    const npsso = readNpsso(String(code ?? "").slice(0, 1000));
    if (!npsso) return { error: "That does not look like the code. It is about 64 letters and numbers, after “npsso”." };
    return found("PlayStation", async () => startFinding(await playstationGames(npsso), "playstation"), user);
}

/** A pasted list. A line that names its console goes by that; the rest use `platform`. */
export async function findListed(text: string, format: string, platform: string | null): Promise<Found> {
    const user = await requireUser();
    if (!isFormat(format)) return { error: "Choose what these games are." };
    const listed = readGameList(String(text ?? "").slice(0, 400_000));
    if (listed.length === 0) return { error: "No game names were found in that. Put one game on each line." };
    const physical = format === "game_disc" || format === "game_cartridge";
    return found(
        "The list",
        async () => {
            const groups = new Map<ImportFormat, { name: string; platform: string | null }[]>();
            for (const g of listed) {
                const on = physical ? (g.console ?? platform) : null;
                const f: ImportFormat = physical && on ? (on.startsWith("Switch") ? "game_cartridge" : "game_disc") : format;
                groups.set(f, [...(groups.get(f) ?? []), { name: g.name, platform: platformFor(f, on) }]);
            }
            const out: FoundGame[] = [];
            for (const [f, games] of groups) out.push(...(await startFinding(games.map((g) => ({ ...g, storeId: null, note: null, subscription: false })), f)));
            return out.sort((a, b) => a.name.localeCompare(b.name));
        },
        user,
    );
}

export type NameToFind = { name: string; format: ImportFormat; platform: string | null };

/** Looks up to eight names up at IGDB. An answer is null when IGDB could not be asked. */
export async function matchNames(names: NameToFind[]): Promise<({ match: GameChoice | null; choices: GameChoice[] } | null)[]> {
    await requireUser();
    return Promise.all(
        names.slice(0, 8).map(async (n) => {
            const name = String(n?.name ?? "").trim().slice(0, 150);
            if (!name || !isFormat(n.format)) return { match: null, choices: [] };
            try {
                return await findByName(name, n.format, platformFor(n.format, n.platform));
            } catch (error) {
                console.error("Game search failed during an import:", error);
                return null;
            }
        }),
    );
}

export async function addGames(picks: ImportPick[]): Promise<{ added: number; already: number; unknown: number } | { error: string }> {
    const user = await requireUser();
    const clean = picks
        .slice(0, 100)
        .filter((p) => /^\d{1,12}$/.test(String(p?.sourceId)) && isFormat(p.format))
        .map((p) => ({ sourceId: String(p.sourceId), format: p.format, platform: platformFor(p.format, p.platform) }));
    try {
        const result = await importGames(user, clean);
        revalidatePath("/", "layout");
        return result;
    } catch (error) {
        console.error("Adding imported games failed:", error);
        return { error: "These could not be added just now. Press Add again: nothing is added twice." };
    }
}
