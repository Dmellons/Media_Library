import Image from "next/image";

// A streaming or game service's logo. TMDB supplies logos for streaming
// services; Game Pass and PS Plus have none, so they get a tile in their
// brand's colour with a short mark instead.

function fallback(name: string): { mark: string; bg: string } {
  const n = name.toLowerCase();
  if (n.includes("game pass")) return { mark: n.startsWith("pc") ? "PC" : "GP", bg: "#107c10" };
  if (n.includes("ps plus") || n.includes("playstation")) {
    const tier = n.includes("premium") ? "P" : n.includes("extra") ? "X" : n.includes("essential") ? "E" : "";
    return { mark: `PS${tier ? `+${tier}` : "+"}`, bg: "#0070d1" };
  }
  const words = name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  return { mark: (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2)).toUpperCase(), bg: "#3a404b" };
}

export function ServiceLogo({ name, logoUrl, size = 32 }: { name: string; logoUrl: string | null; size?: number }) {
  if (logoUrl) {
    return (
      <Image
        src={logoUrl}
        alt=""
        width={size}
        height={size}
        unoptimized
        className="shrink-0 rounded-md"
        style={{ width: size, height: size }}
      />
    );
  }
  const { mark, bg } = fallback(name);
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-md font-display font-bold text-white"
      style={{ width: size, height: size, background: bg, fontSize: Math.round(size * (mark.length > 3 ? 0.28 : 0.36)) }}
    >
      {mark}
    </span>
  );
}
