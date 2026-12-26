import type { Metadata } from "next";
import Link from "next/link";
import { BUTTON_PRIMARY, BUTTON_QUIET, Empty, PageTitle, SectionTitle } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { photoUrl } from "@/lib/labels";
import { isLego } from "@/lib/lego";
import { moneyLabel } from "@/lib/owned";
import { allThings, type Thing } from "@/lib/things";

export const metadata: Metadata = { title: "Things" };

export default async function Things() {
  const user = await requireUser();
  const all = await allThings(user);
  // Lego has a page of its own. The list for insurance has everything.
  const things = all.filter((t) => !isLego(t));
  const lego = all.length - things.length;
  const groups = new Map<string, Thing[]>();
  for (const t of things) {
    const key = [...groups.keys()].find((k) => k.toLowerCase() === t.category.toLowerCase()) ?? t.category;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const worth = things.reduce((sum, t) => sum + Number(t.value ?? t.purchasePrice ?? 0), 0);
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <PageTitle sub="Guitars, amplifiers, cameras: what your household owns that is not a title.">Things</PageTitle>
      <div className="flex flex-wrap gap-2">
        <Link href="/things/new" className={BUTTON_PRIMARY}>
          Add a thing
        </Link>
        {all.length > 0 && (
          <Link href="/things/print" className={BUTTON_QUIET}>
            List for insurance
          </Link>
        )}
      </div>
      {lego > 0 && (
        <Link href="/lego" className="inline-flex min-h-11 items-center self-start font-semibold underline decoration-line-strong underline-offset-4">
          Lego · {lego} {lego === 1 ? "set" : "sets"}
        </Link>
      )}
      {things.length === 0 && <Empty>Nothing here yet. Add a guitar with a photo of its headstock or serial number.</Empty>}
      {things.length > 0 && (
        <p className="text-muted">
          {things.length} {things.length === 1 ? "thing" : "things"}
          {worth > 0 && `, worth about ${moneyLabel(worth)}`}
        </p>
      )}
      {[...groups].map(([category, list]) => (
        <section key={category}>
          <SectionTitle>{category}</SectionTitle>
          <ul className="divide-y divide-line">
            {list.map((t) => (
              <li key={t.id}>
                <Link href={`/things/${t.id}`} className="flex min-h-16 items-center gap-3.5 py-2">
                  {t.photoIds[0] ? (
                    // eslint-disable-next-line @next/next/no-img-element -- private to the household, so not for next/image
                    <img src={photoUrl(t.photoIds[0])} alt="" loading="lazy" className="size-14 shrink-0 rounded-md object-cover" />
                  ) : (
                    <span aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-md bg-raised text-xl font-black text-muted">
                      {t.name[0].toUpperCase()}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-lg leading-tight font-extrabold tracking-tight">{t.name}</span>
                    <span className="block text-sm text-muted">
                      {[[t.make, t.model].filter(Boolean).join(" ") !== t.name && [t.make, t.model].filter(Boolean).join(" "), t.year, t.lentTo && `${t.lentTo} has it`].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
