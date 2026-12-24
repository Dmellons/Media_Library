"use client";
import Link from "next/link";
import { BUTTON_PRIMARY, BUTTON_QUIET } from "@/components/ui";

/** Shown in place of a page that failed. The header and tabs still work. */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  const code = error instanceof Error && "digest" in error ? String(error.digest) : null;
  return (
    <div role="alert" className="flex flex-col items-start gap-5 py-10">
      <h1 className="text-[44px] leading-none font-black tracking-[-0.04em]">That didn&apos;t load</h1>
      <p className="max-w-prose text-muted">Something went wrong on our side. Nothing you saved has been lost.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => retry()} className={BUTTON_PRIMARY}>
          Try again
        </button>
        <Link href="/" className={BUTTON_QUIET}>
          Go to Tonight
        </Link>
      </div>
      {code && <p className="text-sm text-muted">If it keeps happening, the server&apos;s log has the details under {code}.</p>}
    </div>
  );
}
