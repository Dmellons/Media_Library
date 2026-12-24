// What was just removed, with a way to get it back, above the tab bar.
import { dismissRemoval, undoRemove } from "@/app/actions";
import type { CurrentUser } from "@/lib/auth";
import { lastRemoval } from "@/lib/undo";
import { Submit } from "./submit";

export async function UndoBar({ user }: { user: CurrentUser }) {
  const last = await lastRemoval(user);
  if (!last) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 mx-auto flex max-w-md items-center gap-1 rounded-md border border-line-strong bg-raised py-1 pr-1 pl-4 shadow-[0_8px_30px_rgb(0_0_0/0.5)] md:bottom-6"
    >
      <span className="line-clamp-2 min-w-0 flex-1 text-sm">Removed {last.name}.</span>
      <form action={undoRemove}>
        <input type="hidden" name="removalId" value={last.id} />
        <Submit className="min-h-11 rounded-md px-3 font-bold text-accent">Undo</Submit>
      </form>
      <form action={dismissRemoval}>
        <input type="hidden" name="removalId" value={last.id} />
        <Submit aria-label="Dismiss" className="size-11 rounded-md text-xl text-muted">
          ×
        </Submit>
      </form>
    </div>
  );
}
