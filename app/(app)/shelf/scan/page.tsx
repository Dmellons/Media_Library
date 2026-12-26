import type { Metadata } from "next";
import Link from "next/link";
import { Scanner } from "@/components/scanner";
import { PageTitle } from "@/components/ui";
import { aiConfigured } from "@/lib/ai";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Scan" };

export default async function Scan() {
  await requireUser();
  return (
    <div className="flex max-w-xl flex-col gap-5">
      <div className="flex items-end justify-between gap-4">
        <PageTitle sub="Discs, video games, board games, books, comics and Lego.">Scan</PageTitle>
        <Link href="/shelf" className="inline-flex min-h-11 items-center text-muted underline">
          Done
        </Link>
      </div>
      <Scanner covers={aiConfigured()} />
    </div>
  );
}
