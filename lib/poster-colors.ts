// lib/poster-colors.ts — reads posters' colours and keeps them with the title.
//
// Each poster is read once, from the smallest size its host has. Screens show a
// colour made from the title's name until then: a screen full of titles asks
// for them after it has been sent, so nobody waits for artwork to be read.
import "server-only";
import { after } from "next/server";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { db, schema } from "@/db";
import { posterSrcSet } from "./artwork";
import { pickColors, type PosterColors } from "./palette";

type Titled = { id: string; posterUrl: string | null; posterColors: PosterColors | null };

const MAX_BYTES = 8_000_000;
/** How many posters one visit may set reading, and how many at a time. */
const PER_VISIT = 80;
const AT_ONCE = 3;
const RETRY_MS = 60 * 60 * 1000;

/** Posters being read, and those that could not be, by when that was. */
const tried = new Map<string, number>();

const needsReading = (t: Titled) => Boolean(t.posterUrl?.startsWith("https://") && t.posterColors?.of !== t.posterUrl && Date.now() - (tried.get(t.posterUrl) ?? 0) > RETRY_MS);

async function read(title: Titled): Promise<PosterColors | null> {
    const url = title.posterUrl!;
    tried.set(url, Date.now());
    try {
        const smallest = posterSrcSet(url)?.split(" ")[0] ?? url;
        const res = await fetch(smallest, { signal: AbortSignal.timeout(6000), headers: { accept: "image/*" }, cache: "no-store" });
        if (!res.ok || Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw new Error(`answered ${res.status}`);
        const pixels = await sharp(Buffer.from(await res.arrayBuffer()), { limitInputPixels: 50_000_000 }).resize(48, 72, { fit: "fill" }).flatten().toColorspace("srgb").removeAlpha().raw().toBuffer();
        const colors = { of: url, ...pickColors(pixels) };
        await db.update(schema.titles).set({ posterColors: colors }).where(eq(schema.titles.id, title.id));
        tried.delete(url);
        return colors;
    } catch (error) {
        console.warn(`Could not read the colours of a poster at ${new URL(url).host}: ${error instanceof Error ? error.message : error}`);
        return null;
    }
}

/** Reads the colours these titles still lack, once the page has been sent. */
export function readColorsLater(titles: Titled[]): void {
    const waiting = [...new Map(titles.filter(needsReading).map((t) => [t.posterUrl, t])).values()].slice(0, PER_VISIT);
    if (waiting.length === 0) return;
    after(async () => {
        await Promise.all(Array.from({ length: AT_ONCE }, async () => {
            for (let t = waiting.shift(); t; t = waiting.shift()) await read(t);
        }));
    });
}

/** The title with its poster's colours, reading them now if that is quick. For a page that is about one title. */
export async function withColors<T extends Titled>(title: T, waitMs = 1200): Promise<T> {
    if (!needsReading(title)) return title;
    const colors = await Promise.race([read(title), new Promise<null>((resolve) => setTimeout(resolve, waitMs, null))]);
    return colors ? { ...title, posterColors: colors } : title;
}
