// Signs in and chats against a running local Supabase (npx supabase start).
// Needs supabase/functions/.env to point OPENROUTER_BASE_URL at port 9999.
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { createServer } from "node:http";
import { createClient } from "@supabase/supabase-js";

const status = JSON.parse(execSync("npx --yes supabase@3.7.0 status -o json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const url = status.API_URL, key = status.PUBLISHABLE_KEY ?? status.ANON_KEY, mail = status.MAILPIT_URL ?? status.INBUCKET_URL;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (s) => console.log("ok  ", s);

let slow = false, providerClosed = false;
const ai = createServer(async (req, res) => {
  if (req.method === "GET") return res.writeHead(404).end();
  let raw = "";
  for await (const c of req) raw += c;
  const model = JSON.parse(raw).model;
  const send = (o) => res.write(`data: ${JSON.stringify({ id: "gen-1", ...o })}\n\n`);
  res.on("close", () => { if (!res.writableEnded) providerClosed = true; });
  send({ choices: [{ delta: { content: `مرحبا from ${model}. ` } }] });
  await wait(slow ? 60_000 : 1500);
  if (res.destroyed) return;
  send({ choices: [{ delta: { content: "end" }, finish_reason: "stop" }], usage: { cost: 0.0002 } });
  res.end("data: [DONE]\n\n");
});
await new Promise((r) => ai.listen(9999, "0.0.0.0", r));

async function signIn(email) {
  const c = createClient(url, key, { auth: { persistSession: false } });
  const sent = await c.auth.signInWithOtp({ email });
  assert.ifError(sent.error);
  let message;
  for (let i = 0; i < 20 && !message; i++) {
    await wait(500);
    const { messages } = await (await fetch(`${mail}/api/v1/messages`)).json();
    const found = messages.find((m) => m.To.some((x) => x.Address === email));
    if (found) message = await (await fetch(`${mail}/api/v1/message/${found.ID}`)).json();
  }
  assert.ok(message, "no sign-in email arrived");
  // The template puts the code alone in its own paragraph.
  const code = message.HTML.match(/>\s*(\d{6})\s*</)?.[1];
  assert.ok(code, `no 6-digit code in the email. Subject: ${message.Subject}. Body: ${message.HTML.slice(0, 900)}`);
  const wrong = await c.auth.verifyOtp({ email, token: code === "000000" ? "111111" : "000000", type: "email" });
  assert.ok(wrong.error, "a wrong code must fail");
  const { data, error } = await c.auth.verifyOtp({ email, token: code, type: "email" });
  assert.ifError(error);
  return { c, token: data.session.access_token, id: data.user.id };
}
const chat = (token, body, signal) => fetch(`${url}/functions/v1/chat`, {
  method: "POST", signal,
  headers: { apikey: key, Origin: "https://localhost", "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify({ model: "verano", content: "hi", ...body }),
});

const a = await signIn("a@example.com"), b = await signIn("b@example.com");
step("two users sign in with emailed codes; a wrong code fails");

const pre = await fetch(`${url}/functions/v1/chat`, { method: "OPTIONS", headers: { Origin: "https://localhost", "Access-Control-Request-Method": "POST" } });
// The local gateway may answer preflights itself with "*"; the live one does not.
assert.ok(["*", "https://localhost"].includes(pre.headers.get("access-control-allow-origin")));
step("the Android app's origin passes CORS");

assert.equal((await chat(null)).status, 401);
assert.equal((await chat("not.a.token")).status, 401);
step("no token and a bad token are rejected");

assert.equal((await (await chat(a.token)).json()).error, "consent_required");
for (const u of [a, b]) assert.ifError((await u.c.rpc("accept_ai_notice")).error);
step("chat needs consent first");

const res = await chat(a.token);
assert.equal(res.status, 200);
let first = 0, last = 0, text = "";
const dec = new TextDecoder();
for await (const part of res.body) { last = Date.now(); first ||= text.includes("مرحبا") ? first : 0; text += dec.decode(part, { stream: true }); if (!first && text.includes("مرحبا")) first = Date.now(); }
assert.match(text, /مرحبا from test\/verano/);
assert.match(text, /"status":"complete"/);
assert.ok(last - first > 1000, `words must arrive before the end (gap ${last - first} ms)`);
step(`the reply streams live (first words ${last - first} ms before the end)`);

const mine = await a.c.from("messages").select("role,user_id").order("seq");
assert.deepEqual(mine.data.map((m) => m.role), ["user", "assistant"]);
assert.deepEqual((await b.c.from("messages").select("id")).data, []);
assert.ok((await a.c.from("messages").insert({ conversation_id: a.id, user_id: a.id, role: "assistant", content: "x" })).error);
assert.ok((await a.c.from("app_settings").select("*")).error);
step("messages are saved, private to their owner, and cannot be forged");

slow = true;
const stop = new AbortController();
const r2 = await chat(a.token, {}, stop.signal);
await r2.body.getReader().read();
await wait(500);
stop.abort();
let saved;
for (let i = 0; i < 20 && !saved; i++) { await wait(500); saved = (await a.c.from("messages").select("status").eq("status", "stopped")).data?.[0]; }
assert.ok(saved, "a stopped reply must be saved");
assert.ok(providerClosed, "stopping must cancel the provider call");
step("stop cancels the AI and keeps the partial reply");

assert.equal((await a.c.rpc("is_admin")).data, false);
assert.ok((await a.c.rpc("get_owner_settings")).error);
assert.ok((await a.c.from("admins").insert({ email: "x@example.com" })).error);
step("an ordinary user cannot open or change the owner settings");

assert.ifError((await a.c.rpc("delete_my_account")).error);
assert.ok((await a.c.auth.getUser(a.token)).error, "a deleted account must no longer exist");
assert.deepEqual((await a.c.from("messages").select("id")).data, []);
assert.equal((await (await chat(a.token)).json()).error, "consent_required");
assert.ok(!(await b.c.auth.getUser(b.token)).error);
step("a user can delete their account, and an old token cannot chat afterwards");

console.log("\nAll full-stack checks passed.");
process.exit(0);
