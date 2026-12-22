// lib/game-names.ts — reading the names stores and people give games, and
// telling which IGDB game a name means. Pure functions, safe to import anywhere.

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

const CONSOLE_WORDS = String.raw`(?:playstation ?[45]|ps[45]|xbox series x ?[|/&]? ?s?|xbox one|xbox 360|xbox|nintendo switch(?: 2)?|switch(?: 2)?|pc|windows(?: 1[01])?)`;
const CONSOLE_LIST = String.raw`${CONSOLE_WORDS}(?:\s*(?:,|&|\+|/|and)\s*${CONSOLE_WORDS})*`;

/** The name without the consoles a store adds: "Stray PS4 & PS5", "Halo Infinite (Xbox One)". */
export function withoutConsoles(name: string): string {
    const cleaned = name
        .replace(new RegExp(String.raw`[([]\s*(?:for )?${CONSOLE_LIST}(?: (?:version|edition))?\s*[)\]]`, "gi"), " ")
        // "Switch" alone can be part of a name, so an unbracketed console needs a dash, a "for", or to be a PS4 or Xbox name.
        .replace(new RegExp(String.raw`\s+(?:[-–—:|]|for)\s*(?:for )?${CONSOLE_LIST}(?: (?:version|edition))?\s*$`, "i"), " ")
        .replace(/\s+(?:ps[45]|playstation ?[45]|xbox one|xbox series x ?[|/&]? ?s?)(?:\s*(?:,|&|\+|\/|and)\s*(?:ps[45]|playstation ?[45]|xbox one|xbox series x ?[|/&]? ?s?|pc|windows))*(?: (?:version|edition))?\s*$/i, " ")
        .replace(/\s{2,}/g, " ")
        .trim();
    return cleaned || name.trim();
}

/** What to look for when nothing has the full name: "Control Ultimate Edition" is Control. */
export function withoutEdition(name: string): string {
    const cleaned = name
        .replace(
            /\s*[-–—:,(]?\s*(?:the )?(?:(?:digital|deluxe|ultimate|premium|gold|silver|complete|definitive|legendary|standard|special|enhanced|collector['’]?s|launch|day one|cross-gen|game of the year|goty|director['’]?s cut)\s*)+(?:edition|bundle|version)?\)?\s*$/i,
            "",
        )
        .trim();
    return cleaned.length >= 2 ? cleaned : name.trim();
}

export type GameChoice = { sourceId: string; name: string; year: number | null; posterUrl: string | null; platforms: string[] };
/** The family of consoles a copy plays on, to tell two games of one name apart. */
export type Family = "playstation" | "xbox" | "switch" | "pc" | null;

const ON_FAMILY: Record<Exclude<Family, null>, RegExp> = {
    playstation: /^PlayStation [45]$/i,
    xbox: /xbox|windows/i,
    switch: /switch/i,
    pc: /windows|linux|mac/i,
};

/**
 * The one candidate a name certainly means, or null when a person should say.
 * It has to have the same name, not only be the search's first result: a
 * search for a game IGDB lacks returns other games. Of two games with one name
 * ("God of War"), the one that came out on this console wins; if both did,
 * nobody can tell from the name.
 */
export function sureMatch<T extends GameChoice>(name: string, candidates: T[], family: Family): T | null {
    const bare = withoutConsoles(name);
    for (const wanted of new Set([normalizeGameName(bare), normalizeGameName(withoutEdition(bare))])) {
        if (!wanted) continue;
        const same = candidates.filter((c) => normalizeGameName(c.name) === wanted);
        if (same.length === 0) continue;
        const here = family ? same.filter((c) => c.platforms.some((p) => ON_FAMILY[family].test(p))) : same;
        return here.length === 1 ? here[0] : null;
    }
    return null;
}

/** The console a line in brackets or after a dash names, in the words of PLATFORMS_BY_FORMAT. */
export function consoleNamed(line: string): string | null {
    const at = line.match(/[([]([^)\]]*)[)\]]\s*$/)?.[1] ?? line.match(/\s[-–—|]\s*([^-–—|]+)$/)?.[1];
    if (!at) return null;
    if (/\b(ps ?5|playstation ?5)\b/i.test(at)) return "PS5";
    if (/\b(ps ?4|playstation ?4)\b/i.test(at)) return "PS4";
    if (/\bxbox series\b|\bseries x\b/i.test(at)) return "Xbox Series X";
    if (/\bxbox one\b/i.test(at)) return "Xbox One";
    if (/\bswitch 2\b/i.test(at)) return "Switch 2";
    if (/^\s*(nintendo )?switch\s*$/i.test(at)) return "Switch";
    return null;
}

// Lines that come along when a page of orders is copied: prices, dates,
// order numbers, buttons, and subscriptions rather than games.
const NOISE = [
    /^[^a-z]*$/i, // no letters at all: prices, dates, card numbers
    /^(?:usd|us|cad|gbp|eur|aud)?\s*[$£€]\s*[\d.,]+/i,
    /^(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)?(?:day)?,?\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:,?\s+\d{4})?$/i,
    /^\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?(?:\s+\d{4})?$/i,
    /^(?:order|invoice|transaction)\s*(?:number|no\.?|#|id|date|details|history|total|placed)?\b\s*[:#]?\s*[\w-]*\d*$/i,
    /^(?:sub)?total\b/i,
    /^(?:tax|free|completed|refunded|cancell?ed|purchased|pre-?ordered|digital|game|games|add-?on|quantity|qty|status|sold by.*|billed to.*|paid with.*|payment.*|request (?:a )?refund|view (?:order|details|invoice).*|install|manage|see (?:more|details)|show (?:more|details)|load more|print|microsoft store|xbox)\s*:?\s*\d*$/i,
    /\b(?:game pass|xbox live gold|playstation plus|ps plus|microsoft 365|office 365|onedrive|gift card)\b/i,
    /\b(?:\d[\d,]*)\s*(?:v-?bucks|coins|points|credits|robux|fifa points)\b/i,
];

export type ListedGame = { name: string; console: string | null };

/** The name-like field of one entry in a file some tool exported. */
const nameIn = (o: Record<string, unknown>) => ["name", "title", "productName", "gameName", "productTitle", "titleName"].map((k) => o[k]).find((v): v is string => typeof v === "string" && v.trim() !== "");

function fromJson(value: unknown, out: string[], depth = 0): void {
    if (depth > 6 || value === null || typeof value !== "object") return;
    if (Array.isArray(value)) {
        for (const item of value) {
            if (typeof item === "string") out.push(item);
            else if (item && typeof item === "object" && !Array.isArray(item) && nameIn(item as Record<string, unknown>)) out.push(nameIn(item as Record<string, unknown>)!);
            else fromJson(item, out, depth + 1);
        }
        return;
    }
    for (const child of Object.values(value)) fromJson(child, out, depth + 1);
}

export const MAX_LIST = 1000;

/**
 * The games in a pasted list: one to a line, or JSON holding a list of things
 * with names. Prices, dates and the like are dropped, and a game named twice
 * for the same console counts once.
 */
export function readGameList(text: string): ListedGame[] {
    let lines: string[] = [];
    const trimmed = text.trim();
    if (/^[[{]/.test(trimmed)) {
        try {
            fromJson(JSON.parse(trimmed), lines);
        } catch {
            lines = [];
        }
    }
    if (lines.length === 0) lines = trimmed.split(/\r?\n/).map((line) => line.split("\t").find((cell) => cell.trim()) ?? "");

    const seen = new Set<string>();
    const out: ListedGame[] = [];
    for (const raw of lines) {
        const line = raw
            .replace(/^\s*(?:[-*•]\s+|\d{1,4}[.)]\s+)/, "")
            .replace(/\s+[$£€]\s?\d[\d.,]*\s*$/, "")
            .trim();
        // Names made only of digits exist ("1942"), but in a copied page they are far more often something else.
        if (line.length < 2 || line.length > 150 || NOISE.some((re) => re.test(line))) continue;
        const console = consoleNamed(line);
        const name = withoutConsoles(line);
        const key = `${normalizeGameName(name) || name}|${console ?? ""}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ name, console });
        if (out.length >= MAX_LIST) break;
    }
    return out;
}
