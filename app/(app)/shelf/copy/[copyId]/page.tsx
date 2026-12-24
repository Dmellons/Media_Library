import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { removeCopy } from "@/app/actions";
import { saveCopyDetails } from "@/app/shelf-actions";
import { AddPhoto } from "@/components/add-photo";
import { CopyPhotos } from "@/components/copy-photo";
import { OwnedFields } from "@/components/owned-fields";
import { Submit } from "@/components/submit";
import { BUTTON_PRIMARY, BUTTON_QUIET, FIELD, PageTitle, SectionTitle } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { copyLabel, today } from "@/lib/labels";
import { boxOf, getCopy, getTitle } from "@/lib/queries";

export const metadata: Metadata = { title: "A copy" };

export default async function Copy({ params }: PageProps<"/shelf/copy/[copyId]">) {
  const user = await requireUser();
  const copy = await getCopy(user, (await params).copyId);
  if (!copy) notFound();
  const [title, { box, inside }] = await Promise.all([copy.titleId ? getTitle(copy.titleId) : null, boxOf(user, copy)]);
  const name = title?.name ?? copy.label ?? "Unidentified";
  return (
    <div className="flex max-w-xl flex-col gap-7">
      <PageTitle sub={`Your ${copyLabel(copy)}${inside.length ? `, a box of ${inside.length}` : ""}`}>{name}</PageTitle>
      <p className="flex flex-wrap gap-2">
        {title && (
          <Link href={`/title/${title.id}`} className={BUTTON_QUIET}>
            About {title.name}
          </Link>
        )}
        {box && (
          <Link href={`/shelf/copy/${box.id}`} className={BUTTON_QUIET}>
            In {box.label ?? "a box"}
          </Link>
        )}
        {!title && inside.length === 0 && (
          <Link href={`/shelf/match/${copy.id}`} className={BUTTON_QUIET}>
            Say which title it is
          </Link>
        )}
      </p>

      {inside.length > 0 && (
        <section className="flex flex-col gap-2">
          <SectionTitle>In the box</SectionTitle>
          <ul className="divide-y divide-line">
            {inside.map((c) => (
              <li key={c.id}>
                <Link href={`/title/${c.titleId}`} className="flex min-h-12 items-center font-semibold">
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <SectionTitle>Photos</SectionTitle>
        <div className="flex flex-wrap gap-2 empty:hidden">
          <CopyPhotos ids={copy.photoIds} of={name} className="h-32 w-24" />
        </div>
        <AddPhoto of={{ copyId: copy.id }} />
      </section>

      <section className="flex flex-col gap-3">
        <SectionTitle>Details</SectionTitle>
        <form key={JSON.stringify([copy.lentTo, copy.edition, copy.purchasePrice])} action={saveCopyDetails} className="flex flex-col gap-4">
          <input type="hidden" name="copyId" value={copy.id} />
          {!title && (
            <label className="flex flex-col gap-1 text-sm text-muted">
              Name
              <input name="label" required maxLength={200} defaultValue={copy.label ?? ""} className={FIELD} />
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm text-muted">
            Edition
            <input name="edition" maxLength={200} defaultValue={copy.edition ?? ""} className={FIELD} />
          </label>
          <OwnedFields of={copy} today={today()} />
          <Submit pendingLabel="Saving…" className={BUTTON_PRIMARY}>
            Save
          </Submit>
        </form>
      </section>

      <form action={removeCopy}>
        <input type="hidden" name="copyId" value={copy.id} />
        <input type="hidden" name="then" value="shelf" />
        <Submit className="min-h-11 text-muted underline">{inside.length ? "Remove the box and everything in it" : "Remove this copy"}</Submit>
      </form>
    </div>
  );
}
