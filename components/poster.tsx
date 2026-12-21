import { posterSrcSet } from "@/lib/artwork";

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
 * tells the browser how wide that is so it fetches a suitable image.
 */
export function Poster({
  name,
  url,
  sizes,
  className = "",
  showName = false,
  priority = false,
}: {
  name: string;
  url: string | null;
  sizes: string;
  className?: string;
  /** Print the name on the block when there is no artwork. */
  showName?: boolean;
  priority?: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className={`relative aspect-[2/3] shrink-0 overflow-hidden rounded-md ${className}`}
      style={{ background: colorFor(name) }}
    >
      {url ? (
        // Straight from the artwork host, not next/image: see lib/artwork.ts.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          srcSet={posterSrcSet(url)}
          sizes={sizes}
          alt=""
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : undefined}
          decoding="async"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : showName ? (
        <div className="absolute inset-0 flex items-end p-3 font-display text-lg leading-tight font-bold text-white">{name}</div>
      ) : null}
    </div>
  );
}
