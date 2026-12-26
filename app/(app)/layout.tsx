import Image from "next/image";
import Link from "next/link";
import { BackButton, BottomNav, TopNav } from "@/components/nav";
import { Sheet } from "@/components/sheet";
import { UndoBar } from "@/components/undo";
import { aiConfigured } from "@/lib/ai";
import { requireUser } from "@/lib/auth";
import { requestCount } from "@/lib/friends";
import { firstName, getHousehold } from "@/lib/queries";

const MENU_ROW = "flex min-h-14 flex-col justify-center rounded-md";

// The frame around every signed-in screen: a header, the four tabs, and room
// at the bottom of a phone screen for the tab bar. On a phone the header stays
// in view, and the avatar opens a menu of the screens that are not tabs; on a
// wider screen it goes straight to settings.
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const [household, requests] = await Promise.all([getHousehold(user.householdId), requestCount(user)]);
  const waiting = requests ? `${requests} friend ${requests === 1 ? "request" : "requests"}` : null;
  const avatar = user.avatarUrl ? (
    <Image src={user.avatarUrl} alt="" width={36} height={36} className="rounded-full" />
  ) : (
    <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-full bg-raised font-semibold text-ink">
      {firstName(user.name).slice(0, 1).toUpperCase()}
    </span>
  );
  const menu = [
    { href: "/friends", label: "Friends", about: waiting ?? "What they rated, and who sees your ratings", news: waiting !== null },
    ...(aiConfigured()
      ? [
          { href: "/ask", label: "Ask", about: "Find something you have, in your own words" },
          { href: "/log", label: "Say what happened", about: "Mark what you watched, played or read in one go" },
        ]
      : []),
    { href: "/shelf/scan", label: aiConfigured() ? "Scan a barcode or cover" : "Scan a barcode", about: "Add a Blu-ray, a game disc or a board game" },
    { href: "/shelf/game-night", label: "Game night", about: "What to play, by players and time" },
    { href: "/lego", label: "Lego", about: "Your sets, by theme" },
    { href: "/things", label: "Guitars and other things", about: "What you own, its serial numbers and what it is worth" },
    { href: "/shelf/import", label: "Import games", about: "Steam, PlayStation, Xbox or a list of discs" },
    { href: "/settings", label: "Settings", about: "Your streaming services and household" },
    ...(user.role === "admin" ? [{ href: "/settings/plex", label: "Plex", about: "Sync the server and see requests" }] : []),
  ];

  return (
    <>
      <header className="sticky top-0 z-20 flex items-center gap-x-1 bg-ground px-4 pt-1.5 md:static md:mx-auto md:w-full md:max-w-[1244px] md:gap-x-8 md:px-8 md:pt-3">
        <BackButton />
        <Link href="/" className="inline-flex min-h-11 items-center text-[17px] font-extrabold tracking-tight md:text-lg">
          Media Library
        </Link>
        <TopNav requests={requests} />
        <Link
          href="/settings"
          aria-label={`Settings for ${household.name}`}
          className="ml-auto hidden min-h-11 items-center gap-3 rounded-md text-sm text-muted md:inline-flex"
        >
          <span className="hidden lg:inline">
            {household.name} · {firstName(user.name)}
          </span>
          {avatar}
        </Link>
        <div className="ml-auto md:hidden">
          <Sheet
            label={
              <>
                <span className="relative">
                  {avatar}
                  {waiting && <span className="absolute -top-0.5 -right-0.5 size-3 rounded-full border-2 border-ground bg-accent" />}
                </span>
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </>
            }
            title={household.name}
            buttonLabel={waiting ? `Menu, ${waiting}` : "Menu"}
            buttonClassName="inline-flex min-h-11 items-center gap-1.5 rounded-md text-muted"
          >
            <nav aria-label="More">
              <ul className="flex flex-col divide-y divide-line">
                {menu.map((item) => (
                  <li key={item.href}>
                    <Link href={item.href} className={MENU_ROW}>
                      <span className="font-semibold">{item.label}</span>
                      <span className={`text-sm ${"news" in item && item.news ? "font-semibold text-accent" : "text-muted"}`}>{item.about}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <form action="/api/auth/signout" method="post" className="border-t border-line pt-2">
              <button className="min-h-11 w-full rounded-md text-left text-muted">Sign out</button>
            </form>
          </Sheet>
        </div>
      </header>
      <div aria-hidden="true" className="mx-8 hidden border-b-[3px] border-ink md:mx-auto md:block md:w-[min(100%-4rem,1180px)]" />
      <main className="mx-auto w-full flex-1 px-4 pt-3 pb-28 md:max-w-[1244px] md:px-8 md:pt-8 md:pb-16">{children}</main>
      <UndoBar user={user} />
      <BottomNav />
    </>
  );
}
