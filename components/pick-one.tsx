"use client";
// Settles it when nobody can decide.
import Link from "next/link";
import { useState } from "react";
import { BUTTON_QUIET, CARD } from "./ui";

export function PickOne({ games }: { games: { id: string; name: string }[] }) {
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);
  const pick = () => {
    const others = games.filter((g) => g.id !== picked?.id);
    setPicked(others[Math.floor(Math.random() * others.length)]);
  };
  return (
    <div className="flex flex-col gap-3">
      <button type="button" onClick={pick} className={`${BUTTON_QUIET} self-start`}>
        {picked ? "Pick another" : "Pick one for us"}
      </button>
      <div role="status">
        {picked && (
          <Link href={`/title/${picked.id}`} className={`${CARD} flex min-h-14 items-center justify-between gap-3 border border-accent px-4 py-3`}>
            <span>
              Tonight: <span className="font-semibold">{picked.name}</span>
            </span>
            <span aria-hidden="true" className="text-xl text-muted">
              ›
            </span>
          </Link>
        )}
      </div>
    </div>
  );
}
