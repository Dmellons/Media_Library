// TMDB and IGDB both serve ready-made sizes of their artwork, so the browser
// can pick one and download it from them directly. Sending it through Next's
// image resizer made this server open dozens of connections at once, which it
// cannot do in time: covers then hit the resizer's 7 second limit.

const TMDB = /^(https:\/\/image\.tmdb\.org\/t\/p\/)[^/]+(\/.+)$/;
const IGDB = /^(https:\/\/images\.igdb\.com\/igdb\/image\/upload\/)t_[^/]+(\/.+)$/;

const TMDB_POSTERS: [size: string, width: number][] = [["w92", 92], ["w185", 185], ["w342", 342], ["w500", 500]];
const IGDB_COVERS: [size: string, width: number][] = [["t_cover_small", 90], ["t_cover_big", 264], ["t_cover_big_2x", 528]];

/** BoardGameGeek's host. Its links are signed, so no other size can be asked for by changing one. */
const GEEK = "https://cf.geekdo-images.com/";
export const isBoxCover = (url: string) => url.startsWith(GEEK);

/**
 * The sizes a poster comes in, or undefined when its host has only the one.
 * BoardGameGeek has a cover 150 pixels tall and the original, often several
 * megabytes, so only a screen that passes `fullUrl` goes through the resizer.
 */
export function posterSrcSet(url: string, fullUrl?: string): string | undefined {
    if (fullUrl && isBoxCover(fullUrl)) {
        const resized = [384, 640].map((width) => `/_next/image?${new URLSearchParams({ url: fullUrl, w: String(width), q: "75" })} ${width}w`);
        return [`${url} 150w`, ...resized].join(", ");
    }
  const poster = TMDB.exec(url);
  if (poster) return list(poster, TMDB_POSTERS);
  const cover = IGDB.exec(url);
  return cover ? list(cover, IGDB_COVERS) : undefined;
}

function list(match: RegExpExecArray, sizes: [string, number][]): string {
  return sizes.map(([size, width]) => `${match[1]}${size}${match[2]} ${width}w`).join(", ");
}
