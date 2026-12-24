import assert from "node:assert/strict";
import { test } from "node:test";
import { NIGHT, colorsOf, contrast, inkOn, pickColors, themeFor } from "./palette";

const pixels = (...runs: [count: number, rgb: number[]][]) => Uint8Array.from(runs.flatMap(([count, rgb]) => Array.from({ length: count }, () => rgb).flat()));

test("text is readable on a page tinted with any colour", () => {
    const themes = [NIGHT];
    const steps = ["00", "44", "88", "cc", "ff"];
    for (const r of steps) for (const g of steps) for (const b of steps) themes.push(themeFor(`#${r}${g}${b}`));
    for (const t of themes) {
        for (const ground of [t["--color-ground"], t["--color-surface"], t["--color-raised"]]) {
            for (const text of ["#f7f2ea", t["--color-ink-soft"], t["--color-muted"], t["--color-accent"]]) {
                assert.ok(contrast(text, ground) >= 4.5, `${text} on ${ground}`);
            }
        }
        assert.ok(contrast(t["--color-on-accent"], t["--color-accent"]) >= 4.5);
    }
});

test("a poster gives its strongest colour and its widest", () => {
    const { tint, main } = pickColors(pixels([700, [12, 12, 14]], [300, [220, 40, 30]]));
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(tint.slice(i, i + 2), 16));
    assert.ok(r > 150 && g < 90 && b < 90, tint);
    assert.ok(contrast(main, "#0c0c0e") < 1.1, main);
});

test("a black and white poster stays grey", () => {
    const { tint } = pickColors(pixels([600, [20, 20, 20]], [400, [240, 240, 240]], [3, [255, 0, 0]]));
    assert.equal(themeFor(tint)["--color-accent"], "#ffc27a");
});

test("colours read from an older poster are not used", () => {
    const read = { of: "https://example.com/a.jpg", tint: "#123456", main: "#654321" };
    assert.equal(colorsOf({ name: "Dune", posterUrl: read.of, posterColors: read }).tint, "#123456");
    assert.notEqual(colorsOf({ name: "Dune", posterUrl: "https://example.com/b.jpg", posterColors: read }).tint, "#123456");
});

test("text on a spine is whichever of dark and light reads better", () => {
    assert.equal(inkOn("#eecb22"), "#17131a");
    assert.equal(inkOn("#1f3a63"), "#ffffff");
});
