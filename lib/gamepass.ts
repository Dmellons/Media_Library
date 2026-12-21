// lib/gamepass.ts — the Game Pass catalogue, from Microsoft's store.
//
// Microsoft publishes the "all games" lists the Game Pass apps use. They hold
// store product ids, which a second call turns into names. Neither endpoint is
// documented, so everything here fails soft: an unreachable or empty catalogue
// means "unknown", never "removed from Game Pass".
import "server-only";

export const GAME_PASS_TIERS = [
    { sourceId: "console", name: "Game Pass (Console)", sigl: "f6f1f99f-9b49-4ccd-b3bf-4d9767a77f5e" },
    { sourceId: "pc", name: "PC Game Pass", sigl: "fdd9e2a7-0fee-49f6-ad69-4354098401ff" },
] as const;

export type GamePassTier = (typeof GAME_PASS_TIERS)[number]["sourceId"];
/** Normalized game names, per tier. */
export type GamePassCatalogue = Record<GamePassTier, Set<string>>;

/** A catalogue smaller than this is treated as a failed fetch. */
const MIN_PLAUSIBLE = 50;
const CACHE_MS = 12 * 60 * 60 * 1000;

/** Store names carry platform and edition suffixes that IGDB names do not. */
export function normalizeGameName(name: string): string {
    return name
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[™®©]/g, "")
        .replace(/\((pc|windows|xbox[^)]*|game preview|console)\)/g, " ")
        .replace(/\b(for windows( 10)?|pc edition|xbox (one|series x\|s) edition|standard edition|game preview|windows edition)\b/g, " ")
        .replace(/&/g, " and ")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

async function productIds(sigl: string, market: string): Promise<string[]> {
    const res = await fetch(`https://catalog.gamepass.com/sigls/v2?id=${sigl}&language=en-us&market=${market}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`Game Pass list ${res.status}`);
    const data = (await res.json()) as { id?: unknown }[];
    // The first element is list metadata; real entries have a 12-character store id.
    return data.map((item) => item?.id).filter((id): id is string => typeof id === "string" && /^[0-9A-Za-z]{12}$/.test(id));
}

async function productNames(ids: string[], market: string): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 100) {
        const batch = ids.slice(i, i + 100);
        const res = await fetch(
            `https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${batch.join(",")}&market=${market}&languages=en-us&fieldsTemplate=Details`,
            { headers: { "MS-CV": "DGU1mcuYo0WMMp+F.1" }, cache: "no-store" },
        );
        if (!res.ok) throw new Error(`Microsoft catalogue ${res.status}`);
        const data = (await res.json()) as { Products?: { ProductId?: string; LocalizedProperties?: { ProductTitle?: string }[] }[] };
        for (const p of data.Products ?? []) {
            const title = p.LocalizedProperties?.[0]?.ProductTitle;
            if (p.ProductId && title) names.set(p.ProductId, title);
        }
    }
    return names;
}

const cache = new Map<string, { at: number; catalogue: GamePassCatalogue }>();

/**
 * The catalogue for a market (a two-letter region), or null when it could not
 * be read. Kept in memory for 12 hours.
 */
export async function gamePassCatalogue(market: string, { fresh = false } = {}): Promise<GamePassCatalogue | null> {
    if (!/^[A-Z]{2}$/.test(market)) return null;
    const hit = cache.get(market);
    if (hit && !fresh && Date.now() - hit.at < CACHE_MS) return hit.catalogue;
    try {
        const lists = await Promise.all(GAME_PASS_TIERS.map((tier) => productIds(tier.sigl, market)));
        const names = await productNames([...new Set(lists.flat())], market);
        const catalogue = { console: new Set<string>(), pc: new Set<string>() };
        GAME_PASS_TIERS.forEach((tier, i) => {
            for (const id of lists[i]) {
                const name = names.get(id);
                if (name) catalogue[tier.sourceId].add(normalizeGameName(name));
            }
        });
        if (catalogue.console.size + catalogue.pc.size < MIN_PLAUSIBLE) return null;
        cache.set(market, { at: Date.now(), catalogue });
        return catalogue;
    } catch (error) {
        console.error("Game Pass catalogue unavailable:", error);
        return null;
    }
}

/** The tiers that carry a game, by name. */
export function tiersFor(catalogue: GamePassCatalogue, gameName: string): GamePassTier[] {
    const name = normalizeGameName(gameName);
    return GAME_PASS_TIERS.map((t) => t.sourceId).filter((tier) => catalogue[tier].has(name));
}
