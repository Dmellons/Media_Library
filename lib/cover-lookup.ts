// lib/cover-lookup.ts — which title a photo of a cover shows.
//
// The household's own AI server reads the cover, and the title it reads is
// searched for like any other. The photo goes nowhere else and is not kept.
import "server-only";
import { askModel, CannotSeeError } from "./ai";
import type { CurrentUser } from "./auth";
import { candidatesFor, withOwned, type Candidates, type ScanResult } from "./barcode-lookup";
import { clearMatch, COVER_PROMPT, coverName, coverQueries, parseCover } from "./cover";
import { metronConfigured } from "./metron";

/** The largest photo taken. The scan screen shrinks its photos well below this. */
export const COVER_MAX_BYTES = 1_000_000;

export async function lookupCover(user: Pick<CurrentUser, "householdId">, jpeg: Buffer): Promise<ScanResult | { error: string }> {
    let answer: string;
    try {
        answer = await askModel(COVER_PROMPT, "What is this?", { jpeg, maxTokens: 400, temperature: 0 });
    } catch (error) {
        console.error("Could not read a cover:", error);
        return {
            error:
                error instanceof CannotSeeError
                    ? "The model on the AI server cannot read photos. Scan the barcode instead."
                    : "The AI server could not be reached. Try again in a moment, or scan the barcode instead.",
        };
    }
    const reading = parseCover(answer);
    if (reading === null) console.error("The AI server's reading of a cover made no sense:", answer.slice(0, 500));
    if (reading === null || reading === "nothing") {
        return { error: "Could not read a title on that cover. Fill the frame with it, avoid glare, and try again." };
    }

    let search: Candidates = { candidates: [], failed: false };
    for (const query of coverQueries(reading)) {
        search = await candidatesFor(query, reading.hint);
        if (search.candidates.length || search.failed) break;
    }
    const candidates = await withOwned(user.householdId, search.candidates);
    const match = clearMatch(reading, candidates);
    return {
        from: "cover",
        code: null,
        rawTitle: coverName(reading),
        lookupFailed: false,
        kind: reading.hint,
        format: reading.format,
        platform: reading.platform,
        edition: reading.edition,
        query: reading.author ? `${reading.title} ${reading.author}` : coverName(reading),
        confirmed: [],
        candidates: match ? [match, ...candidates.filter((c) => c !== match)] : candidates,
        clear: match !== null,
        searchFailed: search.failed,
        comic: reading.format === "comic_issue" && !metronConfigured() ? "needs_metron" : null,
        alreadyOwned: [],
    };
}
