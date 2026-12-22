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
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ai_consent_at: agreed ? "yes" : null }, error: null }) }) }) }),
  rpc: (name: string) => { agreed = name === "accept_ai_notice"; return ok; },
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

// Answers the app's own chat request, so the demo runs the real streaming code.
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  if (input !== `${functionsUrl}/chat`) return realFetch(input, init);
  const { model, content } = JSON.parse(String(init!.body)) as { model: ModelKey; content: string };
  const words = SAMPLE[model][/[\u0600-\u06ff]/.test(content) ? "ar" : "en"].split(/(?<=\s)/);
  const encoder = new TextEncoder();
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  return new Response(new ReadableStream({
    async start(out) {
      const send = (data: object) => out.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      init!.signal?.addEventListener("abort", () => out.error(new DOMException("Stopped", "AbortError")));
      try {
        send({ conversation_id: "demo" });
        await wait(700);
        for (const text of words) { send({ text }); await wait(55); }
        send({ status: "complete" });
        out.close();
      } catch { /* stopped */ }
    },
  }));
};
