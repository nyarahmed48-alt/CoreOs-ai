import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { corsHeaders } from "../supabase/functions/chat/cors.ts";
import { handleChat } from "../supabase/functions/chat/handler.ts";
import { MODEL_KEYS, systemPrompt } from "../supabase/functions/chat/models.ts";
import { as, chatDb, newUser, pool, resetDb, spend, sql } from "./db";

// A stand-in for OpenRouter, over real HTTP.
type Reply = (res: ServerResponse, body: any, req: IncomingMessage) => unknown;
let reply: Reply, seen: any[] = [], realCost: number | null = null, closedEarly = false;
const chunk = (o: object) => `data: ${JSON.stringify({ id: "gen-1", ...o })}\n\n`;
const text = (t: string) => chunk({ choices: [{ delta: { content: t }, finish_reason: null }] });
const end = (reason = "stop", cost = 0.0003) =>
  chunk({ choices: [{ delta: { content: "" }, finish_reason: reason }], usage: { cost } }) + "data: [DONE]\n\n";
const server = createServer(async (req, res) => {
  if (req.url!.startsWith("/generation")) {
    res.writeHead(realCost === null ? 404 : 200).end(JSON.stringify({ data: { total_cost: realCost } }));
    return;
  }
  let raw = "";
  for await (const c of req) raw += c;
  const body = JSON.parse(raw);
  seen.push({ body, auth: req.headers.authorization });
  res.on("close", () => { if (!res.writableEnded) closedEarly = true; });
  await reply(res, body, req);
});

const pending: Promise<unknown>[] = [], logs: string[] = [];
let env: Record<string, string>;
const call = (user: string, body: unknown, timeouts = {}) => handleChat(
  new Request("http://x", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }), user,
  { db: chatDb, env: (n) => env[n], waitUntil: (p) => pending.push(p), log: (e) => logs.push(JSON.stringify(e)), timeouts: { costRetryMs: 5, ...timeouts } });
const events = async (r: Response) => (await r.text()).trim().split("\n\n").map((e) => {
  const [ev, data] = e.split("\n");
  return { event: ev.slice(7), ...JSON.parse(data.slice(6)) };
});
const hi = { model: "verano", content: "SECRET-TEXT" };

beforeAll(() => new Promise<void>((r) => server.listen(0, "127.0.0.1", r)));
afterAll(async () => { server.closeAllConnections(); server.close(); await pool.end(); });
beforeEach(async () => {
  await resetDb();
  seen = []; logs.length = 0; pending.length = 0; realCost = null; closedEarly = false;
  reply = (res) => { res.write(": OPENROUTER PROCESSING\n\n" + text("Hel") + text("lo")); res.end(end()); };
  env = {
    OPENROUTER_API_KEY: "k", VERANO_MODEL_ID: "test/v", AURELIS_MODEL_ID: "test/a", CALYX_MODEL_ID: "test/c",
    OPENROUTER_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  };
});

describe("streaming", () => {
  it("streams, saves the reply and records the real cost", async () => {
    const out = await events(await call(await newUser(), hi));
    expect(out.map((e) => e.event)).toEqual(["start", "delta", "delta", "done"]);
    expect(out.at(-1)!.status).toBe("complete");
    expect(await sql("select role, content, status from public.messages order by seq")).toEqual([
      { role: "user", content: "SECRET-TEXT", status: "complete" }, { role: "assistant", content: "Hello", status: "complete" }]);
    expect(await spend()).toEqual({ reserved: 0, spent: 0.0003 });
  });

  it("delivers the first words before the reply is finished", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    reply = async (res) => { res.write(text("first")); await gate; res.end(end()); };
    const reader = (await call(await newUser(), hi)).body!.getReader();
    let got = "";
    while (!got.includes("first")) got += new TextDecoder().decode((await reader.read()).value);
    release();
    while (!(await reader.read()).done);
  });

  it("keeps Arabic letters whole when a packet splits them", async () => {
    reply = async (res) => {
      const bytes = Buffer.from(text("مرحبا بغداد"));
      const cut = bytes.indexOf(Buffer.from("ب")) + 1;
      res.write(bytes.subarray(0, cut)); await new Promise((r) => setTimeout(r, 20)); res.write(bytes.subarray(cut)); res.end(end());
    };
    const out = await events(await call(await newUser(), hi));
    expect(out[1].text).toBe("مرحبا بغداد");
  });

  it("stop: cancels the provider, keeps the partial reply, then corrects the cost", async () => {
    realCost = 0.0001;
    reply = (res) => { res.write(text("partial")); };
    const reader = (await call(await newUser(), hi)).body!.getReader();
    let got = "";
    while (!got.includes("partial")) got += new TextDecoder().decode((await reader.read()).value);
    await reader.cancel();
    await Promise.all(pending);
    expect(await sql("select content, status from public.messages where role='assistant'")).toEqual([{ content: "partial", status: "stopped" }]);
    expect(await spend()).toEqual({ reserved: 0, spent: 0.0001 });
    expect(await sql("select messages from public.usage_daily")).toEqual([{ messages: 1 }]);
    expect(closedEarly).toBe(true);
  });

  it("notices a user who left before the provider answered", async () => {
    const gone = new AbortController();
    reply = (res) => { gone.abort(); res.write(text("late")); };
    await handleChat(new Request("http://x", { method: "POST", body: JSON.stringify(hi), signal: gone.signal }), await newUser(),
      { db: chatDb, env: (n) => env[n], waitUntil: (p) => pending.push(p), timeouts: { costRetryMs: 5 } });
    await Promise.all(pending);
    expect(closedEarly).toBe(true);
    expect((await spend()).reserved).toBe(0);
  });

  it("gives all three models the company facts, and picks up edits at once", async () => {
    const user = await newUser();
    for (const facts of ["CoreOs opens at nine. افتح", "CoreOs opens at ten."]) {
      await sql("update public.app_settings set company_facts = $1", [facts]);
      for (const model of MODEL_KEYS) {
        await (await call(user, { ...hi, model })).text();
        const prompt = seen.at(-1).body.messages[0].content;
        expect(prompt).toContain(facts);
        expect(prompt.indexOf("Safety. These rules win")).toBeLessThan(prompt.indexOf(facts));
      }
    }
    expect(systemPrompt("verano")).not.toContain("Facts about CoreOs");
    await expect(as(user, "select company_facts from public.app_settings")).rejects.toThrow(/permission denied/);
    expect(logs.join()).not.toContain("opens at");
  });

  it("uses the model the owner chose, and the secret when none is chosen", async () => {
    const user = await newUser();
    delete env.VERANO_MODEL_ID;
    await sql("update public.model_limits set engine = 'maker/new' where model = 'verano'");
    await (await call(user, hi)).text();
    await (await call(user, { ...hi, model: "calyx" })).text();
    expect(seen.map((s) => s.body.model)).toEqual(["maker/new", "test/c"]);
  });

  it("passes the chosen effort on and refuses an unknown one", async () => {
    const user = await newUser();
    for (const effort of ["low", "high"] as const) {
      await (await call(user, { ...hi, effort })).text();
      expect(seen.at(-1).body.messages[0].content).toBe(systemPrompt("verano", effort));
      expect(seen.at(-1).body.messages[0].content).toContain(`Effort: ${effort}`);
    }
    expect((await call(user, { ...hi, effort: "max" })).status).toBe(400);
    expect(seen.length).toBe(2);
  });

  it("sends heartbeats while the model is silent, so a stop is noticed", async () => {
    reply = async (res) => { res.write(text("a")); await new Promise((r) => setTimeout(r, 60)); res.end(end()); };
    expect(await (await call(await newUser(), hi, { heartbeatMs: 10 })).text()).toContain(": ping");
  });

  it("marks replies cut by the length limit or our deadline as truncated", async () => {
    reply = (res) => { res.write(text("long")); res.end(end("length")); };
    expect((await events(await call(await newUser(), hi))).at(-1)!.status).toBe("truncated");
    reply = (res) => { res.write(text("slow")); };
    expect((await events(await call(await newUser(), hi, { totalMs: 80 }))).at(-1)!.status).toBe("truncated");
  });

  it("reports an error, and gives the message back, when nothing was produced", async () => {
    reply = (res) => res.end(chunk({ error: { code: 502, message: "SECRET-TEXT upstream" }, choices: [{ delta: {}, finish_reason: "error" }] }));
    const out = await events(await call(await newUser(), hi));
    expect(out.at(-1)).toMatchObject({ event: "error", error: "provider_error" });
    expect(await sql("select messages from public.usage_daily")).toEqual([{ messages: 0 }]);
  });

  it("does not present a dropped connection as a finished reply", async () => {
    reply = (res) => { res.write(text("half")); setTimeout(() => res.destroy(), 20); };
    expect((await events(await call(await newUser(), hi))).at(-1)!.event).toBe("error");
    expect(await sql("select status from public.messages where role='assistant'")).toEqual([{ status: "failed" }]);
  });
});

describe("model routing", () => {
  it.each([["verano", "test/v"], ["aurelis", "test/a"], ["calyx", "test/c"]] as const)("%s uses its own id, prompt, limits and price ceiling", async (model, id) => {
    await events(await call(await newUser(), { model, content: "hi" }));
    const { body, auth } = seen[0];
    const [lim] = await sql("select * from public.model_limits where model=$1", [model]);
    expect(auth).toBe("Bearer k");
    expect(body.model).toBe(id);
    expect(body.max_tokens).toBe(lim.max_output_tokens);
    expect(body.messages[0]).toEqual({ role: "system", content: systemPrompt(model) });
    expect(body.provider).toMatchObject({ data_collection: "deny", require_parameters: true });
    expect(Number(body.provider.max_price.completion)).toBe(Number(lim.max_output_usd_per_m));
  });

  it("switches model mid-chat and keeps the history", async () => {
    const u = await newUser();
    const [start] = await events(await call(u, hi));
    await events(await call(u, { model: "aurelis", content: "next", conversation_id: start.conversation_id }));
    expect(seen[1].body.model).toBe("test/a");
    expect(seen[1].body.messages.slice(1).map((m: any) => m.content)).toEqual(["SECRET-TEXT", "Hello", "next"]);
  });

  it("every prompt has the identity and safety rules", () => {
    for (const m of MODEL_KEYS) {
      expect(systemPrompt(m)).toContain("third-party");
      expect(systemPrompt(m)).toContain("sexual content involving minors");
      expect(systemPrompt(m)).not.toContain("{name}");
    }
  });
});

describe("refusals", () => {
  it.each([
    ["bad JSON", "{"], ["unknown model", { model: "gpt", content: "x" }], ["no content", { model: "verano" }],
    ["bad chat id", { ...hi, conversation_id: "1 or 1=1" }], ["null byte", { model: "verano", content: "a\u0000b" }],
    ["huge body", { model: "verano", content: "x".repeat(200_000) }],
  ])("rejects %s without calling the AI", async (_n, body) => {
    expect((await call(await newUser(), body)).status).toBe(400);
    expect(seen).toHaveLength(0);
  });

  it("says not configured, and charges nothing, until the key and model ids are set", async () => {
    const u = await newUser();
    for (const name of ["OPENROUTER_API_KEY", "VERANO_MODEL_ID"]) {
      const saved = env[name]; env[name] = "";
      const r = await call(u, hi);
      expect([r.status, await r.json()]).toEqual([503, { error: "not_configured" }]);
      env[name] = saved;
    }
    expect(await sql("select * from public.chat_requests")).toHaveLength(0);
  });

  it("refunds the message when the provider refuses, and maps busy to busy", async () => {
    const u = await newUser();
    reply = (res) => { res.writeHead(404).end('{"error":{"message":"SECRET-TEXT"}}'); };
    expect(await (await call(u, hi)).json()).toEqual({ error: "provider_error" });
    reply = (res) => { res.writeHead(429).end("{}"); };
    expect(await (await call(u, hi)).json()).toEqual({ error: "provider_busy" });
    reply = () => {};
    expect(await (await call(u, hi, { firstByteMs: 60 })).json()).toEqual({ error: "provider_busy" });
    expect(await sql("select messages from public.usage_daily")).toEqual([{ messages: 0 }]);
  });

  it("returns 429 with the limit once the user's day is used up", async () => {
    await sql("update public.model_limits set daily_messages = 1");
    const u = await newUser();
    await events(await call(u, hi));
    const r = await call(u, hi);
    expect([r.status, await r.json()]).toEqual([429, { error: "user_limit", limit: 1 }]);
    expect(seen).toHaveLength(1);
  });

  it("never logs message text or provider error text", async () => {
    const u = await newUser();
    reply = (res) => { res.writeHead(500).end("SECRET-TEXT"); };
    await call(u, hi);
    reply = (res) => res.end(chunk({ error: { code: 500, message: "SECRET-TEXT" } }));
    await events(await call(u, hi));
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join()).not.toContain("SECRET-TEXT");
  });
});

describe("CORS", () => {
  it("allows the Android app and configured sites only", () => {
    const allow = (o: string) => corsHeaders(o, "https://chat.example.com/, http://localhost:5173")["Access-Control-Allow-Origin"];
    expect(allow("https://localhost")).toBe("https://localhost");
    expect(allow("https://chat.example.com")).toBe("https://chat.example.com");
    expect(allow("https://evil.example")).toBeUndefined();
    expect(allow("https://chat.example.com.evil.example")).toBeUndefined();
  });
});
