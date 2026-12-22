import { sseData } from "../supabase/functions/chat/sse.ts";
import type { Effort, ModelKey } from "../supabase/functions/chat/models.ts";
import type { Key } from "./strings";
import { functionsUrl, publishableKey, supabase } from "./supabase";

export class ChatError extends Error {
  constructor(readonly code: string, readonly limit?: number) { super(code); }
}

const TEXT: Record<string, Key> = {
  offline: "err_offline", provider_busy: "err_busy", user_limit: "err_user_limit", global_cap: "err_global_cap",
  ai_disabled: "err_paused", model_disabled: "err_paused", not_configured: "err_not_configured",
  message_too_long: "err_too_long", session: "err_session", load_chat: "err_chat",
};
export const errorKey = (code: string): Key => TEXT[code] ?? "err_failed";

export interface SendArgs {
  model: ModelKey;
  effort: Effort;
  content: string;
  conversationId: string | null;
  signal: AbortSignal;
  onStart: (conversationId: string) => void;
  onText: (text: string) => void;
}

/** Sends one message and streams the reply. Resolves with how the reply ended. */
export async function sendMessage(a: SendArgs): Promise<"complete" | "truncated"> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new ChatError("session");

  let res: Response;
  try {
    res = await fetch(`${functionsUrl}/chat`, {
      method: "POST", signal: a.signal,
      headers: { Authorization: `Bearer ${data.session.access_token}`, apikey: publishableKey, "Content-Type": "application/json" },
      body: JSON.stringify({ model: a.model, effort: a.effort, content: a.content, conversation_id: a.conversationId }),
    });
  } catch (e) {
    if (a.signal.aborted) throw e;
    throw new ChatError("offline");
  }
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => ({}));
    throw new ChatError(res.status === 401 ? "session" : body.error ?? "failed", body.limit);
  }

  try {
    for await (const raw of sseData(res.body)) {
      const e = JSON.parse(raw);
      if (e.conversation_id) a.onStart(e.conversation_id);
      else if (typeof e.text === "string") a.onText(e.text);
      else if (e.error) throw new ChatError(e.error);
      else if (e.status) return e.status === "truncated" ? "truncated" : "complete";
    }
  } catch (e) {
    if (a.signal.aborted || e instanceof ChatError) throw e;
  }
  throw new ChatError("failed"); // the stream ended without saying it was done
}
