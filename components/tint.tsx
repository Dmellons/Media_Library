"use client";
// Gives a page the colours of a poster, or a set of its own. The page itself has them from the
// server, as attributes; the header, the tab bar and open sheets are outside
// it, so they take them from the root element once the page is running.
// (A <style> tag would need the page's nonce: see lib/content-policy.ts.)
import { useLayoutEffect, useMemo } from "react";
import { themeFor, type Theme } from "@/lib/palette";

export function Tint({ color, children }: { color: string; children: React.ReactNode }) {
  const theme = useMemo(() => themeFor(color), [color]);
  return <Themed theme={theme}>{children}</Themed>;
}

export function Themed({ theme, children }: { theme: Theme; children: React.ReactNode }) {
  useLayoutEffect(() => {
    const root = document.documentElement.style;
    const names = Object.keys(theme);
    for (const [name, value] of Object.entries(theme)) root.setProperty(name, value);
    return () => names.forEach((name) => root.removeProperty(name));
  }, [theme]);
  return (
    <div className="contents text-ink" style={theme as React.CSSProperties}>
      <div aria-hidden="true" className="fixed inset-0 -z-10 bg-ground transition-colors duration-500" />
      {children}
    </div>
  );
}
