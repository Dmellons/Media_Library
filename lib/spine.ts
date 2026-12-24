// lib/spine.ts — how a copy looks from the side, standing on the shelf.
//
// Nobody publishes pictures of spines, so they are drawn: a disc wears its
// format's colours, a book or a board game the main colour of its cover. Sizes
// come from the title's own details, or from its name so that they never change.
import type { Kind } from "./labels";
import { hashOf, inkOn } from "./palette";

export type Spine = {
    label: string;
    /** Pixels on a phone; a wider screen scales them up. */
    width: number;
    height: number;
    color: string;
    ink: string;
    /** The band across the top of a disc's case. */
    band: string | null;
};

/** What each format's case looks like: its colour, and its band. */
const CASES: Record<string, [color: string, band: string]> = {
    bluray_4k: ["#17171b", "#c9a13b"],
    bluray: ["#1f3a63", "#2b8fe0"],
    dvd: ["#33333a", "#8b8b96"],
    digital_other: ["#3a3540", "#7d7488"],
    steam: ["#1b2f45", "#4f9fd0"],
    xbox: ["#24733a", "#174c26"],
    playstation: ["#e9ecf2", "#1f56c9"],
    switch: ["#c81f28", "#8f1219"],
    epic: ["#2b2b2f", "#d8d8dc"],
    gog: ["#4b2a66", "#a777cf"],
    game_disc: ["#4a4d57", "#8b909e"],
    game_cartridge: ["#5a5d66", "#9a9eaa"],
};

/** The case for a disc or cartridge whose console is known. */
function consoleCase(platform: string | null | undefined): [string, string] | undefined {
    if (platform?.startsWith("PS5")) return CASES.playstation;
    if (platform?.startsWith("PS")) return ["#1c4fa8", "#0f2f6b"];
    if (platform?.startsWith("Xbox")) return CASES.xbox;
    if (platform?.startsWith("Switch")) return CASES.switch;
    return undefined;
}

type SpineOf = { name: string; kind: Kind | null; format: string; platform?: string | null; pages?: number; /** The main colour of its cover. */ cover: string };

export function spineOf(t: SpineOf): Spine {
    const vary = hashOf(t.name);
    const drawn = (color: string, width: number, height: number, band: string | null = null) => ({ label: t.name, width, height, color, ink: inkOn(color), band });

    if (t.format === "board_game") return drawn(t.cover, 40 + (vary % 4) * 4, 128 + (vary % 5) * 4);
    if (t.format === "comic_issue") return drawn(t.cover, 20, 150);
    const cased = consoleCase(t.platform) ?? CASES[t.format];
    if (cased) return drawn(cased[0], 31, 146, cased[1]);
    // A book: thicker with more pages, within what still shows its title and fits a row.
    const width = t.pages ? Math.min(44, Math.max(23, Math.round(16 + t.pages / 22))) : 26 + (vary % 4) * 4;
    return drawn(t.cover, width, t.kind === "comic" ? 156 : 128 + (vary % 7) * 4);
}
