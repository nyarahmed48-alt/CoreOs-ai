// Stands in for src/supabase.ts in the demo build (npm run build:demo) only.
// Nothing leaves the browser: no account, no AI, no network calls.
import type { ModelKey } from "../supabase/functions/chat/models.ts";

export const isDemo = true;
export const configured = true;
export const publishableKey = "demo";
export const functionsUrl = "/demo";

type Session = { access_token: string; user: { id: string } } | null;
let session: Session = null;
let agreed = false;
interface Row { role: string; model: ModelKey | null; content: string; status: string }
let chats: { id: string; title: string; messages: Row[] }[] = []; // gone when the page closes
const listeners = new Set<(event: string, s: Session) => void>();
const change = (s: Session) => { session = s; listeners.forEach((l) => l("DEMO", s)); };
const ok = Promise.resolve({ data: null, error: null });

export const supabase = {
  auth: {
    getSession: async () => ({ data: { session } }),
    onAuthStateChange: (l: (event: string, s: Session) => void) => {
      listeners.add(l);
      return { data: { subscription: { unsubscribe: () => listeners.delete(l) } } };
    },
    signInWithOtp: () => ok,
    verifyOtp: () => { change({ access_token: "demo", user: { id: "demo" } }); return ok; },
    signOut: () => { change(null); return ok; },
  },
  from: (table: string) => {
    let id = "";
    const query = {
      select: () => query, order: () => query, limit: () => query,
      eq: (_column: string, value: string) => { id = value; return query; },
      maybeSingle: async () => ({ data: { ai_consent_at: agreed ? "yes" : null }, error: null }),
      then: (done: (r: object) => unknown) => Promise.resolve({
        data: table === "conversations" ? chats.map(({ id, title }) => ({ id, title })) : chats.find((c) => c.id === id)?.messages ?? [],
        error: null,
      }).then(done),
    };
    return query;
  },
  rpc: async (name: string, args?: { p: typeof owner }) => {
    if (name === "is_admin") return { data: true, error: null };
    if (name === "get_owner_settings") return { data: structuredClone(owner), error: null };
    if (name === "save_owner_settings") owner = structuredClone(args!.p);
    if (name === "accept_ai_notice") agreed = true;
    if (name === "delete_my_account") { agreed = false; chats = []; }
    return ok;
  },
};

const SAMPLE: Record<ModelKey, { en: string; ar: string }> = {
  verano: {
    en: "This is a sample reply from Verano, for fast, everyday questions.\n\nOnce a real AI model is connected, your answer will appear here word by word, just like this. Try the Stop button, switch model at the top, or write in Arabic.",
    ar: "هذا رد تجريبي من Verano، للأسئلة اليومية السريعة.\n\nعند ربط نموذج ذكاء اصطناعي حقيقي سيظهر جوابك هنا كلمة بكلمة، مثل هذا تمامًا. جرّب زر الإيقاف، أو غيّر النموذج من الأعلى، أو اكتب بالإنجليزية.",
  },
  aurelis: {
    en: "This is a sample reply from Aurelis, for deeper reasoning.\n\nA real answer would go step by step:\n1. State what we know and what we assume.\n2. Compare the options.\n3. End with a clear recommendation.\n\nAurelis replies can be longer than the others.",
    ar: "هذا رد تجريبي من Aurelis، للتفكير الأعمق.\n\nالجواب الحقيقي يسير خطوة بخطوة:\n1. تحديد ما نعرفه وما نفترضه.\n2. مقارنة الخيارات.\n3. توصية واضحة في النهاية.\n\nقد تكون ردود Aurelis أطول من غيرها.",
  },
  calyx: {
    en: "This is a sample reply from Calyx, for writing and ideas.\n\nThree opening lines for a Baghdad coffee shop:\n- The first cup knows your name.\n- Karrada mornings, poured slowly.\n- Stay for one. Leave after three.",
    ar: "هذا رد تجريبي من Calyx، للكتابة والأفكار.\n\nثلاث افتتاحيات لمقهى في بغداد:\n- أول فنجان يعرف اسمك.\n- صباحات الكرادة، على مهل.\n- تعال لفنجان، وابقَ لثلاثة.",
  },
};

const sampleModel = (engine: string, daily_messages: number, max_input_usd_per_m: number, max_output_usd_per_m: number) =>
  ({ enabled: true, engine, daily_messages, max_input_usd_per_m, max_output_usd_per_m });
let owner = {
  ai_enabled: true, daily_cap_usd: 5, used_today_usd: 0.42, company_facts: "CoreOs is an Iraqi software company based in Baghdad.",
  models: { verano: sampleModel("example/fast-model", 50, 0.5, 2.5), aurelis: sampleModel("", 10, 3, 15), calyx: sampleModel("", 20, 2, 10) },
};

// Answers the app's own chat request, so the demo runs the real streaming code.
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  // A made-up price list, so the owner page can be tried without a connection.
  if (input === "https://openrouter.ai/api/v1/models") return Response.json({ data: [
    { id: "example/fast-model", pricing: { prompt: "0.0000001", completion: "0.0000005" } },
    { id: "example/premium-model", pricing: { prompt: "0.000004", completion: "0.00002" } },
  ] });
  if (input !== `${functionsUrl}/chat`) return realFetch(input, init);
  const { model, content, conversation_id } = JSON.parse(String(init!.body)) as { model: ModelKey; content: string; conversation_id: string | null };
  const chat = chats.find((c) => c.id === conversation_id) ?? { id: `demo-${Date.now()}`, title: content.slice(0, 60), messages: [] };
  chats = [chat, ...chats.filter((c) => c !== chat)];
  const saved: Row = { role: "assistant", model, content: "", status: "stopped" };
  chat.messages.push({ role: "user", model: null, content, status: "complete" }, saved);
  const words = SAMPLE[model][/[\u0600-\u06ff]/.test(content) ? "ar" : "en"].split(/(?<=\s)/);
  const encoder = new TextEncoder();
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  return new Response(new ReadableStream({
    async start(out) {
      const send = (data: object) => out.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      init!.signal?.addEventListener("abort", () => out.error(new DOMException("Stopped", "AbortError")));
      try {
        send({ conversation_id: chat.id });
        await wait(700);
        for (const text of words) { send({ text }); saved.content += text; await wait(55); }
        saved.status = "complete";
        send({ status: "complete" });
        out.close();
      } catch { /* stopped */ }
    },
  }));
};
