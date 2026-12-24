"use client";
import { BUTTON_PRIMARY } from "./ui";

/** Opens the phone's or browser's own print screen, which can also save a PDF. */
export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className={BUTTON_PRIMARY}>
      Print or save as PDF
    </button>
  );
}
