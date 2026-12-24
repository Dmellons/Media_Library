import type { MetadataRoute } from "next";

/** What a phone needs to put the app on the home screen and open it without the browser's bars. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Media Library",
    short_name: "Library",
    description: "What to watch and play tonight.",
    id: "/",
    start_url: "/",
    display: "standalone",
    background_color: "#151316",
    theme_color: "#151316",
    icons: [
      { src: "/icons/192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Scan something", url: "/shelf/scan" },
      { name: "Game night", url: "/shelf/game-night" },
    ],
  };
}
