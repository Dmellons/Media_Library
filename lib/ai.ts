// lib/ai.ts — the household's own AI server (vLLM, or anything that speaks the
// OpenAI chat format), for suggestions asked for in words. It runs on the home
// network, so a person's taste never goes to an outside service. AI_SERVER_URL
// says where it is; without it, asking is not offered.
import "server-only";

export const aiConfigured = () => Boolean(process.env.AI_SERVER_URL);

/** Below the 60 seconds nginx waits, so a slow model still gets an answer to the person. */
const TIMEOUT_MS = 50_000;

type Completion = { choices?: { message?: { content?: string | null; reasoning?: string | null } }[] };

/** Asks whichever model the server has loaded, and returns its answer as text. */
export async function askModel(system: string, question: string): Promise<string> {
    const base = process.env.AI_SERVER_URL!.replace(/\/+$/, "");
    const signal = AbortSignal.timeout(TIMEOUT_MS);

    const models = await fetch(`${base}/v1/models`, { cache: "no-store", signal });
    if (!models.ok) throw new Error(`AI server ${models.status} for models`);
    const model = ((await models.json()) as { data?: { id: string }[] }).data?.[0]?.id;
    if (!model) throw new Error("The AI server has no model loaded");

    const res = await fetch(`${base}/v1/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            model,
            messages: [
                { role: "system", content: system },
                { role: "user", content: question },
            ],
            max_tokens: 2000,
            temperature: 0.7,
            response_format: { type: "json_object" },
            // Qwen3 and similar can spend the whole token budget thinking and never answer.
            chat_template_kwargs: { enable_thinking: false },
        }),
        cache: "no-store",
        signal,
    });
    if (!res.ok) throw new Error(`AI server ${res.status} for a completion`);
    const message = ((await res.json()) as Completion).choices?.[0]?.message;
    return message?.content || message?.reasoning || "";
}
