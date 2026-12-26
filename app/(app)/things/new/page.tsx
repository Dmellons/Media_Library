import type { Metadata } from "next";
import { ThingForm } from "@/components/thing-form";
import { PageTitle } from "@/components/ui";
import { aiConfigured } from "@/lib/ai";
import { requireUser } from "@/lib/auth";
import { today } from "@/lib/labels";
import { categoriesOf } from "@/lib/things";

export const metadata: Metadata = { title: "Add a thing" };

export default async function NewThing({ searchParams }: PageProps<"/things/new">) {
  const user = await requireUser();
  // Adding a Lego set that is not on the list starts with what is known of it.
  const query = await searchParams;
  const given = (name: string, most: number) => (typeof query[name] === "string" ? query[name].slice(0, most) : "");
  return (
    <div className="flex max-w-xl flex-col gap-5">
      <PageTitle>Add a thing</PageTitle>
      <ThingForm thing={{ category: given("category", 40), make: given("make", 80), model: given("model", 120) }} categories={await categoriesOf(user)} reads={aiConfigured()} today={today()} />
    </div>
  );
}
