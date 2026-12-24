// Small shared pieces. Their looks come from the tokens in app/globals.css.
//
// A grid that is one column on a phone needs `grid-cols-1`: without it a long
// title cut off with `truncate` makes the page wider than the screen, and the
// tab bar at the bottom goes out of view with it.
import Link from "next/link";
import type { ServiceBadge } from "@/lib/queries";
import { ServiceLogo } from "./service-logo";

export const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-md px-5 font-semibold";
export const BUTTON_PRIMARY = `${BUTTON} bg-accent font-bold text-on-accent`;
export const BUTTON_QUIET = `${BUTTON} bg-raised text-ink`;
export const CARD = "rounded-md bg-surface";
export const FIELD = "min-h-12 w-full rounded-md border border-line-strong bg-surface px-4 text-ink placeholder:text-muted";

/** The small heading over part of a card. */
export const LABEL = "text-[15px] font-bold text-muted";

/** One of a few choices, underlined when it is the one: for a link or a button. */
export const tab = (active: boolean) =>
  `inline-flex min-h-11 shrink-0 items-center border-b-[3px] whitespace-nowrap ${active ? "border-accent font-extrabold text-ink" : "border-transparent font-medium text-muted"}`;

/** A choice inside a form, filled in when it is the one. */
export const option = (active: boolean) =>
  `inline-flex min-h-11 shrink-0 items-center rounded-md px-4 font-semibold whitespace-nowrap ${active ? "bg-accent text-on-accent" : "bg-raised text-ink"}`;

export function PageTitle({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div>
      <h1 className="text-[44px] leading-none font-black tracking-[-0.04em] md:text-[76px] md:tracking-[-0.05em]">{children}</h1>
      {sub && <p className="mt-2 max-w-prose text-muted md:mt-3">{sub}</p>}
    </div>
  );
}

/** A heading with a rule across the page above it. */
export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="border-t-[3px] border-ink pt-2 text-lg font-extrabold text-accent">{children}</h2>;
}

/** A choice that filters the page it is on. */
export function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} scroll={false} aria-current={active ? "true" : undefined} className={tab(active)}>
      {children}
    </Link>
  );
}

/** A row of chips that scrolls sideways on a phone instead of wrapping. */
export function ChipRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="-mx-4 flex gap-5 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
      {children}
    </div>
  );
}

/**
 * Services as logos. A service the household pays for has a bright outline and full
 * colour; one that carries the title but they do not have is faded. With
 * `names`, each logo has its name beside it.
 */
export function ServiceBadges({ services, names = false }: { services: ServiceBadge[]; names?: boolean }) {
  return (
    <ul className={`flex flex-wrap ${names ? "gap-2" : "gap-1.5"}`}>
      {services.map((s) => (
        <li
          key={s.providerId}
          title={s.mine ? `${s.name} (you have this)` : s.name}
          className={`inline-flex items-center gap-2 rounded-md ${names ? "border py-1 pr-3 pl-1" : ""} ${
            s.mine ? `${names ? "border-accent" : ""}` : `opacity-55 ${names ? "border-line-strong" : ""}`
          }`}
        >
          <span className={`inline-flex rounded-md ${s.mine && !names ? "ring-2 ring-accent ring-offset-2 ring-offset-surface" : ""}`}>
            <ServiceLogo name={s.name} logoUrl={s.logoUrl} size={names ? 28 : 32} />
          </span>
          <span className={names ? "text-sm font-semibold" : "sr-only"}>
            {s.name}
            {s.mine && <span className="sr-only"> (you have this)</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function Tag({ tone = "owned", children }: { tone?: "owned" | "service"; children: React.ReactNode }) {
  const tones = {
    owned: "bg-raised text-ink",
    service: "bg-accent text-on-accent",
  };
  return <span className={`inline-block rounded-md px-2.5 py-1 text-sm font-semibold ${tones[tone]}`}>{children}</span>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className={`${CARD} px-4 py-8 text-center text-muted`}>{children}</div>;
}
