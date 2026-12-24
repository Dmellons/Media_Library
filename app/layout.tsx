import type { Metadata, Viewport } from "next";
import { Libre_Franklin } from "next/font/google";
import "./globals.css";

const franklin = Libre_Franklin({ variable: "--font-franklin", subsets: ["latin", "latin-ext"] });

export const metadata: Metadata = {
  title: { template: "%s · Media Library", default: "Media Library" },
  appleWebApp: { title: "Library", statusBarStyle: "black" },
  description: "Track what you watch and play, see where it's available, and find what to pick next.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Lets the bottom tab bar clear the home indicator on phones.
  viewportFit: "cover",
  themeColor: "#151316",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${franklin.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
