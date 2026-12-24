// lib/barcode.ts — reading what a barcode lookup service says about a product.
// Pure functions, safe to import anywhere.

export type Format = "bluray_4k" | "bluray" | "dvd" | "game_disc" | "game_cartridge" | "board_game" | "hardcover" | "paperback" | "ebook" | "audiobook" | "comic_issue" | "graphic_novel";
export type KindHint = "screen" | "video_game" | "board_game" | "book" | "comic";

const KIND_BY_FORMAT: Record<string, KindHint> = {
    board_game: "board_game",
    hardcover: "book",
    paperback: "book",
    ebook: "book",
    audiobook: "book",
    comic_issue: "comic",
    graphic_novel: "comic",
    bluray_4k: "screen",
    bluray: "screen",
    dvd: "screen",
    digital_other: "screen",
};
/** The kind of title that comes in a format. Every format not listed is a video game's. */
export const kindOfFormat = (format: string): KindHint => KIND_BY_FORMAT[format] ?? "video_game";

const checkDigit = (first12: string) => String((10 - ([...first12].reduce((sum, d, i) => sum + Number(d) * (i % 2 ? 3 : 1), 0) % 10)) % 10);

/** A book's barcode is its ISBN-13. 979-0 is sheet music. */
export const isIsbn = (code: string) => /^97(8|9(?!0))\d{10}$/.test(code);

/**
 * The code in one canonical form: digits only, with a 12-digit UPC-A written
 * as the 13-digit EAN it is equal to. Null for anything that is not a retail
 * barcode.
 *
 * A comic has five small digits beside its barcode. The twelve large ones are
 * the same for the whole series, so all seventeen are kept, the way Metron
 * writes them. On a book the five are only the price, and are dropped.
 */
export function normalizeBarcode(raw: string): string | null {
    const digits = raw.replace(/[\s-]/g, "");
    if (/^\d{9}[\dX]$/i.test(digits)) {
        // An ISBN-10, from inside an older book.
        const sum = [...digits.toUpperCase()].reduce((total, d, i) => total + (d === "X" ? 10 : Number(d)) * (10 - i), 0);
        const first12 = `978${digits.slice(0, 9)}`;
        return sum % 11 === 0 ? first12 + checkDigit(first12) : null;
    }
    if (!/^\d+$/.test(digits)) return null;
    if (digits.length === 12) return `0${digits}`;
    if (digits.length === 18 && isIsbn(digits.slice(0, 13))) return digits.slice(0, 13);
    if (digits.length === 18 && digits.startsWith("0")) return digits.slice(1);
    if (digits.length === 8 || digits.length === 13 || digits.length === 14 || digits.length === 17 || digits.length === 18) return digits;
    return null;
}

/** A normalized code as the barcode itself and, for a comic, the five digits beside it. */
export function splitBarcode(code: string): { main: string; extra: string | null } {
    if (code.length === 17) return { main: `0${code.slice(0, 12)}`, extra: code.slice(12) };
    if (code.length === 18) return { main: code.slice(0, 13), extra: code.slice(13) };
    return { main: code, extra: null };
}

/** True when two reads are of the same box. A camera may catch a comic's five small digits in one read and miss them in the next. */
export function sameBox(a: string, b: string): boolean {
    const [x, y] = [normalizeBarcode(a), normalizeBarcode(b)];
    if (!x || !y) return a === b;
    const [p, q] = [splitBarcode(x), splitBarcode(y)];
    return p.main === q.main && (p.extra === q.extra || !p.extra || !q.extra);
}

/**
 * True when a code belongs to one product. A comic's barcode without its five
 * digits is every issue of the series, so a match for it must not be remembered.
 */
export const isOneProduct = (code: string, format: string) => format !== "comic_issue" || splitBarcode(code).extra !== null || isIsbn(code);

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

const COMIC = /\bcomic( ?books?)?\b|\b(marvel|dc|image|dark horse|idw|boom|archie) comics\b|graphic novel|\bmanga\b/i;
const COLLECTED = /graphic novel|\bmanga\b|\bomnibus\b|\bvol(ume|\.)|paperback|hard ?cover|\btpb\b/i;
const BOOK = /\b(hard ?cover|paper ?back|mass market|audio ?book)\b/i;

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

const BOX = /\b(trilogy|quadrilogy|anthology|collection|box ?set|double feature|\d+[- ]?(film|movie)s?)\b/i;
/** Collections by a label, which say nothing about how many films are inside. */
const NOT_A_BOX = /\b(criterion|masters of cinema|platinum|signature|steelbook|vestron|studio|archive) collection\b/gi;

/** Whether a disc's product name reads like several films in one box. */
export const isBoxName = (rawTitle: string) => BOX.test(rawTitle.replace(NOT_A_BOX, ""));

/** The series in a box's name: "The Matrix 4-Film Collection" is "Matrix". */
export function boxSeries(query: string): string {
    const words = query
        .replace(new RegExp(BOX.source, "gi"), " ")
        .replace(/\b(complete|ultimate|original|definitive|movies?|films?|set|pack|\d+ ?-?)\b/gi, " ")
        .replace(/[^\p{L}\p{N}'&.-]+/gu, " ")
        .replace(/\s-+\s|^[\s-]+|[\s-]+$/g, " ")
        .replace(/\s{2,}/g, " ")
        .trim()
        .replace(/^the (?=\S)/i, "");
    return words || query.trim();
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
    } else if (!format && !/toys|games/i.test(category) && !BOARD_GAME.test(rawTitle) && (COMIC.test(text) || BOOK.test(rawTitle) || /\bbooks\b/i.test(category))) {
        kind = COMIC.test(text) ? "comic" : "book";
        if (kind === "comic") format = COLLECTED.test(rawTitle) ? "graphic_novel" : /#\s*\d/.test(rawTitle) ? "comic_issue" : null;
        else if (/audio ?book/i.test(rawTitle)) format = "audiobook";
        else if (/hard ?cover/i.test(rawTitle)) format = "hardcover";
        else if (/paper ?back|mass market/i.test(rawTitle)) format = "paperback";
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
        .replace(kind === "book" || kind === "comic" ? /\b(hard ?cover|(mass market |trade )?paper ?back|audio ?book|comic ?books?|graphic novel|(marvel|dc|image|dark horse|idw|boom|archie) comics)\b/gi : /$^/, " ")
        .replace(/\s+[-–:|+]\s*$/g, "")
        .replace(/[+|]/g, " ")
        .replace(/\s{2,}/g, " ")
        .trim()
        .replace(/[-–:,]+$/, "")
        .trim();

    return { query: query || rawTitle.trim(), kind, format };
}
