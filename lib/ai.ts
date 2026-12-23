// lib/ai.ts — the household's own AI server (vLLM, or anything that speaks the
// OpenAI chat format), for suggestions asked for in words and for reading photos
// of covers. It runs on the home network, so neither goes to an outside service. AI_SERVER_URL
// says where it is; without it, neither is offered.
import "server-only";

export const aiConfigured = () => Boolean(process.env.AI_SERVER_URL);

/** Below the 60 seconds nginx waits, so a slow model still gets an answer to the person. */
const TIMEOUT_MS = 50_000;

type Completion = { choices?: { message?: { content?: string | null; reasoning?: string | null } }[] };

/** The model that is loaded reads text only. */
export class CannotSeeError extends Error {}

type Options = { /** A photo the question is about. */ jpeg?: Buffer; maxTokens?: number; temperature?: number };

/** Asks whichever model the server has loaded, and returns its answer as text. */
export async function askModel(system: string, question: string, { jpeg, maxTokens = 2000, temperature = 0.7 }: Options = {}): Promise<string> {
    const base = process.env.AI_SERVER_URL!.replace(/\/+$/, "");
    const signal = AbortSignal.timeout(TIMEOUT_MS);

    const models = await fetch(`${base}/v1/models`, { cache: "no-store", signal });
    if (!models.ok) throw new Error(`AI server ${models.status} for models`);
    const model = ((await models.json()) as { data?: { id: string }[] }).data?.[0]?.id;
    if (!model) throw new Error("The AI server has no model loaded");

    const content = jpeg
        ? [
              { type: "text", text: question },
              { type: "image_url", image_url: { url: `data:image/jpeg;base64,${jpeg.toString("base64")}` } },
          ]
        : question;
    const res = await fetch(`${base}/v1/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            model,
            messages: [
                { role: "system", content: system },
                { role: "user", content },
            ],
            max_tokens: maxTokens,
            temperature,
            response_format: { type: "json_object" },
            // Qwen3 and similar can spend the whole token budget thinking and never answer.
            chat_template_kwargs: { enable_thinking: false },
        }),
        cache: "no-store",
        signal,
    });
    if (!res.ok) {
        const why = (await res.text().catch(() => "")).slice(0, 300);
        if (jpeg && /image|multi-?modal|vision/i.test(why)) throw new CannotSeeError(why);
        throw new Error(`AI server ${res.status} for a completion: ${why}`);
    }
    const message = ((await res.json()) as Completion).choices?.[0]?.message;
    return message?.content || message?.reasoning || "";
}
