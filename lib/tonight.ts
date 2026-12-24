// lib/tonight.ts — sorts what could be started tonight by how long it takes.
import { copyLabel, isReading, runtimeLabel, type Kind } from "./labels";

export type Slot = "short" | "medium" | "long" | "play" | "table" | "read";

export const SLOTS: [Slot, string][] = [
    ["short", "Under an hour"],
    ["medium", "About two hours"],
    ["long", "All evening"],
    ["play", "Play a game"],
    ["table", "At the table"],
    ["read", "Read"],
];

/**
 * Where a title goes. Video games and books have no length, so each has its own
 * place. With no length known, a show is taken to be short and a film ordinary.
 */
export function slotOf(t: { kind: Kind; runtimeMinutes: number | null }): Slot {
    if (t.kind === "video_game") return "play";
    if (t.kind === "board_game") return "table";
    if (isReading(t.kind)) return "read";
    const minutes = t.runtimeMinutes || (t.kind === "tv" ? 45 : 110);
    return minutes <= 60 ? "short" : minutes <= 135 ? "medium" : "long";
}

type Copy = { format: string; platform?: string | null; medium: "physical" | "digital" };

/** The one place a pick is best started from: a disc on the shelf, then Plex, then a service, then a digital copy. */
export function startFrom(copies: Copy[], services: { name: string; mine: boolean }[]): string | null {
    const physical = copies.find((c) => c.medium === "physical");
    if (physical) return physical.format === "board_game" ? "On your shelf" : `On your shelf: ${copyLabel(physical)}`;
    const service = services.find((s) => s.mine);
    if (service) return `On ${service.name}`;
    return copies[0] ? (copies[0].format === "ebook" || copies[0].format === "audiobook" ? `Your ${copyLabel(copies[0]).toLowerCase()}` : `On ${copyLabel(copies[0])}`) : null;
}

/** "2h 46m", "50m an episode". */
export function lengthLine(t: { kind: Kind; runtimeMinutes: number | null }): string | null {
    const length = runtimeLabel(t.runtimeMinutes);
    if (!length || t.kind === "video_game" || isReading(t.kind)) return null;
    return t.kind === "tv" ? `${length} an episode` : length;
}
