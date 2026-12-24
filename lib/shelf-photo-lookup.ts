// lib/shelf-photo-lookup.ts — asks the AI server what stands on a shelf. The
// photo is sent nowhere else, and is not kept.
import "server-only";
import { askModel, CannotSeeError } from "./ai";
import { readShelf, SHELF_FORMAT, SHELF_PROMPT, type ShelfReading } from "./shelf-photo";

export async function readShelfPhoto(jpeg: Buffer): Promise<ShelfReading[] | { error: string }> {
    let answer: string;
    try {
        answer = await askModel(SHELF_PROMPT, "What is on this shelf?", { jpeg, format: SHELF_FORMAT, maxTokens: 4000, temperature: 0 });
    } catch (error) {
        console.error("Could not read a shelf:", error);
        return {
            error: error instanceof CannotSeeError ? "The model on the AI server cannot read photos. Scan barcodes instead." : "The AI server could not be reached. Try again in a moment, or scan barcodes instead.",
        };
    }
    const spines = readShelf(answer);
    if (!spines) console.error("The AI server's reading of a shelf made no sense:", answer.slice(0, 500));
    return spines?.length ? spines : { error: "No spine could be read in that photo. Go closer, about a dozen spines at a time, and avoid glare." };
}
