import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { matchCopy, removeCopy } from "@/app/actions";
import { PoweredByBgg } from "@/components/bgg";
import { CopyPhotos } from "@/components/copy-photo";
import { Poster } from "@/components/poster";
import { Submit } from "@/components/submit";
import { BUTTON_PRIMARY, CARD, Empty, FIELD, PageTitle } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { kindOfFormat } from "@/lib/barcode";
import { candidatesFor } from "@/lib/barcode-lookup";
import { KIND_LABELS, copyLabel } from "@/lib/labels";
import { getCopy } from "@/lib/queries";

export const metadata: Metadata = { title: "Match a copy" };

/** Says which title a copy saved with just a name is. */
export default async function MatchCopy({ params, searchParams }: PageProps<"/shelf/match/[copyId]">) {
  const user = await requireUser();
  const copy = await getCopy(user, (await params).copyId);
  if (!copy) notFound();
  if (copy.titleId) redirect(`/title/${copy.titleId}`);
  const asked = (await searchParams).q;
  const q = ((Array.isArray(asked) ? asked[0] : asked) ?? copy.label ?? "").trim().slice(0, 100);
  const kind = kindOfFormat(copy.format);
  const { candidates, failed } = q.length >= 2 ? await candidatesFor(q, kind) : { candidates: [], failed: false };

  return (
    <div className="flex max-w-xl flex-col gap-5">
      <PageTitle sub={`Saved as “${copy.label ?? "Unidentified"}” · ${copyLabel(copy)}`}>Which title is it?</PageTitle>
      {copy.photoIds.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <CopyPhotos ids={copy.photoIds} of={copy.label ?? "this copy"} className="h-40 w-28" />
        </div>
      )}
      <Link href={`/shelf/copy/${copy.id}`} className="inline-flex min-h-11 items-center self-start text-muted underline">
        Its details, photos and who has it
      </Link>
      <form role="search" className="flex gap-2">
        <input key={q} type="search" name="q" defaultValue={q} aria-label="Search for the title" enterKeyHint="search" className={FIELD} />
        <button className={`${BUTTON_PRIMARY} shrink-0`}>Search</button>
      </form>

      {failed && (
        <p role="alert" className={`${CARD} border border-line-strong px-4 py-3 text-sm`}>
          {kind === "board_game" ? "BoardGameGeek" : kind === "book" ? "Open Library" : "The search"} could not be reached just now. Search again in a moment.
        </p>
      )}
      {!failed && candidates.length === 0 && <Empty>{q.length < 2 ? "Type at least two letters." : `Nothing found for “${q}”. Try fewer words.`}</Empty>}
      {candidates.length > 0 && (
        <ul className="flex flex-col gap-2">
          {candidates.map((c) => (
            <li key={c.sourceId + c.kind}>
              <form action={matchCopy}>
                <input type="hidden" name="copyId" value={copy.id} />
                {/* Open Library cannot always tell a graphic novel from a book; the copy's format can. */}
                <input type="hidden" name="kind" value={c.source === "openlibrary" && copy.format === "graphic_novel" ? "comic" : c.kind} />
                <input type="hidden" name="source" value={c.source} />
                <input type="hidden" name="sourceId" value={c.sourceId} />
                <input type="hidden" name="name" value={c.name} />
                <Submit className={`${CARD} flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left`}>
                  <Poster name={c.name} url={c.posterUrl} sizes="40px" className="w-10" />
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold">{c.name}</span>
                    <span className="text-muted">
                      {c.year ? ` (${c.year})` : ""} · {[KIND_LABELS[c.kind], c.by].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="text-sm font-semibold text-accent">This one</span>
                </Submit>
              </form>
            </li>
          ))}
        </ul>
      )}
      {kind === "board_game" && candidates.length > 0 && <PoweredByBgg />}

      <form action={removeCopy} className="border-t border-line pt-4">
        <input type="hidden" name="copyId" value={copy.id} />
        <input type="hidden" name="then" value="shelf" />
        <Submit className="min-h-11 text-sm text-muted underline">Remove it from the shelf</Submit>
      </form>
    </div>
  );
}
