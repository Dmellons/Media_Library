// lib/cover-lookup.ts — which title a photo of a cover shows.
//
// The household's own AI server reads the cover, and the title it reads is
// searched for like any other. The photo goes nowhere else, and is kept only if
// the scan is then saved to the shelf (saveScan in app/scan-actions.ts).
import "server-only";
import { askModel, CannotSeeError } from "./ai";
import type { CurrentUser } from "./auth";
import { candidatesFor, withOwned, type Candidate, type Candidates, type ScanResult } from "./barcode-lookup";
import { clearMatch, COVER_PROMPT, coverName, coverQueries, parseCover, type CoverReading } from "./cover";
import { readBox, saysLego } from "./lego";
import { findLegoBox } from "./lego-sets";
import { metronConfigured } from "./metron";

/** Finds the titles a reading may be of, the clear one first, each with the copies the household has. */
export async function matchReading(user: Pick<CurrentUser, "householdId">, reading: CoverReading): Promise<Candidates & { match: Candidate | null }> {
    let search: Candidates = { candidates: [], failed: false };
    for (const query of coverQueries(reading)) {
        search = await candidatesFor(query, reading.hint);
        if (search.candidates.length || search.failed) break;
    }
    const candidates = await withOwned(user.householdId, search.candidates);
    const match = clearMatch(reading, candidates);
    return { candidates: match ? [match, ...candidates.filter((c) => c !== match)] : candidates, match, failed: search.failed };
}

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
    const box = saysLego(answer) ? readBox(answer) : null;
    if (box) {
        const lego = await findLegoBox(user, box);
        const rawTitle = [box.name, box.number].filter(Boolean).join(" ");
        const none = { lookupFailed: false, format: null, platform: null, edition: "", confirmed: [], candidates: [], clear: false, searchFailed: false, comic: null, alreadyOwned: [] };
        return { ...none, from: "cover", code: null, rawTitle, kind: "screen", query: box.name, lego };
    }
    const reading = parseCover(answer);
    if (reading === null) console.error("The AI server's reading of a cover made no sense:", answer.slice(0, 500));
    if (reading === null || reading === "nothing") {
        return { error: "Could not read a title on that cover. Fill the frame with it, avoid glare, and try again." };
    }

    const { candidates, match, failed } = await matchReading(user, reading);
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
        candidates,
        clear: match !== null,
        searchFailed: failed,
        comic: reading.format === "comic_issue" && !metronConfigured() ? "needs_metron" : null,
        lego: null,
        alreadyOwned: [],
    };
}
