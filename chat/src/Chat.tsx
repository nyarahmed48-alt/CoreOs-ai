import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { MODEL_KEYS, type ModelKey } from "../supabase/functions/chat/models.ts";
import { ChatError, errorKey, sendMessage } from "./chatApi";
import { LegalLinks } from "./Legal";
import type { Lang, T } from "./strings";
import { Alert, Button, Quiet } from "./ui";

interface Message { role: "user" | "assistant"; text: string; model: ModelKey; note?: "stopped" | "truncated" }

const NAMES: Record<ModelKey, string> = { verano: "Verano", aurelis: "Aurelis", calyx: "Calyx" };

// Phase 1 screen: one live chat. History, markdown, regenerate and edit come in Phase 2.
export function Chat({ t, lang }: { t: T; lang: Lang }) {
  const [model, setModel] = useState<ModelKey>("verano");
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [conversation, setConversation] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ChatError | null>(null);
  const abort = useRef<AbortController | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { if (atEnd.current) list.current?.scrollTo({ top: list.current.scrollHeight }); }, [messages, error]);

  const send = async () => {
    const content = draft.trim();
    if (!content || abort.current) return;
    const controller = (abort.current = new AbortController());
    const before = messages;
    let reply = "";
    const show = (note?: Message["note"]) =>
      setMessages([...before, { role: "user", text: content, model }, { role: "assistant", text: reply, model, note }]);

    atEnd.current = true;
    setDraft(""); setError(null); setBusy(true); show();
    try {
      const status = await sendMessage({
        model, content, conversationId: conversation, signal: controller.signal,
        onStart: setConversation, onText: (x) => { reply += x; show(); },
      });
      show(status === "truncated" ? "truncated" : undefined);
    } catch (e) {
      if (controller.signal.aborted) show("stopped");
      else {
        setError(e instanceof ChatError ? e : new ChatError("failed"));
        if (!reply) { setMessages(before); setDraft((d) => d || content); } // never lose what they typed
      }
    } finally {
      abort.current = null;
      setBusy(false);
    }
  };

  const onSubmit = (e: FormEvent) => { e.preventDefault(); void send(); };
  const onKey = (e: KeyboardEvent) => {
    const touch = matchMedia("(pointer: coarse)").matches; // on phones, Enter adds a line
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !touch) { e.preventDefault(); void send(); }
  };

  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 pb-2">
        <label className="flex min-w-0 items-center gap-2 text-sm text-muted">{t("model")}
          <select value={model} onChange={(e) => setModel(e.target.value as ModelKey)} className="min-h-11 rounded-xl border border-field bg-panel px-3 text-base text-text">
            {MODEL_KEYS.map((k) => <option key={k} value={k}>{NAMES[k]}</option>)}
          </select>
        </label>
        <Quiet disabled={busy || !messages.length} onClick={() => { setMessages([]); setConversation(null); setError(null); }}>{t("newChat")}</Quiet>
      </div>

      <main ref={list} onScroll={(e) => { const x = e.currentTarget; atEnd.current = x.scrollHeight - x.scrollTop - x.clientHeight < 80; }} className="flex-1 overflow-y-auto px-4 py-5">
        {!messages.length && (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <h1 className="text-2xl font-bold">{t("empty")}</h1>
            <p className="text-muted"><bdi>{NAMES[model]}</bdi>: {t(model)}</p>
            <LegalLinks lang={lang} />
          </div>
        )}
        <ol className="flex flex-col gap-5">
          {messages.map((m, i) => {
            const live = busy && i === messages.length - 1;
            return (
              <li key={i} className={m.role === "user" ? "ms-auto max-w-[85%] rounded-3xl bg-panel px-4 py-3" : ""}>
                <span className={m.role === "user" ? "sr-only" : "mb-1 block text-sm font-semibold text-accent"}>{m.role === "user" ? t("you") : NAMES[m.model]}</span>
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

      <form onSubmit={onSubmit} className="flex items-end gap-2 px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <textarea dir="auto" rows={1} aria-label={t("placeholder")} placeholder={t("placeholder")} value={draft} maxLength={20000}
          onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey}
          className="field-sizing-content max-h-40 min-h-12 min-w-0 flex-1 resize-none rounded-2xl border border-field bg-panel px-4 py-3 text-base" />
        {busy
          ? <Button onClick={() => abort.current?.abort()}>{t("stop")}</Button>
          : <Button type="submit" disabled={!draft.trim()}>{t("send")}</Button>}
      </form>
    </>
  );
}
