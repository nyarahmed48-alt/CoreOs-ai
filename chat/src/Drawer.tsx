import { useEffect, useState } from "react";
import { Icon } from "./icons";
import { LegalLinks, pageHref } from "./Legal";
import { Panel } from "./Panel";
import type { Lang, T } from "./strings";
import { supabase } from "./supabase";
import { Quiet, Round, Wordmark } from "./ui";

interface Props {
  open: boolean; onClose: () => void; t: T; lang: Lang; onLang: () => void;
  current: string | null; onOpen: (id: string) => void; onNew: () => void;
}
type Chats = { id: string; title: string }[];

export function Drawer({ open, onClose, t, lang, onLang, current, onOpen, onNew }: Props) {
  const [chats, setChats] = useState<Chats | "error" | null>(null);
  const [owner, setOwner] = useState(false);
  useEffect(() => { supabase.rpc("is_admin").then(({ data }) => setOwner(data === true)); }, []);
  useEffect(() => {
    if (!open) return;
    let stale = false;
    supabase.from("conversations").select("id,title").order("updated_at", { ascending: false }).limit(50)
      .then(({ data, error }) => { if (!stale) setChats(error ? "error" : (data as Chats)); });
    return () => { stale = true; };
  }, [open]);

  return (
    <Panel open={open} onClose={onClose} label={t("menu")} side="start">
      <div className="flex h-full flex-col gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between"><Wordmark className="text-xl" /><Round label={t("close")} onClick={onClose}><Icon name="close" /></Round></div>
        <button type="button" onClick={() => { onNew(); onClose(); }} className="flex min-h-12 items-center gap-3 rounded-full bg-raised px-4"><Icon name="compose" className="size-5 text-accent" />{t("newChat")}</button>
        <h2 className="mt-2 px-2 text-sm text-muted">{t("recent")}</h2>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          {chats === null && <p className="px-2 text-muted">{t("loading")}…</p>}
          {chats === "error" && <p role="alert" className="px-2 text-danger">{t("err_chats")}</p>}
          {Array.isArray(chats) && !chats.length && <p className="px-2 text-muted">{t("noChats")}</p>}
          <ul>
            {Array.isArray(chats) && chats.map((c) => (
              <li key={c.id}>
                <button type="button" aria-current={c.id === current || undefined} onClick={() => { onOpen(c.id); onClose(); }}
                  className={`min-h-12 w-full rounded-2xl px-3 text-start hover:bg-raised ${c.id === current ? "bg-raised" : ""}`}>
                  <span className="block truncate"><bdi>{c.title}</bdi></span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="border-t border-line pt-2">
          {owner && <a href={pageHref("owner")} className="flex min-h-12 items-center gap-3 rounded-2xl px-3 hover:bg-raised"><Icon name="owner" className="size-5 text-accent" />{t("owner")}</a>}
          <div className="flex justify-between">
            <Quiet lang={lang === "ar" ? "en" : "ar"} onClick={onLang}>{lang === "ar" ? "English" : "العربية"}</Quiet>
            <Quiet onClick={() => void supabase.auth.signOut({ scope: "local" })}>{t("signOut")}</Quiet>
          </div>
          <LegalLinks lang={lang} />
        </div>
      </div>
    </Panel>
  );
}
