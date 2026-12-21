import Image from "next/image";
import Link from "next/link";
import { BottomNav, TopNav } from "@/components/nav";
import { requireUser } from "@/lib/auth";
import { firstName, getHousehold } from "@/lib/queries";

// The frame around every signed-in screen: a header, the four tabs, and room
// at the bottom of a phone screen for the tab bar.
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const household = await getHousehold(user.householdId);

  return (
    <>
      <header className="flex items-center gap-x-7 gap-y-3 border-b border-line px-4 py-2 md:px-8 md:py-3">
        <Link href="/" className="inline-flex min-h-11 items-center font-display text-xl font-bold">
          Media Library
        </Link>
        <TopNav />
        <Link
          href="/settings"
          aria-label={`Settings for ${household.name}`}
          className="ml-auto inline-flex min-h-11 items-center gap-3 rounded-lg text-sm text-muted"
        >
          <span className="hidden md:inline">
            {household.name} · {firstName(user.name)}
          </span>
          {user.avatarUrl ? (
            <Image src={user.avatarUrl} alt="" width={36} height={36} className="rounded-full" />
          ) : (
            <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-full bg-raised font-semibold text-ink">
              {firstName(user.name).slice(0, 1).toUpperCase()}
            </span>
          )}
        </Link>
      </header>
      <main className="mx-auto w-full max-w-[1180px] flex-1 px-4 pt-5 pb-28 md:p-8">{children}</main>
      <BottomNav />
    </>
  );
}
