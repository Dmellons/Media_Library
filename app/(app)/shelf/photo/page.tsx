import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ShelfPhoto } from "@/components/shelf-photo";
import { PageTitle } from "@/components/ui";
import { aiConfigured } from "@/lib/ai";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Photograph a shelf" };

export default async function PhotographShelf() {
  await requireUser();
  if (!aiConfigured()) notFound();
  return (
    <div className="flex max-w-xl flex-col gap-5">
      <PageTitle sub="About a dozen spines at a time, straight on and without glare. You check the list before anything is added, and the photo is not kept.">Photograph a shelf</PageTitle>
      <ShelfPhoto />
      <Link href="/shelf/scan" className="inline-flex min-h-11 items-center text-muted underline">
        Scan one at a time instead
      </Link>
    </div>
  );
}
