// lib/barcode-extra.ts — reads the five small digits beside a comic's barcode.
//
// ZXing finds the barcode itself but its JavaScript version never returns the
// digits beside it, and on a comic those are what say which issue it is. This
// looks at the picture just past the barcode's end. Pure functions, safe to
// import anywhere.

/** Each digit as the widths of its space, bar, space and bar, out of seven. */
const ODD = ["3211", "2221", "2122", "1411", "1132", "1231", "1114", "1312", "1213", "3112"].map((w) => [...w].map(Number));
const EVEN = ODD.map((w) => [...w].reverse());
/** Which of the five are written the EVEN way says what the checksum is. */
const PARITY = ["11000", "10100", "10010", "10001", "01100", "00110", "00011", "01010", "01001", "00101"];

/** The checksum of the five digits. */
const checksum = (digits: string) => [...digits].reduce((sum, d, i) => sum + Number(d) * (i % 2 ? 9 : 3), 0) % 10;

/** The digit four widths are, or null when they are not clearly one. */
function readDigit(widths: number[]): { digit: number; even: boolean } | null {
    const total = widths.reduce((a, b) => a + b, 0);
    let best = { digit: 0, even: false, off: Infinity };
    for (const even of [false, true]) {
        (even ? EVEN : ODD).forEach((pattern, digit) => {
            const off = pattern.reduce((sum, w, i) => sum + Math.abs((widths[i] / total) * 7 - w), 0);
            if (off < best.off) best = { digit, even, off };
        });
    }
    return best.off < 1.6 ? best : null;
}

/**
 * The five digits in a line of brightness (0 to 255) that starts just after the
 * main barcode, `perModule` samples to the width of the thinnest bar.
 */
export function readExtraLine(line: ArrayLike<number>, perModule: number): string | null {
    let [low, high] = [255, 0];
    for (let i = 0; i < line.length; i++) {
        low = Math.min(low, line[i]);
        high = Math.max(high, line[i]);
    }
    if (high - low < 40) return null;
    const middle = (low + high) / 2;
    const runs: { dark: boolean; width: number }[] = [];
    for (let i = 0; i < line.length; i++) {
        const dark = line[i] < middle;
        const last = runs.at(-1);
        if (last?.dark === dark) last.width++;
        else runs.push({ dark, width: 1 });
    }
    // A clear gap, then a bar, a space and a double bar, then the digits with a thin space and bar between them.
    const start = runs[0]?.dark ? 2 : 1;
    if ((runs[start - 1]?.width ?? 0) < 4 * perModule) return null;
    const widths = runs.slice(start, start + 31).map((r) => r.width);
    if (widths.length < 31 || widths[0] > 2 * perModule || widths[2] > 3.2 * perModule) return null;
    let digits = "";
    let parity = "";
    for (let i = 0; i < 5; i++) {
        const read = readDigit(widths.slice(3 + i * 6, 7 + i * 6));
        if (!read) return null;
        digits += read.digit;
        parity += read.even ? "1" : "0";
    }
    return PARITY[checksum(digits)] === parity ? digits : null;
}

type Point = { x: number; y: number };
type Picture = { data: ArrayLike<number>; width: number; height: number };

const SAMPLES = 4;
/** From the middle of the first guard to the middle of the last, in modules, and from there to the barcode's end. */
const [GUARD_TO_GUARD, GUARD_TO_END] = [92, 1.5];
/** The gap is at most 12 modules, the digits take 47, and a tilted box stretches both. */
const REACH = 66;

/**
 * The five digits beside a barcode in an RGBA picture, given the middles of its
 * first and last guard bars. The small bars may sit higher or lower than the
 * line the barcode was read on, so several lines are tried.
 */
export function readExtraDigits(picture: Picture, first: Point, last: Point): string | null {
    const step = { x: (last.x - first.x) / GUARD_TO_GUARD, y: (last.y - first.y) / GUARD_TO_GUARD };
    if (Math.hypot(step.x, step.y) < 1) return null;
    for (const across of [0, 6, -6, 12, -12, 20, -20]) {
        const line: number[] = [];
        for (let i = 0; i < REACH * SAMPLES; i++) {
            const along = GUARD_TO_END + 0.5 + i / SAMPLES;
            const x = Math.round(last.x + step.x * along - step.y * across);
            const y = Math.round(last.y + step.y * along + step.x * across);
            if (x < 0 || y < 0 || x >= picture.width || y >= picture.height) break;
            const at = (y * picture.width + x) * 4;
            line.push((picture.data[at] * 3 + picture.data[at + 1] * 6 + picture.data[at + 2]) / 10);
        }
        const digits = readExtraLine(line, SAMPLES);
        if (digits) return digits;
    }
    return null;
}
