import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { removeFriend } from "@/app/friend-actions";
import { Avatar, RatingList } from "@/components/friends";
import { Sheet } from "@/components/sheet";
import { Submit } from "@/components/submit";
import { BUTTON_PRIMARY, BUTTON_QUIET, Chip, ChipRow, Empty } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getFriend, SHARED_PAGE, sharedRatings, type SharedSort } from "@/lib/friends";
import { firstName } from "@/lib/queries";

export async function generateMetadata({ params }: PageProps<"/friends/[id]">): Promise<Metadata> {
  const friend = await getFriend(await requireUser(), (await params).id);
  return { title: friend?.name ?? "Not found" };
}

export default async function Friend({ params, searchParams }: PageProps<"/friends/[id]">) {
  const user = await requireUser();
  const friend = await getFriend(user, (await params).id);
  if (!friend) notFound();
  const query = await searchParams;
  const sort: SharedSort = query.sort === "rating" ? "rating" : "recent";
  const shown = Math.min(Math.max(Math.trunc(Number(query.n)) || SHARED_PAGE, SHARED_PAGE), 600);
  const rows = await sharedRatings(user, { friendId: friend.id, sort, limit: shown + 1 });
  const more = rows.length > shown && shown < 600;
  const href = (s: SharedSort, n?: number) => {
    const next = new URLSearchParams({ ...(s === "rating" ? { sort: s } : {}), ...(n ? { n: String(n) } : {}) });
    return `/friends/${friend.id}${next.size ? `?${next}` : ""}`;
  };

  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <div className="flex items-center gap-4">
        <Avatar name={friend.name} url={friend.avatarUrl} size={56} />
        <h1 className="min-w-0 font-display text-3xl leading-tight font-bold break-words">{friend.name}</h1>
      </div>

      {rows.length === 0 ? (
        <Empty>{firstName(friend.name)} hasn&apos;t shared any ratings yet.</Empty>
      ) : (
        <>
          <ChipRow label="Sort by">
            <Chip href={href("recent")} active={sort === "recent"}>
              Latest
            </Chip>
            <Chip href={href("rating")} active={sort === "rating"}>
              Highest rated
            </Chip>
          </ChipRow>
          <RatingList rows={rows.slice(0, shown)} />
          {more && (
            <Link href={href(sort, shown + SHARED_PAGE)} scroll={false} className={BUTTON_QUIET}>
              Show more
            </Link>
          )}
        </>
      )}

      <div className="border-t border-line pt-4">
        <Sheet label="Remove friend" title={`Remove ${friend.name}?`} buttonClassName="min-h-11 text-[13px] text-muted underline">
          <form action={removeFriend} className="flex flex-col gap-4">
            <input type="hidden" name="userId" value={friend.id} />
            <input type="hidden" name="then" value="friends" />
            <p className="text-ink-soft">You&apos;ll stop seeing each other&apos;s ratings. To undo it, one of you has to send a new request.</p>
            <Submit className={BUTTON_PRIMARY}>Remove friend</Submit>
          </form>
        </Sheet>
      </div>
    </div>
  );
}
