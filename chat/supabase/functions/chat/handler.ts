// The chat endpoint, free of Deno and Supabase imports so tests can run it as is.
//
// Rule for this file: never log message text, titles or raw provider errors
// (they can quote the prompt). Log codes only.

import { isEffort, isModelKey, modelIdVar, systemPrompt } from "./models.ts";
import { sseData } from "./sse.ts";

export interface Begun {
  request_id: string;
  conversation_id: string;
  messages: { role: "user" | "assistant"; content: string }[];
  max_output_tokens: number;
  max_input_usd_per_m: number;
  max_output_usd_per_m: number;
}
export type Refused = { error: string; limit?: number };
export type ReplyStatus = "complete" | "stopped" | "truncated" | "failed";

export interface ChatDb {
  /** Owner settings, read fresh for every message. An empty engine means: use the secret. */
  settings(model: string): Promise<{ facts: string; engine: string }>;
  begin(a: { user: string; model: string; conversation: string | null; content: string; systemBytes: number }): Promise<Begun | Refused>;
  settle(a: { request: string; cost: number | null; content: string; status: ReplyStatus; refund: boolean }): Promise<string | null>;
  correctCost(request: string, cost: number): Promise<void>;
}

export interface Deps {
  db: ChatDb;
  env: (name: string) => string | undefined;
  /** Keeps the function alive for work that outlasts the response. */
  waitUntil: (p: Promise<unknown>) => void;
  log?: (event: Record<string, string | number>) => void;
  timeouts?: { firstByteMs?: number; totalMs?: number; costRetryMs?: number; heartbeatMs?: number };
}

const STATUS: Record<string, number> = {
  invalid_request: 400, message_too_long: 400, consent_required: 403, not_found: 404,
  user_limit: 429, global_cap: 503, ai_disabled: 503, model_disabled: 503,
  not_configured: 503, provider_busy: 503, provider_error: 502, server_error: 500,
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 100_000;

const fail = (error: string, limit?: number) =>
  Response.json({ error, ...(limit === undefined ? {} : { limit }) }, { status: STATUS[error] ?? 500 });

/** Reads the body but gives up at the size limit, whatever Content-Length says. */
async function readBody(req: Request): Promise<unknown> {
  if (!req.body) return null;
  const decoder = new TextDecoder();
  let size = 0, text = "";
  for await (const chunk of req.body as unknown as AsyncIterable<Uint8Array>) {
    if ((size += chunk.byteLength) > MAX_BODY_BYTES) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  try { return JSON.parse(text + decoder.decode()); } catch { return null; }
}

export async function handleChat(req: Request, userId: string, deps: Deps): Promise<Response> {
  const log = deps.log ?? ((e) => console.log(JSON.stringify(e)));
  if (req.method !== "POST") return new Response(null, { status: 405 });

  const body = (await readBody(req)) as Record<string, unknown> | null;
  const model = body?.model, content = body?.content, conversation = body?.conversation_id ?? null;
  const effort = body?.effort ?? "medium";
  if (!isModelKey(model) || !isEffort(effort) || typeof content !== "string" || content.includes("\u0000") ||
      (conversation !== null && !(typeof conversation === "string" && UUID.test(conversation)))) {
    return fail("invalid_request");
  }

  const key = deps.env("OPENROUTER_API_KEY")?.trim();
  let settings: { facts: string; engine: string };
  try {
    settings = await deps.db.settings(model);
  } catch {
    log({ event: "settings_failed", model });
    return fail("server_error");
  }
  const modelId = settings.engine.trim() || deps.env(modelIdVar(model))?.trim();
  if (!key || !modelId) {
    log({ event: "not_configured", missing: !key ? "OPENROUTER_API_KEY" : modelIdVar(model) });
    return fail("not_configured");
  }
  const base = (deps.env("OPENROUTER_BASE_URL")?.trim() || "https://openrouter.ai/api/v1").replace(/\/$/, "");
  const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Title": "CoreOs.ai" };

  const system = systemPrompt(model, effort, settings.facts);
  let begun: Begun | Refused;
  try {
    begun = await deps.db.begin({
      user: userId, model, conversation, content,
      systemBytes: new TextEncoder().encode(system).byteLength,
    });
  } catch {
    log({ event: "begin_failed", model });
    return fail("server_error");
  }
  if ("error" in begun) return fail(begun.error, begun.limit);
  const chat = begun;

  const firstByteMs = deps.timeouts?.firstByteMs ?? 45_000;
  const totalMs = deps.timeouts?.totalMs ?? 100_000; // with firstByteMs, under the 150 s Supabase Free allows
  const upstream = new AbortController();
  const settle = async (cost: number | null, text: string, status: ReplyStatus, refund: boolean) => {
    try {
      return await deps.db.settle({ request: chat.request_id, cost, content: text, status, refund });
    } catch {
      // The reservation stays counted, so the cap still holds.
      log({ event: "settle_failed", model });
      return null;
    }
  };

  let res: Response;
  const firstByte = setTimeout(() => upstream.abort(), firstByteMs);
  try {
    res = await fetch(`${base}/chat/completions`, {
      method: "POST", headers, signal: upstream.signal,
      body: JSON.stringify({
        model: modelId, stream: true, max_tokens: chat.max_output_tokens,
        messages: [{ role: "system", content: system }, ...chat.messages],
        provider: {
          data_collection: "deny",
          require_parameters: true, // only providers that honour max_tokens
          max_price: { prompt: String(chat.max_input_usd_per_m), completion: String(chat.max_output_usd_per_m) },
        },
      }),
    });
  } catch {
    log({ event: "provider_unreachable", model });
    await settle(null, "", "failed", true); // may have been billed, so count it
    return fail("provider_busy");
  } finally {
    clearTimeout(firstByte);
  }
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    // 404 usually means: wrong model id, or dearer than the ceiling in model_limits.
    log({ event: "provider_refused", model, status: res.status });
    await settle(0, "", "failed", true);
    return fail(res.status === 429 || res.status === 503 ? "provider_busy" : "provider_error");
  }
  const upstreamBody = res.body;

  let stoppedByUser = false;
  const encoder = new TextEncoder();

  const pump = async (out: ReadableStreamDefaultController<Uint8Array>) => {
    const send = (event: string, data: unknown) => {
      if (stoppedByUser) return;
      try { out.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)); } catch { /* client gone */ }
    };
    let text = "", cost: number | null = null, generation = "", finish = "", broke = false, timedOut = false;
    const deadline = setTimeout(() => { timedOut = true; upstream.abort(); }, totalMs);
    // Supabase only notices that a user left when we write to them. Without this,
    // pressing Stop while the model is silent would leave it running, and billing.
    const heartbeat = setInterval(() => {
      if (!stoppedByUser) try { out.enqueue(encoder.encode(": ping\n\n")); } catch { /* client gone */ }
    }, deps.timeouts?.heartbeatMs ?? 1000);

    send("start", { conversation_id: chat.conversation_id });
    try {
      for await (const data of sseData(upstreamBody)) {
        if (data === "[DONE]") break;
        let chunk;
        try { chunk = JSON.parse(data); } catch { continue; }
        generation ||= chunk.id ?? "";
        if (typeof chunk.usage?.cost === "number") cost = chunk.usage.cost;
        if (chunk.error) { broke = true; log({ event: "provider_stream_error", model, code: Number(chunk.error.code) || 0 }); break; }
        const choice = chunk.choices?.[0];
        const delta = choice?.delta?.content;
        if (typeof delta === "string" && delta) { text += delta; send("delta", { text: delta }); }
        if (choice?.finish_reason) finish = choice.finish_reason;
      }
    } catch {
      broke = !stoppedByUser && !timedOut;
    } finally {
      clearTimeout(deadline);
      clearInterval(heartbeat);
      upstream.abort();
    }

    // A stream that just ends, with no finish reason, was cut off.
    if (!finish && !stoppedByUser && !timedOut) broke = true;
    const status: ReplyStatus = stoppedByUser ? "stopped" : broke || (!text && !stoppedByUser) ? "failed"
      : timedOut || finish === "length" ? "truncated" : "complete";
    const messageId = await settle(cost, text, status, status === "failed" && !text);

    if (status === "failed") send("error", { error: "provider_error", message_id: messageId });
    else send("done", { message_id: messageId, status });
    if (!stoppedByUser) try { out.close(); } catch { /* client gone */ }

    // Stopped or cut off: usage never arrived. Ask for the real price afterwards.
    if (cost === null && generation) {
      for (let attempt = 1; attempt <= 3; attempt++) {
        await new Promise((r) => setTimeout(r, (deps.timeouts?.costRetryMs ?? 2000) * attempt));
        try {
          const r = await fetch(`${base}/generation?id=${encodeURIComponent(generation)}`, { headers, signal: AbortSignal.timeout(5000) });
          const real = r.ok ? (await r.json())?.data?.total_cost : (await r.body?.cancel(), null);
          if (typeof real === "number") { await deps.db.correctCost(chat.request_id, real); return; }
        } catch { /* try again; the full reservation stays counted meanwhile */ }
      }
    }
  };

  const stop = () => { stoppedByUser = true; upstream.abort(); };
  req.signal.addEventListener("abort", stop, { once: true });
  if (req.signal.aborted) stop(); // left while we waited for the provider
  const stream = new ReadableStream<Uint8Array>({
    start(controller) { deps.waitUntil(pump(controller)); },
    cancel: stop,
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" },
  });
}
