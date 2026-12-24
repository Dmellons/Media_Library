// lib/thing-label.ts — reading what a thing is from a photo of it or its label.
// Pure functions, safe to import anywhere.
import { readJson } from "./read-json";

export type ThingReading = { category: string; make: string; model: string; serial: string; year: number | null };

const text = { type: "string" };
export const THING_FORMAT = {
    name: "thing",
    schema: {
        type: "object",
        properties: { category: text, make: text, model: text, serial: text, year: { type: ["integer", "null"] } },
        required: ["category", "make", "model", "serial", "year"],
        additionalProperties: false,
    },
};

export const THING_PROMPT = `You read a photo of something somebody owns, such as a guitar, an amplifier or a camera, or of the label or headstock on it, for their record of what they own.

category: what sort of thing it is, in one or two plain words, such as "Guitar", "Bass", "Amplifier", "Pedal" or "Camera".
make: the maker's name, if it is written on it or unmistakable from its shape.
model: the model, only if it is written on it or you are sure.
serial: the serial number, copied exactly as printed, character by character. If any character is unclear, answer "".
year: the year it was made, only if it is printed, otherwise null.
Leave anything you cannot tell as "". A blank is easy to fill in and a wrong one is easy to miss, so never guess.

Answer with JSON only: {"category": "", "make": "", "model": "", "serial": "", "year": null}`;

/** What the photo shows, or null when it told nothing. */
export function readThing(answer: string, thisYear: number): ThingReading | null {
    const item = readJson(answer);
    if (!item) return null;
    const words = (key: string, most: number) => (typeof item[key] === "string" ? item[key].replace(/\s+/g, " ").trim().slice(0, most) : "");
    const year = typeof item.year === "number" && Number.isInteger(item.year) && item.year >= 1700 && item.year <= thisYear ? item.year : null;
    const reading = { category: words("category", 40), make: words("make", 80), model: words("model", 120), serial: words("serial", 80), year };
    return reading.make || reading.model || reading.serial ? reading : null;
}
