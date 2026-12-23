// lib/photo.ts — checking a photo sent from the browser.

/** The largest photo taken. The scan screen shrinks its photos well below this. */
export const PHOTO_MAX_BYTES = 1_000_000;

/** The photo's bytes, or null when it is not a JPEG of a sensible size. */
export async function readPhoto(photo: unknown): Promise<Buffer | null> {
    if (!(photo instanceof Blob) || photo.size < 4 || photo.size > PHOTO_MAX_BYTES) return null;
    const jpeg = Buffer.from(await photo.arrayBuffer());
    return jpeg.readUIntBE(0, 3) === 0xffd8ff ? jpeg : null;
}
