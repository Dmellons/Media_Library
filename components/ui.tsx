// Small shared pieces. Their looks come from the tokens in app/globals.css.
//
// A grid that is one column on a phone needs `grid-cols-1`: without it a long
// title cut off with `truncate` makes the page wider than the screen, and the
// tab bar at the bottom goes out of view with it.
import Link from "next/link";
import type { ServiceBadge } from "@/lib/queries";
import { ServiceLogo } from "./service-logo";

export const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-lg px-4 font-medium";
export const BUTTON_PRIMARY = `${BUTTON} bg-accent font-semibold text-on-accent`;
export const BUTTON_QUIET = `${BUTTON} border border-line-strong text-ink`;
export const CARD = "rounded-[10px] bg-surface";
export const FIELD = "min-h-12 w-full rounded-[10px] border border-line-strong bg-surface px-4 text-ink placeholder:text-muted";

export function PageTitle({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div>
      <h1 className="font-display text-3xl leading-tight font-bold md:text-[40px]">{children}</h1>
      {sub && <p className="mt-2 text-muted">{sub}</p>}
    </div>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="font-display text-[22px] font-bold">{children}</h2>;
}

/** A pill that filters the page it is on. */
export function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={`inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 font-medium whitespace-nowrap ${
        active ? "border-accent bg-accent text-on-accent" : "border-line-strong text-ink"
      }`}
    >
      {children}
    </Link>
  );
}

/** A row of chips that scrolls sideways on a phone instead of wrapping. */
export function ChipRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
      {children}
    </div>
  );
}

/**
 * Services as logos. A service the household pays for has a gold ring and full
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
          className={`inline-flex items-center gap-2 rounded-lg ${names ? "border py-1 pr-3 pl-1" : ""} ${
            s.mine ? `${names ? "border-accent" : ""}` : `opacity-55 ${names ? "border-[#4a515d]" : ""}`
          }`}
        >
          <span className={`inline-flex rounded-lg ${s.mine && !names ? "ring-2 ring-accent ring-offset-2 ring-offset-surface" : ""}`}>
            <ServiceLogo name={s.name} logoUrl={s.logoUrl} size={names ? 28 : 32} />
          </span>
          <span className={names ? "text-[13px] font-semibold" : "sr-only"}>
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
    owned: "bg-owned-bg text-owned-fg",
    service: "bg-accent text-on-accent",
  };
  return <span className={`inline-block rounded-md px-2.5 py-1 text-[13px] font-semibold ${tones[tone]}`}>{children}</span>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className={`${CARD} px-4 py-8 text-center text-muted`}>{children}</div>;
}
