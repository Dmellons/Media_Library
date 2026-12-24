// lib/shelf-photo.ts — reading the spines on a photo of a shelf.
// Pure functions, safe to import anywhere.
import { parseCover } from "./cover";
import { readJson } from "./read-json";

/** One spine, in the words lib/cover.ts reads a cover's answer in. */
export type ShelfReading = { title: string; type: string; format: string; platform: string; author: string; number: string };

const MOST = 40;
const TYPES = ["movie", "tv", "video_game", "board_game", "book", "comic"];
const text = { type: "string" };

export const SHELF_FORMAT = {
    name: "shelf",
    schema: {
        type: "object",
        properties: {
            items: {
                type: "array",
                maxItems: MOST,
                items: {
                    type: "object",
                    properties: { title: text, type: { type: "string", enum: TYPES }, format: text, platform: text, author: text, number: text },
                    required: ["title", "type", "format", "platform", "author", "number"],
                    additionalProperties: false,
                },
            },
        },
        required: ["items"],
        additionalProperties: false,
    },
};

export const SHELF_PROMPT = `You list what stands on a shelf, from a photo of the spines, for someone cataloguing it. Titles may run up, down or across, and may be tilted, blurred or partly hidden.

Go from left to right, shelf by shelf from the top, and give each spine or box once.
title: the official title, as a catalogue lists it, with its subtitle or number. For a volume of a series, include the volume. Leave out publishers, studios and season numbers.
type: "movie", "tv" for a show, "video_game", "board_game", "book", or "comic" for comics, graphic novels and manga.
format: "4K", "Blu-ray" or "DVD" if the spine shows it: a black band is usually 4K and a blue one Blu-ray. "Hardcover" or "Paperback" for a book, "Graphic novel" or "Single issue" for a comic, if you can see which. Otherwise "".
platform: the console a video game is for, if the spine shows it, such as "PlayStation 5" or "Nintendo Switch". Otherwise "".
author: who wrote a book, if the spine says. Otherwise "".
number: the issue number of a single comic. Otherwise "".
Leave out any spine you cannot read. Never guess a title from its colour or its neighbours.

Answer with JSON only: {"items": []}`;

/** The spines in a model's answer, each once. Null when it was no answer at all. */
export function readShelf(answer: string): ShelfReading[] | null {
    const items = readJson(answer)?.items;
    if (!Array.isArray(items)) return null;
    const seen = new Set<string>();
    return items.slice(0, MOST).flatMap((raw) => {
        const item = Object(raw) as Record<string, unknown>;
        const word = (key: string) => (typeof item[key] === "string" ? item[key].replace(/\s+/g, " ").trim().slice(0, 100) : "");
        const spine = { title: word("title"), type: word("type"), format: word("format"), platform: word("platform"), author: word("author"), number: word("number") };
        const reading = parseCover(JSON.stringify(spine));
        if (!reading || reading === "nothing") return [];
        const key = `${reading.kind}:${reading.title.toLowerCase()}:${reading.number}`;
        if (seen.has(key)) return [];
        seen.add(key);
        return [spine];
    });
}
