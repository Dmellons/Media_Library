import type { Metadata } from "next";
import Link from "next/link";
import { ByRebrickable, SetPicture } from "@/components/lego";
import { BUTTON_PRIMARY, Empty, PageTitle, SectionTitle } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { photoUrl } from "@/lib/labels";
import { isLego, mainTheme, piecesLabel } from "@/lib/lego";
import { allThings, type Thing } from "@/lib/things";

export const metadata: Metadata = { title: "Lego" };

export default async function Lego() {
  const user = await requireUser();
  const sets = (await allThings(user)).filter(isLego);
  const themes = new Map<string, Thing[]>();
  for (const s of sets) {
    const theme = mainTheme(s.lego?.theme ?? null) ?? "Other sets";
    themes.set(theme, [...(themes.get(theme) ?? []), s]);
  }
  const pieces = sets.reduce((sum, s) => sum + (s.lego?.pieces ?? 0), 0);
  return (
    <div className="flex flex-col gap-6">
      <PageTitle sub={sets.length > 0 && [`${sets.length} ${sets.length === 1 ? "set" : "sets"}`, pieces > 0 && piecesLabel(pieces)].filter(Boolean).join(", ")}>Lego</PageTitle>
      <Link href="/lego/add" className={`${BUTTON_PRIMARY} self-start`}>
        Add a set
      </Link>
      {sets.length === 0 && <Empty>No sets yet. Add one by the number on its box.</Empty>}
      {[...themes]
        .sort(([a], [b]) => Number(a === "Other sets") - Number(b === "Other sets") || a.localeCompare(b))
        .map(([theme, list]) => (
          <section key={theme} className="flex flex-col gap-3">
            <SectionTitle>{theme}</SectionTitle>
            <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-5">
              {list.map((s) => (
                <li key={s.id}>
                  <Link href={`/things/${s.id}`} className="flex flex-col gap-2">
                    <SetPicture set={{ name: s.name, imageUrl: s.lego?.imageUrl ?? null }} photoUrl={s.photoIds[0] && photoUrl(s.photoIds[0])} className="aspect-square w-full" />
                    <span>
                      <span className="block leading-tight font-extrabold tracking-tight">{s.name}</span>
                      <span className="block text-sm text-muted">{[s.model, s.year, s.lentTo && `${s.lentTo} has it`].filter(Boolean).join(" · ")}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      {sets.some((s) => s.lego) && <ByRebrickable />}
    </div>
  );
}
