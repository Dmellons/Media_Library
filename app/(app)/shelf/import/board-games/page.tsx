import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { PoweredByBgg } from "@/components/bgg";
import { BggImport } from "@/components/bgg-import";
import { PageTitle } from "@/components/ui";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { bggConfigured } from "@/lib/bgg";

export const metadata: Metadata = { title: "Import board games" };

export default async function ImportBoardGames() {
  const user = await requireUser();
  if (!bggConfigured()) notFound();
  const [row] = await db.select({ name: schema.users.bggUsername }).from(schema.users).where(eq(schema.users.id, user.id)).limit(1);
  return (
    <div className="flex max-w-xl flex-col gap-5">
      <PageTitle sub="Bring in the games you own and the plays you recorded there. Running it again adds only what is new.">Import board games</PageTitle>
      <BggImport username={row?.name ?? null} />
      <PoweredByBgg href="https://boardgamegeek.com" />
    </div>
  );
}
