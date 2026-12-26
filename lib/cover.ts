// lib/cover.ts — reading what the AI server says about a photo of a cover.
// Pure functions, safe to import anywhere.
//
// To add a kind of title (a book, say): add it to KindHint and Format in
// lib/barcode.ts, give it a line in TYPES here, a line in FORMATS if its format
// is not the only one it comes in, and teach candidatesFor in
// lib/barcode-lookup.ts to search for it. The prompt is built from TYPES. Lego sets
// are not titles: lib/lego.ts reads those from the same answer.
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
    { word: "book", about: "a book, fiction or not, that is not told in comics", hint: "book", kind: "book", format: null },
    { word: "comic", about: "a comic: a single issue, a graphic novel, a collected volume or manga", hint: "comic", kind: "comic", format: null },
];

/** Formats by what the model says is printed on the packaging. The first match wins, so 4K comes before Blu-ray. */
const FORMATS: [RegExp, Format, KindHint][] = [
    [/4k|ultra ?hd|uhd/i, "bluray_4k", "screen"],
    [/blu-?ray/i, "bluray", "screen"],
    [/dvd/i, "dvd", "screen"],
    [/hard ?(cover|back)/i, "hardcover", "book"],
    [/paper ?back/i, "paperback", "book"],
    [/graphic|collect|volume|manga|paperback|hardcover/i, "graphic_novel", "comic"],
    [/issue/i, "comic_issue", "comic"],
];

export const COVER_PROMPT = `You identify the product on a photo of its cover, for someone cataloguing their shelf. The photo may be tilted, blurred or have glare.

Answer with JSON only, in this form:
{"title": "", "type": ${TYPES.map((t) => `"${t.word}"`).join(" | ")} | "lego", "format": "", "platform": "", "year": null, "edition": "", "author": "", "number": ""}

type: ${TYPES.map((t) => `"${t.word}" is ${t.about}`).join("; ")}; "lego" is a LEGO building set, but not a film, video game or book about LEGO.
title: the official title, as a catalogue lists it. Include a subtitle or number that is part of it. For a single issue of a comic, give only the name of the series. For a volume of manga or a collection, include the volume, as in "One Piece, Vol. 3". For a LEGO set, give its name without the word LEGO or the theme. Leave out taglines, names of people, publishers, formats, editions and season numbers. If the lettering is unclear but you are sure what it is from the artwork, give that title.
format: "4K", "Blu-ray" or "DVD", only if that logo or word is printed on the cover in the photo. For a book, "Hardcover" or "Paperback" if you can see which it is. For a comic, "Single issue" or "Graphic novel". Otherwise "".
platform: the console a video game is for, such as "PlayStation 5", "PlayStation 4", "Xbox Series X", "Nintendo Switch", only if its name or logo is printed on the cover in the photo, otherwise "". Knowing which consoles a game came out on is not a reason to fill this in.
year: the year it first came out, only if it is printed or you are sure, otherwise null.
edition: words such as "Steelbook", "Collector's Edition" or "Season 2" if they are printed, otherwise "". A publisher is not an edition.
author: who wrote a book, otherwise "".
number: the issue number printed on a single issue of a comic, or the set number of 4 to 7 digits printed on a LEGO box (not the age or the number of pieces), digits only, otherwise "".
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
    /** Who wrote a book. */
    author: string;
    /** Which issue of its series a comic is. */
    number: string;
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

    // Models give a number as "12", 12, "#12" or "No. 12".
    const printed = typeof item.number === "number" ? String(item.number) : words("number", 20);
    const number = type.hint === "comic" && format !== "graphic_novel" ? (printed.match(/\d+/)?.[0].replace(/^0+(?=\d)/, "") ?? "") : "";
    if (number) format = "comic_issue";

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
        author: type.hint === "book" ? words("author", 80) : "",
        number,
    };
}

/** The title as its catalogue has it: a single comic is its series and number. */
export const coverName = (reading: Pick<CoverReading, "title" | "number">) => (reading.number ? `${reading.title} #${reading.number}` : reading.title);

/** What to search for, best first: the whole title, then without its subtitle, which a cover may word differently from the catalogue. */
export function coverQueries({ title, number, author }: Pick<CoverReading, "title" | "number" | "author">): string[] {
    if (number) return [coverName({ title, number })];
    const main = title.split(/\s*:\s+|\s+[-–—]\s+/)[0].trim();
    // A book's title alone may be a dozen books', so its author goes first with it.
    const names = main.length >= 2 && main !== title ? [title, main] : [title];
    return author ? [`${title} ${author}`, ...names] : names;
}

const plain = (name: string) => name.normalize("NFKD").toLowerCase().replace(/&/g, "and").replace(/[^\p{L}\p{N}]/gu, "");

/** "J.R.R. Tolkien" and "J. R. R. Tolkien", or two authors of whom the catalogue gives one. */
const sameAuthor = (a: string, b: string) => {
    const last = (name: string) => plain(name.trim().split(/\s+/).at(-1) ?? "");
    return plain(a) === plain(b) || plain(b).includes(plain(a)) || last(a) === last(b);
};

/** The candidate to choose in advance: the only one of that name, or the one of that name and year. Null when it is not clear. */
export function clearMatch<T extends { kind: string; name: string; year: number | null; by?: string }>(reading: Pick<CoverReading, "title" | "kind" | "year" | "author" | "number">, candidates: T[]): T | null {
    const named = candidates.filter((c) => c.kind === reading.kind && plain(c.name) === plain(coverName(reading)));
    // A book by somebody else is another book, however alike the titles.
    const same = reading.author ? named.filter((c) => !c.by || sameAuthor(c.by, reading.author)) : named;
    if (same.length === 1) return same[0];
    const near = same.filter((c) => c.year !== null && reading.year !== null && Math.abs(c.year - reading.year) <= 1);
    return near.length === 1 ? near[0] : null;
}
