import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import Link from "next/link";
import { GameImport } from "@/components/game-import";
import { PageTitle } from "@/components/ui";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Import games" };

export default async function ImportGames() {
  const user = await requireUser();
  const [row] = await db.select({ steamId: schema.users.steamId }).from(schema.users).where(eq(schema.users.id, user.id)).limit(1);
  return (
    <div className="flex max-w-xl flex-col gap-5">
      <div className="flex items-end justify-between gap-4">
        <PageTitle sub="Bring in the games you own. Running it again adds only what is new.">Import games</PageTitle>
        <Link href="/shelf?show=games" className="inline-flex min-h-11 items-center text-muted underline">
          Done
        </Link>
      </div>
      <GameImport steamId={row?.steamId ?? null} />
    </div>
  );
}
