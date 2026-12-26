// lib/lego.ts — reading Lego set numbers, boxes and Rebrickable's list of sets.
// Pure functions, safe to import anywhere.
import { plainWords } from "./find";
import { readJson } from "./read-json";

/** What a Lego set is filed under among the household's things. */
export const LEGO = "Lego";

export type LegoSet = {
    /** As Rebrickable writes it: "75192-1". The end tells apart sets that share a number. */
    setNum: string;
    name: string;
    year: number | null;
    /** From the widest down: "Star Wars › Ultimate Collector Series". */
    theme: string | null;
    pieces: number;
    imageUrl: string | null;
};
export type FoundSet = LegoSet & { /** How many of it the household has. */ owned: number };

/** What a box, a barcode or a search turned out to be. */
export type LegoFound = {
    /** What was read or typed, to search again from. */
    query: string;
    sets: FoundSet[];
    /** The first is plainly the one, so it can be chosen in advance. */
    clear: boolean;
    /** The list of sets could not be read, so `sets` says nothing. */
    failed: boolean;
};

/** The number as the box has it. "75192-1" is printed "75192"; a later variant keeps its end. */
export const boxNumber = (setNum: string) => setNum.replace(/-1$/, "");

/** A set's picture at a size of Rebrickable's own making. Its originals run to more than a megabyte. */
export const pictureAt = (url: string, size: "250x250p" | "500x500p" | "1000x800p") => (url.startsWith(PICTURES) ? `${url.replace(PICTURES, "https://cdn.rebrickable.com/media/thumbs/sets/")}/${size}.jpg` : url);
const PICTURES = "https://cdn.rebrickable.com/media/sets/";

/** "Star Wars" of "Star Wars › Ultimate Collector Series". */
export const mainTheme = (theme: string | null) => theme?.split(" › ")[0] ?? null;

export const piecesLabel = (pieces: number) => `${pieces.toLocaleString("en-US")} ${pieces === 1 ? "piece" : "pieces"}`;

export const isLego = (thing: { category: string; legoSetNum: string | null }) => thing.legoSetNum !== null || thing.category.trim().toLowerCase() === "lego";

/** A set number and nothing else, as somebody types it: "75192", "#75192-1", "LEGO 75192". */
export function readSetNumber(text: string): string | null {
    const number = text.trim().replace(/^(lego\b)?\s*(set\b)?\s*(number|no\.?)?\s*#?\s*/i, "");
    return /^\d{3,7}(-\d{1,2})?$/.test(number) ? number : null;
}

/** Every number in a product's name that may be the set's, leaving out how many pieces it has. */
export const numbersIn = (text: string): string[] => [
    ...new Set(
        text
            .replace(/\d[\d,.]*\s*-?\s*(pieces?|pcs?|pzs?|bricks)\b/gi, " ")
            .replace(/\d+,\d+/g, " ")
            .match(/(?<![\d.-])\d{4,7}(?![\d.])/g) ?? [],
    ),
];

/** The words to look for in the name and theme of a set. */
export const setWords = (text: string) => plainWords(text.slice(0, 100)).filter((w) => w !== "lego").slice(0, 8);

/** Whether a text names the set: at least half the words of its name are there. A number alone may be misread. */
export function namesSet(text: string, set: Pick<LegoSet, "name">): boolean {
    const said = new Set(plainWords(text));
    const words = plainWords(set.name).filter((w) => w.length > 2 || /\d/.test(w));
    return words.length > 0 && words.filter((w) => said.has(w)).length * 2 >= words.length;
}

/** Whether a barcode lookup's product is a Lego set, and not a Lego film, video game or book. */
export const isLegoProduct = (rawTitle: string, category: string, read: { kind: string; format: string | null }) =>
    /\blego\b/i.test(rawTitle) && (read.format === null || read.format === "board_game") && !["video_game", "book", "comic"].includes(read.kind) && !/video ?games?|dvd|movies|books/i.test(category);

// ---------------------------------------------------------------------------
// A photo of a box
// ---------------------------------------------------------------------------

export type BoxReading = { number: string | null; name: string; theme: string; pieces: number | null };

const text = { type: "string" };
export const LEGO_FORMAT = {
    name: "lego",
    schema: {
        type: "object",
        properties: { number: text, title: text, theme: text, pieces: { type: ["integer", "null"] } },
        required: ["number", "title", "theme", "pieces"],
        additionalProperties: false,
    },
};

export const LEGO_PROMPT = `You read a photo of a LEGO box, its instructions or the built set, for someone cataloguing their collection. The photo may be tilted, blurred or have glare.

number: the set number printed on the front, 4 to 7 digits such as "10497" or "75192", usually in a corner or beside the age. Copy it digit by digit. It is not the age ("18+") and not the number of pieces, which has "pcs", "pzs" or "pieces" beside it. If any digit is unclear, answer "".
title: the name of the set, such as "Galaxy Explorer". Leave out the word LEGO, the theme and the number. If no name is printed but you are sure which set it is, give its name.
theme: the theme on the box, such as "Icons", "Star Wars", "Technic" or "City", otherwise "".
pieces: the number of pieces, only if it is printed, otherwise null.
Leave anything you cannot tell as "". A blank is easy to fill in and a wrong one is easy to miss, so never guess.

Answer with JSON only: {"number": "", "title": "", "theme": "", "pieces": null}`;

/** What the model read on a box, or null when it told nothing. */
export function readBox(answer: string): BoxReading | null {
    const item = readJson(answer);
    if (!item) return null;
    const words = (key: string, most: number) => (typeof item[key] === "string" || typeof item[key] === "number" ? String(item[key]).replace(/\s+/g, " ").trim().slice(0, most) : "");
    const pieces = Number(words("pieces", 10).replace(/\D/g, ""));
    const reading = { number: readSetNumber(words("number", 20)), name: words("title", 100).replace(/^lego\s+/i, ""), theme: words("theme", 60), pieces: pieces > 0 ? pieces : null };
    return reading.number || reading.name ? reading : null;
}

/** Whether the scan screen's reading of a cover (lib/cover.ts) says it is a Lego box. */
export const saysLego = (answer: string) => /^lego\b/i.test(String(readJson(answer)?.type ?? "").trim());

/** Whether what else is on the box bears out that this is the set. A misread digit gives another set's number. */
export const bearsOut = (reading: BoxReading, set: Pick<LegoSet, "name" | "pieces">) => namesSet(reading.name, set) || (reading.pieces !== null && reading.pieces === set.pieces);

// ---------------------------------------------------------------------------
// Rebrickable's files
// ---------------------------------------------------------------------------

/** The rows of a CSV file, each by the names in its first line. */
export function readCsv(file: string): Record<string, string>[] {
    const rows: string[][] = [];
    let row: string[] = [];
    // A cell in quotes, with "" for a quote inside it, or a plain one; then what ends it.
    for (const [, quoted, plain, end] of file.replace(/^\uFEFF/, "").matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
        row.push(quoted === undefined ? plain : quoted.replace(/""/g, '"'));
        if (end === ",") continue;
        if (row.length > 1 || row[0]) rows.push(row);
        row = [];
    }
    const [names = [], ...rest] = rows;
    return rest.map((cells) => Object.fromEntries(names.map((name, i) => [name, cells[i] ?? ""])));
}

/** Every set in sets.csv, with its theme's name from themes.csv. */
export function readSets(setsCsv: string, themesCsv: string): LegoSet[] {
    const themes = new Map(readCsv(themesCsv).map((t) => [t.id, t]));
    const themeOf = (id: string): string | null => {
        const names: string[] = [];
        for (let t = themes.get(id); t && names.length < 5; t = themes.get(t.parent_id)) names.unshift(t.name);
        return names.join(" › ") || null;
    };
    const sets = new Map<string, LegoSet>();
    for (const s of readCsv(setsCsv)) {
        if (!s.set_num || !s.name) continue;
        sets.set(s.set_num, {
            setNum: s.set_num,
            name: s.name,
            year: Number(s.year) || null,
            theme: themeOf(s.theme_id),
            pieces: Number(s.num_parts) || 0,
            imageUrl: s.img_url?.startsWith("https://") ? s.img_url : null,
        });
    }
    return [...sets.values()];
}
