import type { Metadata } from "next";
import Link from "next/link";
import { acceptFriend, addFriend, inviteSomeone, removeFriend, shareRatings, withdrawInvite } from "@/app/friend-actions";
import { Avatar, RatingList } from "@/components/friends";
import { ShareLink } from "@/components/share-link";
import { Submit } from "@/components/submit";
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD, FIELD, PageTitle, SectionTitle } from "@/components/ui";
import { appUrl } from "@/lib/app-url";
import { requireUser } from "@/lib/auth";
import { friendsOf, myRatingCounts, openInvites, requestsFrom, requestsTo, sharedRatings, type AskOutcome } from "@/lib/friends";
import { expiryLabel, INVITE_DAYS } from "@/lib/invites";

export const metadata: Metadata = { title: "Friends" };

const OUTCOMES: Record<AskOutcome, string> = {
  sent: "Request sent. You'll see each other's shared ratings once they accept.",
  friends: "They had already asked you, so you're friends now.",
  already: "You're already friends, or your request is waiting for an answer.",
  unknown: "Nobody here uses that address. Check it's the one they sign in to Google with.",
  household: "You share a household, so you already see each other's ratings.",
  self: "That's your own address.",
};

const LATEST = 10;
const TEXT_BUTTON = "min-h-11 px-2 text-sm text-muted underline";

export default async function Friends({ searchParams }: PageProps<"/friends">) {
  const user = await requireUser();
  const ask = (await searchParams).ask;
  const outcome = typeof ask === "string" && Object.hasOwn(OUTCOMES, ask) ? OUTCOMES[ask as AskOutcome] : null;
  const isAdmin = user.role === "admin";
  const [friends, requests, sent, latest, counts, invites] = await Promise.all([
    friendsOf(user),
    requestsTo(user),
    requestsFrom(user),
    sharedRatings(user, { limit: LATEST }),
    myRatingCounts(user),
    isAdmin ? openInvites(user) : [],
  ]);
  const sharing = user.ratingVisibility === "friends";
  const ratings = (n: number) => `${n} ${n === 1 ? "rating" : "ratings"}`;

  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <PageTitle sub="Friends see the ratings you share with them, and nothing else.">Friends</PageTitle>

      {requests.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionTitle>{requests.length === 1 ? "A friend request" : "Friend requests"}</SectionTitle>
          <ul className="flex flex-col gap-3">
            {requests.map((r) => (
              <li key={r.id} className={`${CARD} flex flex-col gap-3 p-4 sm:flex-row sm:items-center`}>
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Avatar name={r.name} url={r.avatarUrl} />
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{r.name}</div>
                    <div className="truncate text-sm text-muted">{r.email}</div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <form action={acceptFriend}>
                    <input type="hidden" name="userId" value={r.id} />
                    <Submit aria-label={`Accept ${r.name}`} className={`${BUTTON_PRIMARY} w-full`}>
                      Accept
                    </Submit>
                  </form>
                  <form action={removeFriend}>
                    <input type="hidden" name="userId" value={r.id} />
                    <Submit aria-label={`Decline ${r.name}`} className={`${BUTTON_QUIET} w-full`}>
                      Decline
                    </Submit>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <SectionTitle>Your friends</SectionTitle>
        {friends.length === 0 && <p className="text-muted">Nobody yet. {isAdmin ? "Invite someone, or add a person who already has an account." : "Add someone who already has an account here."}</p>}
        {friends.length > 0 && (
          <ul className="divide-y divide-line border-b border-line">
            {friends.map((f) => (
              <li key={f.id}>
                <Link href={`/friends/${f.id}`} className="flex min-h-16 items-center gap-3 py-2">
                  <Avatar name={f.name} url={f.avatarUrl} />
                  <span className="min-w-0 flex-1 truncate font-semibold">{f.name}</span>
                  <span className="shrink-0 text-sm text-muted">{f.shared ? ratings(f.shared) : "Nothing shared yet"}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {sent.length > 0 && (
          <ul className="flex flex-col">
            {sent.map((s) => (
              <li key={s.id} className="flex items-center gap-2 text-sm text-muted">
                <span className="min-w-0 truncate">Waiting for {s.email}</span>
                <form action={removeFriend}>
                  <input type="hidden" name="userId" value={s.id} />
                  <Submit aria-label={`Cancel the request to ${s.email}`} className={TEXT_BUTTON}>
                    Cancel
                  </Submit>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      {latest.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionTitle>Latest ratings</SectionTitle>
          <RatingList rows={latest} showName />
        </section>
      )}

      <section className="flex flex-col gap-3">
        <SectionTitle>Your ratings</SectionTitle>
        <div className={`${CARD} flex flex-col gap-3 p-4`}>
          <p>
            {counts.rated === 0
              ? "You haven't rated anything yet."
              : counts.shared === 0
                ? `Friends can't see any of your ${ratings(counts.rated)}.`
                : `Friends can see ${counts.shared} of your ${ratings(counts.rated)}.`}{" "}
            {sharing ? "New ones are shared with friends." : "New ones stay private."}
          </p>
          <div className="flex flex-wrap gap-2">
            {(!sharing || counts.shared < counts.rated) && (
              <form action={shareRatings}>
                <input type="hidden" name="shared" value="true" />
                <Submit className={BUTTON_PRIMARY}>Share all my ratings</Submit>
              </form>
            )}
            {(sharing || counts.shared > 0) && (
              <form action={shareRatings}>
                <input type="hidden" name="shared" value="false" />
                <Submit className={BUTTON_QUIET}>Make them all private</Submit>
              </form>
            )}
          </div>
          <p className="text-sm text-muted">Either button covers the ratings you have and the ones you give later. You can still change any single one on its title page.</p>
        </div>
      </section>

      <section id="add" className="flex scroll-mt-20 flex-col gap-3">
        <SectionTitle>Add someone who has an account</SectionTitle>
        {outcome && (
          <p role="status" className={`${CARD} border border-line-strong px-4 py-3 text-sm`}>
            {outcome}
          </p>
        )}
        <form action={addFriend} className={`${CARD} flex flex-col gap-3 p-4`}>
          <label className="flex flex-col gap-1 text-sm text-muted">
            The email they sign in with. They&apos;ll see your name and email with the request.
            <input name="email" type="email" required maxLength={320} autoComplete="off" autoCapitalize="none" className={FIELD} />
          </label>
          <Submit className={`${BUTTON_PRIMARY} self-start`}>Send request</Submit>
        </form>
      </section>

      {isAdmin && (
        <section className="flex flex-col gap-3">
          <SectionTitle>Invite someone new</SectionTitle>
          <p className="text-muted">Only people with an invitation can sign up. Each link works for one person, for {INVITE_DAYS} days, and makes the two of you friends.</p>
          {invites.length > 0 && (
            <ul className="flex flex-col gap-3">
              {invites.map((i) => (
                <li key={i.id} className={`${CARD} flex flex-col gap-2 p-4`}>
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{i.label ? `For ${i.label}` : "Invitation"}</div>
                      <div className="text-sm text-muted">{expiryLabel(i.expiresAt)}</div>
                    </div>
                    <form action={withdrawInvite}>
                      <input type="hidden" name="inviteId" value={i.id} />
                      <Submit aria-label={`Cancel the invitation${i.label ? ` for ${i.label}` : ""}`} className={TEXT_BUTTON}>
                        Cancel
                      </Submit>
                    </form>
                  </div>
                  <ShareLink url={`${appUrl()}/invite/${i.token}`} label={`Invitation link${i.label ? ` for ${i.label}` : ""}`} message="Join me on Media Library:" />
                </li>
              ))}
            </ul>
          )}
          {/* The key empties the field once a link has been made. */}
          <form key={invites[0]?.id} action={inviteSomeone} className={`${CARD} flex flex-col gap-3 p-4`}>
            <label className="flex flex-col gap-1 text-sm text-muted">
              Who is it for? (optional, only you see this)
              <input name="label" maxLength={60} autoComplete="off" className={FIELD} />
            </label>
            <Submit className={`${invites.length ? BUTTON_QUIET : BUTTON_PRIMARY} self-start`}>Make an invitation link</Submit>
          </form>
        </section>
      )}
    </div>
  );
}
