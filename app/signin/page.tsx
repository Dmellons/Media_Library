import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  cancelled: "Sign-in was cancelled.",
  expired: "That sign-in attempt expired. Please try again.",
  google: "Google could not complete the sign-in. Please try again.",
  unverified: "Your Google account's email address is not verified.",
  invite_only: "This library is invite-only, and that Google account has no account here. Ask for an invitation link and open it on this device.",
  invite_over: "That invitation has expired or was already used. Ask for a new one.",
};

export default async function SignIn({ searchParams }: PageProps<"/signin">) {
  if (await getCurrentUser()) redirect("/");
  const error = (await searchParams).error;
  const message = typeof error === "string" ? ERRORS[error] : undefined;

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-6 py-16 text-center">
      <h1 className="font-display text-4xl font-bold">Media Library</h1>
      <p className="max-w-sm text-muted">Everything you watch and play, where it&apos;s available, and what to pick next.</p>
      {message && (
        <p role="alert" className="max-w-sm rounded-lg border border-line-strong bg-surface px-4 py-3 text-sm">
          {message}
        </p>
      )}
      <a href="/api/auth/google" className="inline-flex min-h-12 items-center rounded-lg bg-accent px-6 font-semibold text-on-accent">
        Sign in with Google
      </a>
    </main>
  );
}
