// lib/palette.ts — the colours a page takes from a poster.
//
// A poster gives two colours (`pickColors`): its strongest one, which tints a
// whole page, and the one that covers most of it, which a book's spine wears.
// `themeFor` turns the first into a full set of the tokens in app/globals.css.
// It works in OKLCH, where equal lightness looks equal in every hue, so text
// stays readable whatever the poster. Safe to import anywhere.

export type PosterColors = {
    /** The poster these were read from. They are read again when a title's poster changes. */
    of: string;
    tint: string;
    main: string;
};

// A title with no artwork still gets a colour of its own, so a list never has holes in it.
const COLORS = ["#8a5a2b", "#1f5f74", "#2f5d50", "#7a3e55", "#6b2e2e", "#3f4a7a", "#4e6b2e", "#5a4630"];

export function hashOf(text: string): number {
    let hash = 0;
    for (const ch of text) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
    return hash;
}

export const colorFor = (name: string): string => COLORS[hashOf(name) % COLORS.length];

/** The two colours for a title: its poster's, or the ones that go with its name until those are known. */
export function colorsOf(title: { name: string; posterUrl: string | null; posterColors?: PosterColors | null }): { tint: string; main: string } {
    const read = title.posterColors;
    if (read && read.of === title.posterUrl) return { tint: read.tint, main: read.main };
    const own = colorFor(title.name);
    return { tint: own, main: own };
}

type Lab = [l: number, a: number, b: number];

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** Red, green and blue from 0 to 255, to OKLab. */
function labOf(red: number, green: number, blue: number): Lab {
    const [r, g, b] = [red, green, blue].map((v) => toLinear(v / 255));
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function rgbOf([L, a, b]: Lab): number[] {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** The nearest colour a screen can show: the same lightness and hue, with less colour if need be. */
function hexOf(l: number, chroma: number, hue: number): string {
    for (let c = chroma; ; c -= 0.005) {
        const rgb = rgbOf([l, Math.max(c, 0) * Math.cos(hue), Math.max(c, 0) * Math.sin(hue)]);
        if (c <= 0 || rgb.every((v) => v >= -0.001 && v <= 1.001)) {
            return `#${rgb.map((v) => Math.round(toGamma(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, "0")).join("")}`;
        }
    }
}

const fromLab = ([l, a, b]: Lab) => hexOf(l, Math.hypot(a, b), Math.atan2(b, a));

/** The contrast between two colours, from 1 to 21, as WCAG counts it. */
export function contrast(one: string, two: string): number {
    const [a, b] = [one, two].map((hex) => {
        const [r, g, bl] = channels(hex).map((v) => toLinear(v / 255));
        return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    });
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Dark or light text, whichever reads better on this colour. */
export const inkOn = (background: string): string => (contrast("#17131a", background) > contrast("#ffffff", background) ? "#17131a" : "#ffffff");

/** Below this much colour a poster counts as black and white. */
const GREY = 0.04;
const HUES = 18;

/** Reads a poster's two colours from its pixels, three bytes each. */
export function pickColors(pixels: Uint8Array): { tint: string; main: string } {
    const hues = Array.from({ length: HUES }, () => ({ weight: 0, sum: [0, 0, 0] as Lab }));
    const areas = new Map<string, { count: number; sum: Lab }>();
    for (let i = 0; i + 2 < pixels.length; i += 3) {
        const lab = labOf(pixels[i], pixels[i + 1], pixels[i + 2]);
        const chroma = Math.hypot(lab[1], lab[2]);
        // Strong colours count for more, and the near-black and near-white ones hardly show their hue.
        if (chroma > GREY && lab[0] > 0.2 && lab[0] < 0.95) {
            const hue = hues[Math.floor(((Math.atan2(lab[2], lab[1]) / (2 * Math.PI) + 1) % 1) * HUES) % HUES];
            const weight = chroma ** 1.5;
            hue.weight += weight;
            lab.forEach((v, n) => (hue.sum[n] += v * weight));
        }
        const key = lab.map((v, n) => Math.round(v / (n ? 0.06 : 0.12))).join();
        const area = areas.get(key) ?? { count: 0, sum: [0, 0, 0] as Lab };
        area.count++;
        lab.forEach((v, n) => (area.sum[n] += v));
        areas.set(key, area);
    }
    const mostArea = [...areas.values()].sort((a, b) => b.count - a.count)[0];
    const main = mostArea ? fromLab(mostArea.sum.map((v) => v / mostArea.count) as Lab) : COLORS[0];
    const strongest = hues.reduce((a, b) => (b.weight > a.weight ? b : a));
    // A few coloured pixels, such as a logo on a black and white poster, do not make it that colour.
    const colored = strongest.weight > (pixels.length / 3) * 0.02 * 0.1 ** 1.5;
    return { main, tint: colored ? fromLab(strongest.sum.map((v) => v / strongest.weight) as Lab) : main };
}

/** The tokens of app/globals.css for a page tinted with this colour. */
export type Theme = Record<`--color-${string}`, string>;

export function themeFor(tint: string): Theme {
    const [r, g, b] = channels(tint);
    const [, x, y] = labOf(r, g, b);
    const chroma = Math.hypot(x, y);
    const hue = Math.atan2(y, x);
    const shade = (l: number, share: number, most: number) => hexOf(l, Math.min(chroma * share, most), hue);
    // A grey poster keeps the app's own amber for its buttons.
    const accent = chroma < GREY ? "#ffc27a" : hexOf(0.84, Math.min(Math.max(chroma, 0.09), 0.13), hue);
    return {
        "--color-ground": shade(0.225, 0.5, 0.06),
        "--color-surface": shade(0.29, 0.55, 0.072),
        "--color-raised": shade(0.37, 0.6, 0.085),
        "--color-line": shade(0.38, 0.4, 0.05),
        "--color-line-strong": shade(0.56, 0.4, 0.06),
        "--color-ink-soft": shade(0.9, 0.2, 0.025),
        "--color-muted": shade(0.8, 0.3, 0.04),
        "--color-accent": accent,
        "--color-on-accent": "#17110d",
    };
}

/** Tonight's own colours, whatever the pick: a room at night, lit by an amber lamp. */
export const NIGHT: Theme = { ...themeFor("#2c45a0"), "--color-accent": "#ffc27a" };
