// scripts/check-cover.ts — shows what the AI server reads on photos of covers,
// to try a new model or a change to the prompt. It changes nothing.
//
//   npm run cover:check -- photo.jpg another.jpg
//   npm run cover:check -- --shelf shelf.jpg     (the spines on a photo of a shelf)
//   npm run cover:check -- --thing guitar.jpg    (a thing, or its label)
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { COVER_PROMPT, parseCover } from "../lib/cover";
import { askModel } from "../lib/ai";
import { readShelf, SHELF_FORMAT, SHELF_PROMPT } from "../lib/shelf-photo";
import { readThing, THING_FORMAT, THING_PROMPT } from "../lib/thing-label";

async function main() {
    const args = process.argv.slice(2);
    const files = args.filter((a) => !a.startsWith("--"));
    if (!process.env.AI_SERVER_URL) throw new Error("AI_SERVER_URL is not set in .env.");
    if (files.length === 0) throw new Error("Name one or more JPEG photos.");
    for (const file of files) {
        const started = Date.now();
        const jpeg = await readFile(file);
        const read = args.includes("--shelf")
            ? readShelf(await askModel(SHELF_PROMPT, "What is on this shelf?", { jpeg, format: SHELF_FORMAT, maxTokens: 4000, temperature: 0 }))
            : args.includes("--thing")
              ? readThing(await askModel(THING_PROMPT, "What is this?", { jpeg, format: THING_FORMAT, maxTokens: 300, temperature: 0 }), new Date().getFullYear())
              : parseCover(await askModel(COVER_PROMPT, "What is this?", { jpeg, maxTokens: 400, temperature: 0 }));
        console.log(`${basename(file)} (${((Date.now() - started) / 1000).toFixed(1)} s):`, read ?? "nothing that could be read");
    }
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
});
