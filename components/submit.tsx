"use client";
import { useFormStatus } from "react-dom";

/** A form's button. It dims and stops taking presses while the form is being saved. */
export function Submit({ className = "", children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { pending } = useFormStatus();
  return (
    <button {...rest} type="submit" disabled={pending || rest.disabled} aria-busy={pending} className={`${className} ${pending ? "opacity-60" : ""}`}>
      {children}
    </button>
  );
}
