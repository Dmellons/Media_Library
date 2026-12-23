// scripts/check-cover.ts — shows what the AI server reads on photos of covers,
// to try a new model or a change to the prompt. It changes nothing.
//
//   npm run cover:check -- photo.jpg another.jpg
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { COVER_PROMPT, parseCover } from "../lib/cover";
import { askModel } from "../lib/ai";

async function main() {
    const files = process.argv.slice(2);
    if (!process.env.AI_SERVER_URL) throw new Error("AI_SERVER_URL is not set in .env.");
    if (files.length === 0) throw new Error("Name one or more JPEG photos.");
    for (const file of files) {
        const started = Date.now();
        const answer = await askModel(COVER_PROMPT, "What is this?", { jpeg: await readFile(file), maxTokens: 400, temperature: 0 });
        console.log(`${basename(file)} (${((Date.now() - started) / 1000).toFixed(1)} s):`, parseCover(answer) ?? `unreadable: ${answer}`);
    }
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
});
