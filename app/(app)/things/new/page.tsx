import type { Metadata } from "next";
import { ThingForm } from "@/components/thing-form";
import { PageTitle } from "@/components/ui";
import { aiConfigured } from "@/lib/ai";
import { requireUser } from "@/lib/auth";
import { today } from "@/lib/labels";
import { categoriesOf } from "@/lib/things";

export const metadata: Metadata = { title: "Add a thing" };

export default async function NewThing() {
  const user = await requireUser();
  return (
    <div className="flex max-w-xl flex-col gap-5">
      <PageTitle>Add a thing</PageTitle>
      <ThingForm categories={await categoriesOf(user)} reads={aiConfigured()} today={today()} />
    </div>
  );
}
