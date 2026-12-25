import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { loadServiceList, saveHousehold, setService, stopPlexWatching } from "@/app/actions";
import { AlertSwitch } from "@/components/alerts";
import { ServiceLogo } from "@/components/service-logo";
import { Submit } from "@/components/submit";
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD, FIELD, PageTitle, SectionTitle } from "@/components/ui";
import { aiConfigured, aiStatus } from "@/lib/ai";
import { alertsConfigured } from "@/lib/alerts";
import { requireUser } from "@/lib/auth";
import { ensureGameSubscriptions } from "@/lib/catalog";
import { agoLabel } from "@/lib/labels";
import { meaningConfigured, meaningStatus } from "@/lib/meanings";
import { getHousehold, PLEX_SERVICE, serviceChoices } from "@/lib/queries";

export const metadata: Metadata = { title: "Settings" };

async function AiServer() {
  const { model, last } = await aiStatus();
  return (
    <p className="text-muted">
      {model ? (
        <>
          Answering, with <span className="break-all text-ink">{model}</span>.
        </>
      ) : (
        "Not answering just now. Asking, cover photos and mood labels wait until it is back."
      )}
      {last && ` Last asked ${agoLabel(last.at)}: ${last.ok ? `it took ${(last.ms / 1000).toFixed(1)} seconds` : "it failed"}.`}
    </p>
  );
}

async function SearchByMeaning() {
  if (!meaningConfigured()) return <p className="text-muted">Search by meaning is off. It needs a second, small model at EMBED_SERVER_URL.</p>;
  const { model, read, of } = await meaningStatus();
  return (
    <p className="text-muted">
      {model ? (
        <>
          Search by meaning is on, with <span className="break-all text-ink">{model}</span>. It has read {read} of {of} titles{read < of && ", and reads the rest overnight"}.
        </>
      ) : (
        "The model for search by meaning is not answering just now. Questions still work, without it."
      )}
    </p>
  );
}

export default async function Settings({ searchParams }: PageProps<"/settings">) {
  const user = await requireUser();
  const params = await searchParams;
  const find = (Array.isArray(params.find) ? params.find[0] : (params.find ?? "")).trim().toLowerCase().slice(0, 50);
  await ensureGameSubscriptions();
  const [household, choices] = await Promise.all([getHousehold(user.householdId), serviceChoices(user)]);

  const mine = choices.filter((c) => c.mine);
  const games = choices.filter((c) => !c.mine && c.source !== "tmdb");
  const streaming = choices.filter((c) => !c.mine && c.source === "tmdb");
  const matches = find ? streaming.filter((c) => c.name.toLowerCase().includes(find)) : [];

  const toggle = (c: (typeof choices)[number], on: boolean) => (
    <form action={setService} key={c.id}>
      <input type="hidden" name="providerId" value={c.id} />
      <input type="hidden" name="on" value={String(on)} />
      <Submit
        aria-label={`${on ? "Add" : "Remove"} ${c.name}`}
        className={`inline-flex min-h-11 items-center gap-2 rounded-md py-1 pr-4 pl-1.5 font-semibold ${
          on ? "bg-raised text-ink" : "bg-accent text-on-accent"
        }`}
      >
        <ServiceLogo name={c.name} logoUrl={c.logoUrl} size={30} />
        {c.name}
        <span aria-hidden="true">{on ? "+" : "×"}</span>
      </Submit>
    </form>
  );

  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <PageTitle sub={`Signed in as ${user.name}`}>Settings</PageTitle>

      <section className="flex flex-col gap-3">
        <SectionTitle>Your services</SectionTitle>
        <p className="text-muted">The subscriptions {household.name} pays for. Tonight and every “where to watch” line use this list.</p>
        {mine.length === 0 && !household.hasPlex ? (
          <p className={`${CARD} px-4 py-3 text-ink-soft`}>None chosen yet.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {household.hasPlex && (
              <span className="inline-flex min-h-11 items-center gap-2 rounded-md bg-accent py-1 pr-4 pl-1.5 font-semibold text-on-accent">
                <ServiceLogo name={PLEX_SERVICE.name} logoUrl={PLEX_SERVICE.logoUrl} size={30} />
                {PLEX_SERVICE.name}
              </span>
            )}
            {mine.map((c) => toggle(c, false))}
          </div>
        )}

        {games.length > 0 && (
          <>
            <h3 className="mt-2 text-[15px] font-bold text-muted">Game subscriptions</h3>
            <div className="flex flex-wrap gap-2">{games.map((c) => toggle(c, true))}</div>
            {choices.some((c) => c.source === "playstation") && (
              <p className="text-sm text-muted">PS Plus is saved, but games do not show as included with it yet: Sony publishes no list of them.</p>
            )}
          </>
        )}

        <h3 className="mt-2 text-[15px] font-bold text-muted">Add a streaming service</h3>
        {params.services === "unavailable" && (
          <p role="alert" className={`${CARD} border border-line-strong px-4 py-3 text-sm`}>
            The list of services could not be fetched just now. Try again in a minute.
          </p>
        )}
        {streaming.length < 20 ? (
          <form action={loadServiceList}>
            <Submit className={BUTTON_QUIET}>Load the services available in {household.region}</Submit>
          </form>
        ) : (
          <>
            <form action="/settings" role="search" className="flex gap-2">
              <label htmlFor="find" className="sr-only">
                Find a streaming service
              </label>
              <input id="find" type="search" name="find" defaultValue={find} placeholder="Netflix, Max, Hulu…" className={FIELD} />
              <button className={`${BUTTON_QUIET} shrink-0`}>Find</button>
            </form>
            {find && matches.length === 0 && <p className="text-muted">No service called “{find}” in {household.region}.</p>}
            <div className="flex flex-wrap gap-2">{matches.slice(0, 24).map((c) => toggle(c, true))}</div>
          </>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <SectionTitle>Household</SectionTitle>
        <form action={saveHousehold} className={`${CARD} flex flex-col gap-4 p-4`}>
          <label className="flex flex-col gap-1 text-sm text-muted">
            Name
            <input name="name" defaultValue={household.name} maxLength={80} required className={FIELD} />
          </label>
          <label className="flex flex-col gap-1 text-sm text-muted">
            Country, as a two-letter code (US, GB, CA…). It decides which services a title is listed on.
            <input name="region" defaultValue={household.region} pattern="[A-Za-z]{2}" maxLength={2} required autoCapitalize="characters" className={`${FIELD} uppercase`} />
          </label>
          <Submit className={`${BUTTON_PRIMARY} self-start`}>Save</Submit>
        </form>
        <ul className="divide-y divide-line border-b border-line">
          {household.members.map((m) => (
            <li key={m.id} className="py-3">
              {m.name}
              {m.id === user.id && <span className="text-muted"> (you)</span>}
            </li>
          ))}
        </ul>
      </section>

      {alertsConfigured() && (
        <section className="flex flex-col gap-3">
          <SectionTitle>Alerts</SectionTitle>
          <p className="text-muted">
            A message on your phone when a new episode of a show you are up to date with airs, when something in your queue reaches your services, or when something you asked for is on
            Plex. At most a few a day, never at night.
          </p>
          <AlertSwitch publicKey={process.env.VAPID_PUBLIC_KEY!} />
        </section>
      )}

      {user.fromPlex && household.hasPlex && (
        <section className="flex flex-col gap-3">
          <SectionTitle>What you watch on Plex</SectionTitle>
          <p className="text-muted">Each morning, what you watched on Plex is marked as watched in your library.</p>
          <form action={stopPlexWatching}>
            <Submit className={BUTTON_QUIET}>Stop doing this</Submit>
          </form>
        </section>
      )}

      {user.role === "admin" && (
        <section className="flex flex-col gap-3">
          <SectionTitle>Plex</SectionTitle>
          <p className="text-muted">Sync the server, see what people have asked for, and choose which households watch from it.</p>
          <Link href="/settings/plex" className={`${BUTTON_QUIET} self-start`}>
            Manage Plex
          </Link>
        </section>
      )}

      {user.role === "admin" && aiConfigured() && (
        <section className="flex flex-col gap-3">
          <SectionTitle>AI server</SectionTitle>
          <Suspense fallback={<p className="text-muted">Checking…</p>}>
            <AiServer />
          </Suspense>
          <Suspense fallback={null}>
            <SearchByMeaning />
          </Suspense>
        </section>
      )}

      <form action="/api/auth/signout" method="post">
        <button className={BUTTON_QUIET}>Sign out</button>
      </form>
    </div>
  );
}
