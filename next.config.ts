import type { NextConfig } from "next";

// The public address. Behind the two proxies the request's Host can name the
// backend instead (192.168.0.11:4323), and Next.js then rejects every form
// button as a cross-site request unless the public host is listed here.
const publicHosts = ["media.davidmellons.com"];
if (process.env.APP_URL) {
  try {
    publicHosts.push(new URL(process.env.APP_URL).host);
  } catch {
    // A malformed APP_URL is reported by the sign-in code, which also uses it.
  }
}

const nextConfig: NextConfig = {
  // Every page is per-user and reads the session cookie, so there is nothing
  // to prerender; pages render on request.
  poweredByHeader: false,
  // The dev server prints every server action's arguments, and one of them is
  // a PlayStation sign-in code (app/import-actions.ts).
  logging: { serverFunctions: false },
  experimental: {
    serverActions: { allowedOrigins: [...new Set(publicHosts)] },
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "image.tmdb.org" },
      { protocol: "https", hostname: "images.igdb.com" },
      { protocol: "https", hostname: "cf.geekdo-images.com" },
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
