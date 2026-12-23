import assert from "node:assert/strict";
import { test } from "node:test";
import { readExtraDigits } from "./barcode-extra";

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const PARITY = ["GGLLL", "GLGLL", "GLLGL", "GLLLG", "LGGLL", "LLGGL", "LLLGG", "LGLGL", "LGLLG", "LLGLG"];

/** A picture with the last guard bar of a barcode, a gap, and the five digits, drawn from the specification. */
function draw(digits: string, { px = 5, gap = 9, tilt = 0, flip = false, noise = 0 } = {}) {
    const sum = (3 * (+digits[0] + +digits[2] + +digits[4]) + 9 * (+digits[1] + +digits[3])) % 10;
    const bars = "101" + "0".repeat(gap) + "1011" + [...digits].map((d, i) => (PARITY[sum][i] === "G" ? G : L)[+d]).join("01");
    const [width, height] = [900, 200];
    const data = new Uint8ClampedArray(width * height * 4);
    const left = 460;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const at = flip ? width - 1 - x : x;
            const place = Math.floor((at - left - (y - 100) * tilt) / px);
            const value = (bars[place] === "1" ? 40 : 210) + ((x * 7919 + y * 104729) % 100) / 100 * noise;
            data.set([value, value, value, 255], (y * width + x) * 4);
        }
    }
    const spot = (x: number) => ({ x: flip ? width - 1 - x : x, y: 100 });
    return readExtraDigits({ data, width, height }, spot(left + 1.5 * px - 92 * px), spot(left + 1.5 * px));
}

test("the five digits are read, whatever they are", () => {
    for (const digits of ["01211", "00711", "99999", "00111", "12345", "67890", "51499"]) assert.equal(draw(digits), digits);
});

test("smaller, wider apart, tilted, upside down and grainy pictures are read", () => {
    assert.equal(draw("01211", { px: 3 }), "01211");
    assert.equal(draw("01211", { px: 2.5, gap: 12 }), "01211");
    assert.equal(draw("01211", { gap: 7 }), "01211");
    assert.equal(draw("01211", { tilt: 0.1 }), "01211");
    assert.equal(draw("01211", { flip: true }), "01211");
    assert.equal(draw("01211", { noise: 40 }), "01211");
});

test("nothing beside the barcode is nothing", () => {
    const [width, height] = [900, 200];
    const blank = new Uint8ClampedArray(width * height * 4).fill(210);
    assert.equal(readExtraDigits({ data: blank, width, height }, { x: 10, y: 100 }, { x: 460, y: 100 }), null);
    // Print that is not a barcode.
    const stripes = Uint8ClampedArray.from(blank, (v, i) => (Math.floor((i >> 2) % width / 11) % 2 ? 30 : v));
    assert.equal(readExtraDigits({ data: stripes, width, height }, { x: 10, y: 100 }, { x: 460, y: 100 }), null);
});
