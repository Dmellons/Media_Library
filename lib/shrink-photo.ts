// lib/shrink-photo.ts — makes a photo small enough to send. It runs in the browser.

/** The longest side, in pixels: enough for small lettering, and quick to send. */
const PHOTO_SIZE = 1280;
/** Below the megabyte a server action takes, and what lib/photo.ts allows. */
const MOST_BYTES = 900_000;

/** A picture as a JPEG small enough to send. Null when the browser cannot make one. */
export async function toPhoto(source: CanvasImageSource, width: number, height: number, size = PHOTO_SIZE): Promise<Blob | null> {
    if (!width || !height) return null;
    const scale = Math.min(1, size / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    canvas.getContext("2d")?.drawImage(source, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.6, 0.4]) {
        const photo = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        if (!photo || photo.size < MOST_BYTES) return photo;
    }
    return null;
}

/** The same for a picture chosen from the phone. */
export async function fileToPhoto(file: File, size = PHOTO_SIZE): Promise<Blob | null> {
    const picture = await createImageBitmap(file).catch(() => null);
    const photo = picture && (await toPhoto(picture, picture.width, picture.height, size));
    picture?.close();
    return photo;
}
