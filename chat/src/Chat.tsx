import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { type Effort, EFFORTS, MODEL_KEYS, type ModelKey } from "../supabase/functions/chat/models.ts";
import { ChatError, errorKey, sendMessage } from "./chatApi";
import { Drawer } from "./Drawer";
import { Icon, Mark } from "./icons";
import { ModelSheet, NAMES, TINT } from "./ModelSheet";
import type { Lang, T } from "./strings";
import { supabase } from "./supabase";
import { Alert, Round } from "./ui";

interface Message { role: "user" | "assistant"; text: string; model: ModelKey; note?: "stopped" | "truncated" | "err_failed" }

interface Row { role: Message["role"]; model: ModelKey | null; content: string; status: string }

/** Remembers a choice in this browser; falls back when storage is off or the value is gone. */
function useSaved<V extends string>(key: string, allowed: readonly V[], fallback: V) {
  const [value, setValue] = useState<V>(() => {
    try { return allowed.find((x) => x === localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  });
  return [value, (v: V) => { setValue(v); try { localStorage.setItem(key, v); } catch { /* private mode */ } }] as const;
}

const greeting = () => {
  const hour = new Date().getHours();
  return hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 17 ? "afternoon" : "evening";
};

// Markdown, regenerate, edit, and searching, renaming or deleting chats come in Phase 2.
export function Chat({ t, lang, onLang }: { t: T; lang: Lang; onLang: () => void }) {
  const [model, setModel] = useSaved<ModelKey>("model", MODEL_KEYS, "verano");
  const [effort, setEffort] = useSaved<Effort>("effort", EFFORTS, "medium");
  const [panel, setPanel] = useState<"model" | "menu" | null>(null);
  const [opening, setOpening] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [conversation, setConversation] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ChatError | null>(null);
  const abort = useRef<AbortController | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const wanted = useRef<string | null>(null);

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { if (atEnd.current) list.current?.scrollTo({ top: list.current.scrollHeight }); }, [messages, error]);

  /** Leaves the current chat, stopping a reply that is still being written. */
  const reset = (id: string | null) => {
    abort.current?.abort();
    abort.current = null;
    wanted.current = id;
    atEnd.current = true;
    setMessages([]); setConversation(id); setError(null); setBusy(false); setOpening(Boolean(id));
  };

  const openChat = async (id: string) => {
    reset(id);
    const { data, error } = await supabase.from("messages").select("role,model,content,status").eq("conversation_id", id).order("seq");
    if (wanted.current !== id) return; // another chat was opened meanwhile
    setOpening(false);
    if (error) { setConversation(null); setError(new ChatError("load_chat")); return; }
    setMessages((data as Row[]).map((m) => ({
      role: m.role, text: m.content, model: m.model ?? "verano",
      note: m.status === "failed" ? "err_failed" : m.status === "stopped" || m.status === "truncated" ? m.status : undefined,
    })));
  };

  const send = async () => {
    const content = draft.trim();
    if (!content || abort.current || opening) return;
    const controller = (abort.current = new AbortController());
    const before = messages;
    let reply = "";
    const here = () => abort.current === controller; // false once they opened another chat
    const show = (note?: Message["note"]) => here() &&
      setMessages([...before, { role: "user", text: content, model }, { role: "assistant", text: reply, model, note }]);

    atEnd.current = true;
    setDraft(""); setError(null); setBusy(true); show();
    try {
      const status = await sendMessage({
        model, effort, content, conversationId: conversation, signal: controller.signal,
        onStart: (id) => { if (here()) setConversation(id); }, onText: (x) => { reply += x; show(); },
      });
      show(status === "truncated" ? "truncated" : undefined);
    } catch (e) {
      if (!here()) return;
      if (controller.signal.aborted) show("stopped");
      else {
        setError(e instanceof ChatError ? e : new ChatError("failed"));
        if (!reply) { setMessages(before); setDraft((d) => d || content); } // never lose what they typed
      }
    } finally {
      if (here()) { abort.current = null; setBusy(false); }
    }
  };

  const onSubmit = (e: FormEvent) => { e.preventDefault(); void send(); };
  const onKey = (e: KeyboardEvent) => {
    const touch = matchMedia("(pointer: coarse)").matches; // on phones, Enter adds a line
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !touch) { e.preventDefault(); void send(); }
  };

  const fresh = !messages.length && !opening;
  return (
    <>
      <header className="flex items-center justify-between px-4 py-3">
        <Round label={t("menu")} onClick={() => setPanel("menu")}><Icon name="menu" className="size-6 rtl:-scale-x-100" /></Round>
        {!fresh && <Round label={t("newChat")} onClick={() => reset(null)}><Icon name="compose" /></Round>}
      </header>

      <main ref={list} onScroll={(e) => { const x = e.currentTarget; atEnd.current = x.scrollHeight - x.scrollTop - x.clientHeight < 80; }} className="flex-1 overflow-y-auto px-5 py-3">
        {fresh && (
          <div className="flex min-h-full flex-col items-center justify-center gap-5 text-center">
            <Mark className="size-14" />
            <h1 className="text-3xl font-semibold tracking-tight">{t(greeting())}</h1>
          </div>
        )}
        {opening && <p className="text-center text-muted">{t("loading")}…</p>}
        <ol className="flex flex-col gap-6">
          {messages.map((m, i) => {
            const live = busy && i === messages.length - 1;
            return (
              <li key={i} className={m.role === "user" ? "ms-auto max-w-[85%] rounded-3xl bg-raised px-4 py-3" : ""}>
                {m.role === "user"
                  ? <span className="sr-only">{t("you")}</span>
                  : <span className={`mb-1 flex items-center gap-1.5 text-sm font-semibold ${TINT[m.model]}`}><Icon name={m.model} className="size-4" />{NAMES[m.model]}</span>}
                {/* dir=auto per paragraph keeps mixed Arabic and English readable */}
                {m.text.split("\n").map((line, j) => <p key={j} dir="auto" className="min-h-[1.6em] break-words leading-relaxed whitespace-pre-wrap">{line}</p>)}
                {live && !m.text && <p className="text-muted">{t("thinking")}…</p>}
                {m.note && <p className="mt-1 text-sm text-muted">{t(m.note)}</p>}
              </li>
            );
          })}
        </ol>
        {error && <div className="mt-5"><Alert>{t(errorKey(error.code), error.limit)}</Alert></div>}
        <p role="status" className="sr-only">{busy ? t("thinking") : ""}</p>
      </main>

      <form onSubmit={onSubmit} className="px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="rounded-[1.75rem] border border-field bg-panel p-2 focus-within:border-accent">
          <textarea dir={draft ? "auto" : undefined} rows={1} aria-label={t("placeholder")} placeholder={t("placeholder")} value={draft} maxLength={20000}
            onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey}
            className="field-sizing-content block max-h-40 min-h-12 w-full resize-none bg-transparent px-3 py-2.5 text-lg outline-none placeholder:text-muted" />
          <div className="flex items-center justify-between gap-2">
            <button type="button" aria-haspopup="dialog" onClick={() => setPanel("model")} className="flex min-h-11 min-w-0 items-center gap-2 rounded-full bg-raised px-4">
              <Icon name={model} className={`size-4 ${TINT[model]}`} /><span>{NAMES[model]}</span><span className="text-muted">{t(effort)}</span>
            </button>
            {busy
              ? <Round label={t("stop")} className="send" onClick={() => abort.current?.abort()}><Icon name="stop" /></Round>
              : <Round label={t("send")} className="send" type="submit" disabled={!draft.trim() || opening}><Icon name="send" /></Round>}
          </div>
        </div>
        <p className="px-3 pt-2 text-center text-xs text-muted">{t("early")}</p>
      </form>

      <ModelSheet open={panel === "model"} onClose={() => setPanel(null)} t={t} model={model} onModel={setModel} effort={effort} onEffort={setEffort} />
      <Drawer open={panel === "menu"} onClose={() => setPanel(null)} t={t} lang={lang} onLang={onLang} current={conversation} onOpen={(id) => void openChat(id)} onNew={() => reset(null)} />
    </>
  );
}
