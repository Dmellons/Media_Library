"use client";
// The four screens, as a tab bar along the bottom on phones and a row in the
// header on wider screens.
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/", label: "Tonight", icon: "M3 11l9-8 9 8M5 10v10h14V10" },
  { href: "/library", label: "Library", icon: "M4 5h16M4 12h16M4 19h16" },
  { href: "/shelf", label: "Shelf", icon: "M4 4v16M9 4v16M14 6l5 14M3 20h18" },
  { href: "/discover", label: "Discover", icon: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.5-4.5" },
];

function useActive() {
  const pathname = usePathname();
  return (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));
}

export function TopNav() {
  const active = useActive();
  return (
    <nav aria-label="Main" className="hidden flex-1 gap-1.5 md:flex">
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={active(tab.href) ? "page" : undefined}
          className={`inline-flex min-h-11 items-center rounded-lg px-4 font-medium ${
            active(tab.href) ? "bg-raised text-white" : "text-ink-soft hover:bg-surface"
          }`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

export function BottomNav() {
  const active = useActive();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-[#14171c] px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] md:hidden"
    >
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={active(tab.href) ? "page" : undefined}
          className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-1 rounded-[10px] text-xs font-semibold ${
            active(tab.href) ? "text-accent" : "text-muted"
          }`}
        >
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d={tab.icon} />
          </svg>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
