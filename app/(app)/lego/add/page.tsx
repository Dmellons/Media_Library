import type { Metadata } from "next";
import Link from "next/link";
import { LegoAdd } from "@/components/lego-add";
import { PageTitle } from "@/components/ui";
import { aiConfigured } from "@/lib/ai";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Add Lego" };

export default async function AddLego() {
  await requireUser();
  return (
    <div className="flex max-w-xl flex-col gap-5">
      <div className="flex items-end justify-between gap-4">
        <PageTitle>Add Lego</PageTitle>
        <Link href="/lego" className="inline-flex min-h-11 items-center text-muted underline">
          Done
        </Link>
      </div>
      <LegoAdd reads={aiConfigured()} />
    </div>
  );
}
