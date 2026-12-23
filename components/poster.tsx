import { isBoxCover, posterSrcSet } from "@/lib/artwork";

// A title with no artwork still gets a block of its own colour, so a list
// never has holes in it.
const COLORS = ["#8a5a2b", "#1f5f74", "#2f5d50", "#7a3e55", "#6b2e2e", "#3f4a7a", "#4e6b2e", "#5a4630"];

function colorFor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  return COLORS[hash % COLORS.length];
}

/**
 * Artwork in a 2:3 frame. Give the frame its width with `className`; `sizes`
 * tells the browser how wide that is so it fetches a suitable image. A board
 * game's box is any shape, so its cover is shown whole instead of filling the
 * frame.
 */
export function Poster({
  name,
  url,
  fullUrl,
  sizes,
  className = "",
  showName = false,
  priority = false,
  square = false,
}: {
  name: string;
  url: string | null;
  /** The board game cover at full size (`details.imageUrl`), for a frame wider than a list's. */
  fullUrl?: string;
  sizes: string;
  className?: string;
  /** Print the name on the block when there is no artwork. */
  showName?: boolean;
  priority?: boolean;
  /** A square frame, which suits a board game's box. */
  square?: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className={`relative ${square ? "aspect-square" : "aspect-[2/3]"} shrink-0 overflow-hidden rounded-md ${className}`}
      style={{ background: colorFor(name) }}
    >
      {url ? (
        // Straight from the artwork host, not next/image: see lib/artwork.ts.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          srcSet={posterSrcSet(url, fullUrl)}
          sizes={sizes}
          alt=""
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : undefined}
          decoding="async"
          referrerPolicy="no-referrer"
          className={`absolute inset-0 h-full w-full ${isBoxCover(url) ? "object-contain" : "object-cover"}`}
        />
      ) : showName ? (
        <div className="absolute inset-0 flex items-end p-3 font-display text-lg leading-tight font-bold text-white">{name}</div>
      ) : null}
    </div>
  );
}
