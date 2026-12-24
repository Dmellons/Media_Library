// lib/ai.ts — the household's own AI server (llama.cpp, vLLM, or anything that
// speaks the OpenAI chat format). It runs on the home network, so what is sent
// to it, words or photos, goes to no outside service. AI_SERVER_URL says where it
// is; without it, everything that uses it is hidden.
//
// The model reads language and pictures. What somebody owns, where a title is and
// when it airs come from the database: never ask the model for those.
import "server-only";
import { Turns } from "./turns";

export const aiConfigured = () => Boolean(process.env.AI_SERVER_URL);

/** Below the 60 seconds nginx waits, so a slow model still gets an answer to the person. */
const TIMEOUT_MS = 50_000;

type Completion = { choices?: { message?: { content?: string | null; reasoning?: string | null } }[] };

/** The model that is loaded reads text only. */
export class CannotSeeError extends Error {}

/** A JSON schema the answer must follow. The name is only a label. */
export type AnswerFormat = { name: string; schema: Record<string, unknown> };

type Options = {
    /** A photo the question is about. */
    jpeg?: Buffer;
    maxTokens?: number;
    temperature?: number;
    /** Without one the answer is still JSON, in whatever shape the prompt asked for. */
    format?: AnswerFormat;
    /** Work nobody is waiting for: done one at a time, and only while nobody else is asking. */
    background?: boolean;
};

const base = () => process.env.AI_SERVER_URL!.replace(/\/+$/, "");

async function loadedModel(signal: AbortSignal): Promise<string> {
    const res = await fetch(`${base()}/v1/models`, { cache: "no-store", signal });
    if (!res.ok) throw new Error(`AI server ${res.status} for models`);
    const model = ((await res.json()) as { data?: { id: string }[] }).data?.[0]?.id;
    if (!model) throw new Error("The AI server has no model loaded");
    return model;
}

const turns = new Turns();
let last: { at: Date; ms: number; ok: boolean } | null = null;

/** Asks whichever model the server has loaded, and returns its answer as text. */
export function askModel(system: string, question: string, options: Options = {}): Promise<string> {
    return turns.take(options.background ?? false, async () => {
        const started = Date.now();
        let ok = false;
        try {
            const answer = await complete(system, question, options);
            ok = true;
            return answer;
        } finally {
            last = { at: new Date(), ms: Date.now() - started, ok };
        }
    });
}

async function complete(system: string, question: string, { jpeg, maxTokens = 2000, temperature = 0.7, format }: Options): Promise<string> {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const model = await loadedModel(signal);
    const content = jpeg
        ? [
              { type: "text", text: question },
              { type: "image_url", image_url: { url: `data:image/jpeg;base64,${jpeg.toString("base64")}` } },
          ]
        : question;
    const ask = (response_format: object) => fetch(`${base()}/v1/chat/completions`, {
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
            response_format,
            // Qwen3 and similar can spend the whole token budget thinking and never answer.
            chat_template_kwargs: { enable_thinking: false },
        }),
        cache: "no-store",
        signal,
    });
    let res = await ask(format ? { type: "json_schema", json_schema: format } : { type: "json_object" });
    // A server that cannot hold an answer to a schema refuses it. The prompt describes the same shape in words.
    if (format && res.status === 400) res = await ask({ type: "json_object" });
    if (!res.ok) {
        const why = (await res.text().catch(() => "")).slice(0, 300);
        if (jpeg && /image|multi-?modal|vision/i.test(why)) throw new CannotSeeError(why);
        throw new Error(`AI server ${res.status} for a completion: ${why}`);
    }
    const message = ((await res.json()) as Completion).choices?.[0]?.message;
    return message?.content || message?.reasoning || "";
}

export type AiStatus = { model: string | null; last: { at: Date; ms: number; ok: boolean } | null };

/** Which model is answering, for Settings. `model` is null when the server cannot be reached. */
export async function aiStatus(): Promise<AiStatus> {
    return { model: await loadedModel(AbortSignal.timeout(2500)).catch(() => null), last };
}
