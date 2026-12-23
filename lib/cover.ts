// lib/cover.ts — reading what the AI server says about a photo of a cover.
// Pure functions, safe to import anywhere.
//
// To add a kind of title (a book, say): add it to KindHint and Format in
// lib/barcode.ts, give it a line in TYPES here, a line in FORMATS if its format
// is not the only one it comes in, and teach candidatesFor in
// lib/barcode-lookup.ts to search for it. The prompt is built from TYPES.
import { isPublisher, readConsole, type Format, type KindHint } from "./barcode";
import { platformFor, type Kind } from "./labels";

type CoverType = {
    /** The word the model answers with. */
    word: string;
    /** How the prompt describes it. */
    about: string;
    hint: KindHint;
    kind: Kind;
    /** The format when the cover does not say, for a kind that comes in only one. */
    format: Format | null;
};

const TYPES: CoverType[] = [
    { word: "movie", about: "a film on DVD or Blu-ray", hint: "screen", kind: "movie", format: null },
    { word: "tv", about: "a TV show on DVD or Blu-ray", hint: "screen", kind: "tv", format: null },
    { word: "video_game", about: "a video game for a console or PC", hint: "video_game", kind: "video_game", format: null },
    { word: "board_game", about: "a board, card or dice game", hint: "board_game", kind: "board_game", format: "board_game" },
];

/** Formats by what the model says is printed on the packaging. The first match wins, so 4K comes before Blu-ray. */
const FORMATS: [RegExp, Format, KindHint][] = [
    [/4k|ultra ?hd|uhd/i, "bluray_4k", "screen"],
    [/blu-?ray/i, "bluray", "screen"],
    [/dvd/i, "dvd", "screen"],
];

export const COVER_PROMPT = `You identify the product on a photo of its cover, for someone cataloguing their shelf. The photo may be tilted, blurred or have glare.

Answer with JSON only, in this form:
{"title": "", "type": ${TYPES.map((t) => `"${t.word}"`).join(" | ")}, "format": "", "platform": "", "year": null, "edition": ""}

type: ${TYPES.map((t) => `"${t.word}" is ${t.about}`).join("; ")}.
title: the official title, as a catalogue lists it. Include a subtitle or number that is part of it. Leave out taglines, names of people, publishers, formats, editions and season numbers. If the lettering is unclear but you are sure what it is from the artwork, give that title.
format: "4K", "Blu-ray" or "DVD", only if that logo or word is printed on the cover in the photo, otherwise "".
platform: the console, such as "PlayStation 5", "PlayStation 4", "Xbox Series X", "Nintendo Switch", only if its name or logo is printed on the cover in the photo, otherwise "". Knowing which consoles a game came out on is not a reason to fill this in.
year: the year it first came out, only if it is printed or you are sure, otherwise null.
edition: words such as "Steelbook", "Collector's Edition" or "Season 2" if they are printed, otherwise "". A publisher is not an edition.
Many covers show no format, platform or edition. Leaving them "" is right then: a wrong one is worse than none.
If you cannot tell what the title is, answer {"title": ""}. Never guess.`;

export type CoverReading = {
    title: string;
    kind: Kind;
    hint: KindHint;
    format: Format | null;
    platform: string | null;
    year: number | null;
    edition: string;
};

/** What the model read. "nothing" when it could not tell; null when its answer makes no sense. */
export function parseCover(answer: string): CoverReading | "nothing" | null {
    const text = answer.replace(/<think>[\s\S]*?<\/think>/gi, "");
    let item: Record<string, unknown>;
    try {
        const parsed: unknown = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
        if (!parsed || typeof parsed !== "object") return null;
        item = parsed as Record<string, unknown>;
    } catch {
        return null;
    }
    const words = (key: string, most: number) => (typeof item[key] === "string" ? item[key].replace(/\s+/g, " ").trim().slice(0, most) : "");
    const title = words("title", 100);
    if (!title) return "title" in item ? "nothing" : null;

    // Models say "Nintendo Switch" and "Switch" alike; readConsole knows only the long name.
    const consoleName = readConsole(words("platform", 60).replace(/^switch\b/i, "Nintendo Switch"));
    const type = TYPES.find((t) => t.word === words("type", 30).toLowerCase().replace(/[\s-]+/g, "_")) ?? (consoleName ? TYPES.find((t) => t.hint === "video_game") : undefined) ?? TYPES[0];

    let format = type.format;
    let platform: string | null = null;
    if (type.hint === "video_game") {
        if (consoleName) format = consoleName.startsWith("Switch") ? "game_cartridge" : "game_disc";
        platform = format && platformFor(format, consoleName);
    } else {
        format = FORMATS.find(([re, , hint]) => hint === type.hint && re.test(words("format", 60)))?.[1] ?? format;
    }

    // The model takes a publisher's name on a box for an edition, even when told not to.
    const edition = words("edition", 200);
    const year = Number(item.year);
    return {
        title,
        kind: type.kind,
        hint: type.hint,
        format,
        platform,
        year: Number.isInteger(year) && year > 1870 && year < 2200 ? year : null,
        edition: isPublisher(edition) ? "" : edition,
    };
}

/** What to search for: the whole title, then without its subtitle, which a cover may word differently from the catalogue. */
export function coverQueries(title: string): string[] {
    const main = title.split(/\s*:\s+|\s+[-–—]\s+/)[0].trim();
    return main.length >= 2 && main !== title ? [title, main] : [title];
}

const plain = (name: string) => name.normalize("NFKD").toLowerCase().replace(/&/g, "and").replace(/[^\p{L}\p{N}]/gu, "");

/** The candidate to choose in advance: the only one of that name, or the one of that name and year. Null when it is not clear. */
export function clearMatch<T extends { kind: string; name: string; year: number | null }>(reading: Pick<CoverReading, "title" | "kind" | "year">, candidates: T[]): T | null {
    const same = candidates.filter((c) => c.kind === reading.kind && plain(c.name) === plain(reading.title));
    if (same.length === 1) return same[0];
    const near = same.filter((c) => c.year !== null && reading.year !== null && Math.abs(c.year - reading.year) <= 1);
    return near.length === 1 ? near[0] : null;
}
