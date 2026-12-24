"use client";
// Narrows the Shelf: a field that works as you type, and a sheet of formats,
// genres and statuses. Every choice goes into the address, and the server
// answers with the shelf it leaves (lib/shelf-filter.ts).
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { FIND_LENGTH } from "@/lib/find";
import { filterCount, writeFilter, type FilterName, type FilterOption, type ShelfFilter } from "@/lib/shelf-filter";
import { Sheet } from "./sheet";
import { BUTTON_PRIMARY, BUTTON_QUIET, FIELD, LABEL, option } from "./ui";

const TYPING_PAUSE_MS = 200;
const NAMES: [FilterName, string][] = [
  ["format", "Format"],
  ["genre", "Genre"],
  ["status", "Your status"],
];

export function ShelfFilterBar({ filter, options, count }: { filter: ShelfFilter; options: Record<FilterName, FilterOption[]>; /** How many things are left. */ count: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [text, setText] = useState(filter.q);
  // A choice shows as made at once, while the shelf is still on its way.
  const [chosen, setChosen] = useOptimistic(filter);
  const [waiting, startWaiting] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const go = (next: ShelfFilter) => {
    clearTimeout(timer.current);
    startWaiting(() => {
      setChosen(next);
      const query = writeFilter(new URLSearchParams(params), next);
      query.delete("pull");
      router.replace(`${pathname}${query.size ? `?${query}` : ""}`, { scroll: false });
    });
  };
  const type = (value: string) => {
    setText(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => go({ ...chosen, q: value.trim() }), TYPING_PAUSE_MS);
  };
  const toggle = (name: FilterName, value: string) =>
    go({ ...chosen, q: text.trim(), [name]: chosen[name].includes(value) ? chosen[name].filter((v) => v !== value) : [...chosen[name], value] });
  const clear = () => {
    setText("");
    go({ q: "", format: [], genre: [], status: [] });
  };

  const made = filterCount(chosen);
  const things = `${count} ${count === 1 ? "thing" : "things"}`;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2.5">
        <form
          role="search"
          className="min-w-0 flex-1 md:max-w-md"
          onSubmit={(event) => {
            event.preventDefault();
            go({ ...chosen, q: text.trim() });
          }}
        >
          <input type="search" aria-label="Find on your shelf" placeholder="Find on your shelf" value={text} maxLength={FIND_LENGTH} onChange={(event) => type(event.target.value)} autoComplete="off" enterKeyHint="search" className={FIELD} />
        </form>
        <Sheet label={made ? `Filter (${made})` : "Filter"} title="Filter your shelf" buttonClassName={`${made ? BUTTON_PRIMARY : BUTTON_QUIET} min-h-12`}>
          {NAMES.map(([name, label]) =>
            options[name].length > 0 ? (
              <fieldset key={name}>
                <legend className={LABEL}>{label}</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {options[name].map((o) => {
                    const on = chosen[name].includes(o.value);
                    return (
                      <button key={o.value} type="button" aria-pressed={on} disabled={o.count === 0 && !on} onClick={() => toggle(name, o.value)} className={`${option(on)} gap-2 disabled:opacity-45`}>
                        {o.label}
                        <span className={on ? "" : "text-muted"}>{o.count}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ) : null,
          )}
          <form method="dialog" className="sticky bottom-0 -mx-5 flex gap-2.5 bg-surface px-5 py-3">
            <button className={`${BUTTON_PRIMARY} min-h-12 flex-1`}>{waiting ? "Looking…" : `Show ${things}`}</button>
            {made > 0 && (
              <button type="button" onClick={clear} className={`${BUTTON_QUIET} min-h-12`}>
                Clear
              </button>
            )}
          </form>
        </Sheet>
      </div>
      {(made > 0 || chosen.q) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
          {NAMES.flatMap(([name]) =>
            chosen[name].map((value) => {
              const label = options[name].find((o) => o.value === value)?.label ?? value;
              return (
                <button key={`${name}:${value}`} type="button" aria-label={`Remove ${label}`} onClick={() => toggle(name, value)} className="inline-flex min-h-11 items-center gap-2 rounded-md bg-raised px-3 text-[15px] font-semibold">
                  {label} <span aria-hidden="true">×</span>
                </button>
              );
            }),
          )}
          <button type="button" onClick={clear} className="min-h-11 px-1 text-[15px] font-semibold underline underline-offset-4">
            Clear all
          </button>
          <p role="status" className={`ml-auto text-[15px] text-muted ${waiting ? "opacity-50" : ""}`}>
            {things}
          </p>
        </div>
      )}
    </div>
  );
}
