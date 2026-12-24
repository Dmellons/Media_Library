import type { Metadata } from "next";
import Link from "next/link";
import { PrintButton } from "@/components/print-button";
import { BUTTON_QUIET, Empty, PageTitle } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dateLabel, photoUrl, today } from "@/lib/labels";
import { CONDITIONS, moneyLabel } from "@/lib/owned";
import { getHousehold } from "@/lib/queries";
import { allThings } from "@/lib/things";

export const metadata: Metadata = { title: "List for insurance" };

/** Everything with its photos and serial numbers, laid out for paper or a PDF. */
export default async function PrintThings() {
  const user = await requireUser();
  const [things, household] = await Promise.all([allThings(user), getHousehold(user.householdId)]);
  const worth = things.reduce((sum, t) => sum + Number(t.value ?? 0), 0);
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageTitle sub={`${household.name}, ${dateLabel(today())}. ${things.length} ${things.length === 1 ? "item" : "items"}${worth ? `, ${moneyLabel(worth)} to replace` : ""}.`}>What we own</PageTitle>
      <div className="flex flex-wrap gap-2 print:hidden">
        <PrintButton />
        {/* A file, not a page. */}
        <a href="/api/things/csv" download className={BUTTON_QUIET}>
          Spreadsheet
        </a>
        <Link href="/things" className="inline-flex min-h-11 items-center px-3 text-muted underline">
          Back
        </Link>
      </div>
      {things.length === 0 && <Empty>Nothing to list yet.</Empty>}
      <ul className="divide-y divide-line-strong">
        {things.map((t) => {
          const facts: [string, string | null | undefined][] = [
            ["What", t.category],
            ["Make and model", [t.make, t.model].filter(Boolean).join(" ")],
            ["Serial number", t.serial],
            ["Year", t.year ? String(t.year) : null],
            ["Condition", t.condition && CONDITIONS[t.condition]],
            ["Bought", [dateLabel(t.purchaseDate), t.purchaseLocation, moneyLabel(t.purchasePrice)].filter(Boolean).join(", ")],
            ["To replace", moneyLabel(t.value)],
            ["Notes", t.notes],
          ];
          return (
            <li key={t.id} className="flex break-inside-avoid flex-col gap-3 py-5">
              <h2 className="text-xl font-extrabold">{t.name}</h2>
              <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1">
                {facts.map(([name, value]) => value && [<dt key={name} className="text-muted">{name}</dt>, <dd key={`${name}:`} className="break-words whitespace-pre-line">{value}</dd>])}
              </dl>
              <div className="flex flex-wrap gap-2 empty:hidden">
                {t.photoIds.map((id) => (
                  // eslint-disable-next-line @next/next/no-img-element -- private to the household, so not for next/image
                  <img key={id} src={photoUrl(id)} alt="" className="h-40 rounded-md" />
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
