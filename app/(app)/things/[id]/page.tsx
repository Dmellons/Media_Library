import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { removeThing } from "@/app/shelf-actions";
import { AddPhoto } from "@/components/add-photo";
import { CopyPhotos } from "@/components/copy-photo";
import { Submit } from "@/components/submit";
import { ThingForm } from "@/components/thing-form";
import { CARD, PageTitle, SectionTitle } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { today } from "@/lib/labels";
import { categoriesOf, getThing } from "@/lib/things";

export const metadata: Metadata = { title: "A thing" };

export default async function OneThing({ params, searchParams }: PageProps<"/things/[id]">) {
  const user = await requireUser();
  const thing = await getThing(user, (await params).id);
  if (!thing) notFound();
  return (
    <div className="flex max-w-xl flex-col gap-7">
      <PageTitle sub={[thing.category, thing.year, thing.serial && `serial ${thing.serial}`].filter(Boolean).join(" · ")}>{thing.name}</PageTitle>
      <section className="flex flex-col gap-3">
        <SectionTitle>Photos</SectionTitle>
        {(await searchParams).photos === "lost" && (
          <p role="alert" className={`${CARD} border border-line-strong px-4 py-3`}>
            It is saved, but not every photo could be. Add the missing ones here.
          </p>
        )}
        <div className="flex flex-wrap gap-2 empty:hidden">
          <CopyPhotos ids={thing.photoIds} of={thing.name} className="size-28" />
        </div>
        <AddPhoto of={{ thingId: thing.id }} />
      </section>
      <section className="flex flex-col gap-3">
        <SectionTitle>Details</SectionTitle>
        <ThingForm key={thing.updatedAt.getTime()} thing={thing} categories={await categoriesOf(user)} reads={false} today={today()} />
      </section>
      <form action={removeThing}>
        <input type="hidden" name="thingId" value={thing.id} />
        <Submit className="min-h-11 text-muted underline">Remove it</Submit>
      </form>
    </div>
  );
}
