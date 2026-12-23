// Pieces the friends screens share.
import Image from "next/image";
import Link from "next/link";
import { metaLine } from "@/lib/labels";
import type { sharedRatings } from "@/lib/friends";
import { Poster } from "./poster";
import { CARD } from "./ui";

export function Avatar({ name, url, size = 40 }: { name: string; url: string | null; size?: number }) {
  return url ? (
    <Image src={url} alt="" width={size} height={size} className="shrink-0 rounded-full" />
  ) : (
    <span aria-hidden="true" style={{ width: size, height: size }} className="flex shrink-0 items-center justify-center rounded-full bg-raised font-semibold">
      {name.trim().slice(0, 1).toUpperCase()}
    </span>
  );
}

/** Ratings friends shared, each leading to its title. `showName` says whose each one is. */
export function RatingList({ rows, showName = false }: { rows: Awaited<ReturnType<typeof sharedRatings>>; showName?: boolean }) {
  return (
    <ul className={`${CARD} divide-y divide-line px-3 md:px-4`}>
      {rows.map((r) => (
        <li key={`${r.friendId}${r.titleId}`}>
          <Link href={`/title/${r.titleId}`} className="flex items-center gap-3 py-3">
            <Poster name={r.name} url={r.posterUrl} sizes="40px" className="w-10" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{r.name}</div>
              <div className="truncate text-[13px] text-muted">{showName ? r.friendName : metaLine(r)}</div>
            </div>
            <div className="shrink-0 text-right">
              <div className="font-display text-lg leading-tight font-bold">
                {r.rating}
                <span className="text-[13px] font-medium text-muted"> / 10</span>
              </div>
              {r.myRating && <div className="text-[13px] text-muted">You: {r.myRating}</div>}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
