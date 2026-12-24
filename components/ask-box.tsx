// The box that asks the library a question. It leads to /ask, which answers.
import Form from "next/form";
import { ASK_LENGTH } from "@/lib/taste";
import { Submit } from "./submit";
import { BUTTON_QUIET, FIELD } from "./ui";

export function AskBox({ asked = "" }: { asked?: string }) {
  return (
    <Form action="/ask" role="search" className="flex flex-col gap-2">
      <label htmlFor="ask" className="text-sm text-muted">
        Ask about what you have
      </label>
      <div className="flex gap-2">
        <input
          key={asked}
          id="ask"
          name="q"
          required
          maxLength={ASK_LENGTH}
          defaultValue={asked}
          enterKeyHint="go"
          autoComplete="off"
          placeholder="Something short and funny"
          className={FIELD}
        />
        <Submit pendingLabel="Thinking…" className={`${BUTTON_QUIET} min-h-12 shrink-0`}>
          Ask
        </Submit>
      </div>
    </Form>
  );
}
