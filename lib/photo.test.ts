import assert from "node:assert/strict";
import { test } from "node:test";
import { PHOTO_MAX_BYTES, readPhoto } from "./photo";

const JPEG_START = [0xff, 0xd8, 0xff, 0xe0];

test("a JPEG is read as its bytes", async () => {
    assert.deepEqual(await readPhoto(new Blob([new Uint8Array(JPEG_START)])), Buffer.from(JPEG_START));
});

test("anything else is refused", async () => {
    const tooBig = new Uint8Array(PHOTO_MAX_BYTES + 1);
    tooBig.set(JPEG_START);
    for (const photo of [null, "photo", new Blob([]), new Blob(["<html></html>"]), new Blob([tooBig])]) {
        assert.equal(await readPhoto(photo), null);
    }
});
