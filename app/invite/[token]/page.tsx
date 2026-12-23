import type { Metadata } from "next";
import Link from "next/link";
import { acceptInvite } from "@/app/friend-actions";
import { Submit } from "@/components/submit";
import { BUTTON_PRIMARY, BUTTON_QUIET } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { findInvite } from "@/lib/friends";
import { inviteState } from "@/lib/invites";

// Messaging apps read this to show a preview of the link, so it names nobody.
export const metadata: Metadata = { title: "You're invited", robots: { index: false }, referrer: "same-origin" };

// Opening the page uses nothing up: the invitation is spent when somebody signs
// in through it, or presses the button if they are signed in already.
export default async function Invite({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const [invite, user] = await Promise.all([findInvite(token), getCurrentUser()]);
  const state = invite ? inviteState(invite) : "unknown";
  const home = (
    <Link href="/" className={BUTTON_QUIET}>
      {user ? "Go to Media Library" : "Sign in"}
    </Link>
  );

  let heading = "You're invited";
  let words: string;
  let button = home;
  if (!invite || state !== "open") {
    heading = "This invitation is over";
    words = state === "used" ? "It has already been used. Each link works for one person." : "It has expired or was cancelled. Ask for a new one.";
  } else if (user?.id === invite.senderId) {
    heading = "This is your invitation";
    words = "It works. Send the link to the person it's for.";
  } else if (user && user.householdId === invite.senderHouseholdId) {
    heading = "This one is for somebody else";
    words = `You and ${invite.senderName} already share a household.`;
  } else if (user) {
    words = `${invite.senderName} would like to be friends. You'll see the ratings each of you chooses to share.`;
    button = (
      <form action={acceptInvite}>
        <input type="hidden" name="token" value={token} />
        <Submit className={BUTTON_PRIMARY}>Be friends with {invite.senderName}</Submit>
      </form>
    );
  } else {
    words = `${invite.senderName} invited you to keep track of what you watch, play and read, and to see the ratings each of you chooses to share.`;
    button = (
      <a href={`/api/auth/google?invite=${token}`} className={`${BUTTON_PRIMARY} min-h-12 px-6`}>
        Join with Google
      </a>
    );
  }

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-6 py-16 text-center">
      <p className="font-display text-xl font-bold text-muted">Media Library</p>
      <h1 className="font-display text-4xl font-bold">{heading}</h1>
      <p className="max-w-sm text-ink-soft">{words}</p>
      {button}
    </main>
  );
}
