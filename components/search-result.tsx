// One search result on Discover: what it is, whether the household has it, and
// a button that adds it to the queue.
import Link from "next/link";
import { addTitle } from "@/app/actions";
import { KIND_LABELS, STATUS_LABELS, copyLabel, onServices } from "@/lib/labels";
import type { SearchResult as Result } from "@/lib/search";
import { Poster } from "./poster";
import { Submit } from "./submit";
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD, ServiceBadges, Tag } from "./ui";

const COLUMN_TITLE = "text-xs font-semibold tracking-wider text-muted uppercase";

function openHref(r: Result): string {
  if (r.titleId) return `/title/${r.titleId}`;
  return `/discover/open?${new URLSearchParams({ kind: r.kind, source: r.source, sourceId: r.sourceId, name: r.name })}`;
}

export function SearchResult({ result: r }: { result: Result }) {
  const isGame = r.kind === "video_game";
  const owned = [...new Set(r.copies.map(copyLabel))];
  return (
    <li className={`${CARD} flex flex-col gap-3 p-3 md:flex-row md:items-center md:gap-5 md:p-4`}>
      <Link href={openHref(r)} prefetch={false} className="flex min-w-0 flex-1 items-center gap-3 md:gap-5">
        <Poster name={r.name} url={r.posterUrl} sizes="56px" className="w-14" />
        <div className="min-w-0">
          <div className="font-semibold md:text-base">{r.name}</div>
          <div className="text-[13px] text-muted">
            {KIND_LABELS[r.kind]}
            {r.year ? ` · ${r.year}` : ""}
          </div>
          {r.note && <div className="text-[13px] text-muted">{r.note}</div>}
        </div>
      </Link>
      <div className="grid grid-cols-2 gap-3 md:w-[420px] md:shrink-0">
        <div>
          <div className={COLUMN_TITLE}>Owned</div>
          {owned.length ? (
            <div className="mt-1 flex flex-wrap gap-1.5">
              {owned.map((o) => (
                <Tag key={o}>{o}</Tag>
              ))}
            </div>
          ) : (
            <div className="text-sm text-muted">Not owned</div>
          )}
        </div>
        {onServices(r.kind) && (
          <div>
            <div className={COLUMN_TITLE}>{isGame ? "Included with" : "Streaming on"}</div>
            {r.services.length ? (
              <div className="mt-1">
                <ServiceBadges services={r.services.slice(0, 5)} />
              </div>
            ) : (
              <div className="text-sm text-muted">{isGame ? "No subscription" : "Not streaming"}</div>
            )}
          </div>
        )}
      </div>
      {r.tracked ? (
        <Link href={openHref(r)} className={`${BUTTON_QUIET} md:w-36 md:shrink-0`}>
          {STATUS_LABELS[r.status ?? "none"]}
        </Link>
      ) : (
        <form action={addTitle} className="md:w-36 md:shrink-0">
          <input type="hidden" name="kind" value={r.kind} />
          <input type="hidden" name="source" value={r.source} />
          <input type="hidden" name="sourceId" value={r.sourceId} />
          <input type="hidden" name="name" value={r.name} />
          <input type="hidden" name="status" value="queued" />
          <Submit className={`${BUTTON_PRIMARY} w-full`}>Add to queue</Submit>
        </form>
      )}
    </li>
  );
}
