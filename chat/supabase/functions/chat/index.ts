import { withSupabase } from "@supabase/server";
import { corsHeaders } from "./cors.ts";
import { type Begun, type ChatDb, handleChat, type Refused } from "./handler.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

// deno-lint-ignore no-explicit-any
const chatDb = (admin: any): ChatDb => {
  const rpc = async (name: string, args: Record<string, unknown>) => {
    const { data, error } = await admin.rpc(name, args);
    if (error) throw new Error(error.code ?? "db_error"); // code only: messages can quote data
    return data;
  };
  return {
    settings: async (model) => {
      const [app, limits] = await Promise.all([
        admin.from("app_settings").select("company_facts").single(),
        admin.from("model_limits").select("engine").eq("model", model).single(),
      ]);
      const error = app.error ?? limits.error;
      if (error) throw new Error(error.code ?? "db_error");
      return { facts: app.data.company_facts, engine: limits.data.engine ?? "" };
    },
    begin: (a) => rpc("begin_chat", {
      p_user: a.user, p_model: a.model, p_conversation: a.conversation, p_content: a.content, p_system_bytes: a.systemBytes,
    }) as Promise<Begun | Refused>,
    settle: (a) => rpc("settle_chat", {
      p_request: a.request, p_cost: a.cost, p_content: a.content, p_status: a.status, p_refund: a.refund,
    }) as Promise<string | null>,
    correctCost: (request, cost) => rpc("correct_chat_cost", { p_request: request, p_cost: cost }) as Promise<void>,
  };
};

// auth: "user" rejects anything without a valid signed-in user's token.
const authed = withSupabase(
  { auth: "user", cors: "disabled", errors: { detailed: false } },
  (req, ctx) => handleChat(req, ctx.userClaims!.id, {
    db: chatDb(ctx.supabaseAdmin),
    env: (name) => Deno.env.get(name),
    waitUntil: (p) => EdgeRuntime.waitUntil(p),
  }),
);

export default {
  async fetch(req: Request): Promise<Response> {
    const cors = corsHeaders(req.headers.get("Origin"), Deno.env.get("ALLOWED_ORIGINS"));
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const res = await authed(req);
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    return new Response(res.body, { status: res.status, headers });
  },
};
