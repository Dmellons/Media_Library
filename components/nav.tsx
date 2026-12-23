"use client";
// The four screens, as a tab bar along the bottom on phones and a row in the
// header on wider screens. The phone's bar also holds search, and its header
// has a way back from every screen that is not a tab.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { parentOf } from "@/lib/parent";
import { SearchButton } from "./search";

const TABS = [
  { href: "/", label: "Tonight", icon: "M3 11l9-8 9 8M5 10v10h14V10" },
  { href: "/library", label: "Library", icon: "M4 5h16M4 12h16M4 19h16" },
  { href: "/shelf", label: "Shelf", icon: "M4 4v16M9 4v16M14 6l5 14M3 20h18" },
  { href: "/discover", label: "Discover", icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z" },
];
const SEARCH_ICON = "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.5-4.5";
const BACK_ICON = "M15 5l-7 7 7 7";
const TAB = "flex min-h-14 flex-1 flex-col items-center justify-center gap-1 rounded-[10px] text-xs font-semibold";

function Icon({ path }: { path: string }) {
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </svg>
  );
}

function useActive() {
  const pathname = usePathname();
  return (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));
}

/** The tabs, and Friends, which on a phone is in the menu behind the avatar. */
export function TopNav({ requests }: { requests: number }) {
  const active = useActive();
  return (
    <nav aria-label="Main" className="hidden flex-1 gap-1.5 md:flex">
      {[...TABS, { href: "/friends", label: "Friends" }].map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={active(tab.href) ? "page" : undefined}
          className={`inline-flex min-h-11 items-center rounded-lg px-4 font-medium ${
            active(tab.href) ? "bg-raised text-white" : "text-ink-soft hover:bg-surface"
          }`}
        >
          {tab.label}
          {tab.href === "/friends" && requests > 0 && (
            <span className="ml-2 inline-flex min-w-5 justify-center rounded-full bg-accent px-1.5 text-xs font-semibold text-on-accent">
              {requests}
              <span className="sr-only"> waiting for an answer</span>
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}

export function BottomNav() {
  const active = useActive();
  const tabs = TABS.map((tab) => (
    <Link key={tab.href} href={tab.href} aria-current={active(tab.href) ? "page" : undefined} className={`${TAB} ${active(tab.href) ? "text-accent" : "text-muted"}`}>
      <Icon path={tab.icon} />
      {tab.label}
    </Link>
  ));
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-[#14171c] px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] md:hidden"
    >
      {tabs.slice(0, 2)}
      {/* In the middle, where either thumb reaches it. */}
      <SearchButton className={`${TAB} text-ink`}>
        <Icon path={SEARCH_ICON} />
        Search
      </SearchButton>
      {tabs.slice(2)}
    </nav>
  );
}

/** Whether going back stays inside this app. Browsers without the Navigation API are judged by where the page was opened from. */
function canGoBack(): boolean {
  const { navigation } = window as { navigation?: { canGoBack: boolean } };
  if (navigation) return navigation.canGoBack;
  return window.history.length > 1 && document.referrer.startsWith(window.location.origin);
}

/** On a phone, the way back from a screen that is not one of the tabs. */
export function BackButton() {
  const pathname = usePathname();
  const router = useRouter();
  const parent = parentOf(pathname);
  if (!parent) return null;
  return (
    <button
      type="button"
      aria-label="Back"
      onClick={() => (canGoBack() ? router.back() : router.push(parent))}
      className="-ml-3 inline-flex size-11 items-center justify-center rounded-lg text-ink-soft md:hidden"
    >
      <Icon path={BACK_ICON} />
    </button>
  );
}
