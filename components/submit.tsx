"use client";
import { useFormStatus } from "react-dom";

/** A form's button. It dims and stops taking presses while the form is being saved, and can say so with `pendingLabel`. */
export function Submit({ className = "", pendingLabel, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return (
    <button {...rest} type="submit" disabled={pending || rest.disabled} aria-busy={pending} className={`${className} ${pending ? "opacity-60" : ""}`}>
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  );
}
