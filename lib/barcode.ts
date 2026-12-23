// lib/barcode.ts — reading what a barcode lookup service says about a product.
// Pure functions, safe to import anywhere.

export type Format = "bluray_4k" | "bluray" | "dvd" | "game_disc" | "game_cartridge" | "board_game";
export type KindHint = "screen" | "video_game" | "board_game";

/**
 * The code in one canonical form: digits only, with a 12-digit UPC-A written
 * as the 13-digit EAN it is equal to. Null for anything that is not a retail
 * barcode.
 */
export function normalizeBarcode(raw: string): string | null {
    const digits = raw.replace(/[\s-]/g, "");
    if (!/^\d+$/.test(digits)) return null;
    if (digits.length === 12) return `0${digits}`;
    if (digits.length === 8 || digits.length === 13 || digits.length === 14) return digits;
    return null;
}

const GAME_PLATFORMS: [RegExp, Format][] = [
    [/\bnintendo switch\b|\bswitch 2\b/i, "game_cartridge"],
    [/\b3ds\b|\bgame ?boy\b/i, "game_cartridge"],
    [/\b(playstation|ps[2-5])\b/i, "game_disc"],
    [/\bxbox\b/i, "game_disc"],
    [/\bwii ?u?\b|\bgamecube\b/i, "game_disc"],
];

const CONSOLES: [RegExp, string][] = [
    [/\b(playstation ?5|ps5)\b/i, "PS5"],
    [/\b(playstation ?4|ps4)\b/i, "PS4"],
    [/\bxbox series\b/i, "Xbox Series X"],
    [/\bxbox one\b/i, "Xbox One"],
    [/\bswitch 2\b/i, "Switch 2"],
    [/\bnintendo switch\b/i, "Switch"],
];

/** The console a product name mentions, in the words of PLATFORMS_BY_FORMAT. The newest wins when it names two. */
export const readConsole = (rawTitle: string): string | null => CONSOLES.find(([re]) => re.test(rawTitle))?.[1] ?? null;

const BOARD_GAME = /\b(board ?game|card game|tabletop|expansion|\d+\s*-\s*\d+\s*players?|ages \d+\+)\b/i;

const PUBLISHERS =
    /\b(stonemaier( games)?|ravensburger|hasbro( gaming)?|mattel( games)?|asmodee|z-?man( games)?|days of wonder|fantasy flight( games)?|catan studios?|cmon|rio grande( games)?|czech games edition|gamewright|renegade( game studios)?|alderac( entertainment group)?|iello|space cowboys|repos production|next move( games)?|plan b games|pandasaurus( games)?|leder games|cephalofair( games)?|north star games|usaopoly|the op( games)?|spin master( games)?|buffalo games|parker brothers|milton bradley|lookout games|thames (&|and) kosmos|kosmos|floodgate games|bezier games|gamelyn games|flatout games|greater than games|roxley|restoration games)\b/gi;
const SALES_TALK = /\b(ages? \d+( ?\+| (and|&) up)?|\d+ ?\+|(for )?\d+ ?(-|to) ?\d+ players?|\d+ players?|(for )?(adults?|kids|teens|families|family)( (and|&) (adults?|kids|teens|families|family))*|strategy|party|(board|card|dice) ?game|tabletop|new|sealed|(base|core) (game|set)|english( (edition|version))?|games?)\b/gi;

/** Whether the text is a board game publisher's name and nothing more. */
export const isPublisher = (text: string) => text.trim() !== "" && text.replace(PUBLISHERS, "").trim() === "";

const tidy = (text: string) =>
    text
        .replace(/[™®©]/g, "")
        .replace(/\s{2,}/g, " ")
        .replace(/^[\s,:&–-]+|[\s,:&–-]+$/g, "");

/**
 * What to search BoardGameGeek for, best guess first. Shops add the publisher
 * and a sales line to a game's name, and BoardGameGeek finds nothing unless
 * every word it is given is in the name.
 */
export function boardGameQueries(name: string): string[] {
    const whole = tidy(name);
    const plain = tidy(whole.replace(PUBLISHERS, " ").replace(SALES_TALK, " "));
    // "Wingspan - A Bird-Collection, Engine-Building Game": the name comes before the dash.
    // "Azul by Next Move" and "Horrified for Ages 10 & Up" end the same way.
    const first = tidy(plain.split(/\s[-–—|]\s|[:,|]|\s(?:by|for)(?:\s|$)/i)[0]);
    return [...new Set([whole, plain, first])].filter((q) => q.length >= 2);
}

/** What a lookup's product name and category suggest: what to search for, which kind of title, and the copy's format. */
export function readProduct(rawTitle: string, category = ""): { query: string; kind: KindHint; format: Format | null } {
    const text = `${rawTitle} ${category}`;
    let format: Format | null = null;
    let kind: KindHint = "screen";

    if (/\b4k\b|ultra ?hd|\buhd\b/i.test(text)) format = "bluray_4k";
    else if (/blu-?ray/i.test(text)) format = "bluray";
    else if (/\bdvd\b/i.test(text)) format = "dvd";

    const platform = GAME_PLATFORMS.find(([re]) => re.test(text));
    if (platform && !format) {
        kind = "video_game";
        format = platform[1];
    } else if (!format && (BOARD_GAME.test(text) || /games? ?> ?board|toys/i.test(category))) {
        kind = "board_game";
        format = "board_game";
    }

    const query = rawTitle
        // Bracketed packaging notes: (4K Ultra HD + Blu-ray + Digital), [DVD], (Steelbook)
        .replace(/[([{][^)\]}]*[)\]}]/g, " ")
        .replace(/\b(4k|ultra ?hd|uhd|blu-?ray|dvd|digital( copy| code)?|hd|widescreen|full ?screen|steelbook|combo pack|special edition|collector'?s edition|limited edition|2-?disc|\d+-?disc set|region \w+)\b/gi, " ")
        .replace(/\b(for )?(nintendo switch( 2)?|playstation ?\d?|ps[2-5]|xbox( series x\|?s?| one| 360)?|wii ?u?)\b/gi, " ")
        .replace(/\b(board ?game|card game)\b/gi, " ")
        .replace(/\s+[-–:|+]\s*$/g, "")
        .replace(/[+|]/g, " ")
        .replace(/\s{2,}/g, " ")
        .trim()
        .replace(/[-–:,]+$/, "")
        .trim();

    return { query: query || rawTitle.trim(), kind, format };
}
