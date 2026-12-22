import type { Session } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import { Chat } from "./Chat";
import { LegalLinks, LegalView } from "./Legal";
import { legalPageAt } from "./legal";
import { Owner } from "./Owner";
import { SignIn } from "./SignIn";
import { type Lang, readLang, translator } from "./strings";
import { configured, isDemo, supabase } from "./supabase";
import { Alert, Button, Quiet, Wordmark } from "./ui";

const currentPath = () => (isDemo ? location.hash.replace("#", "/") : location.pathname);

export function App() {
  const [lang, setLang] = useState<Lang>(readLang);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [consent, setConsent] = useState<boolean | "error" | undefined>(undefined);
  const [adult, setAdult] = useState(false);
  const t = translator(lang);
  const [path, setPath] = useState(currentPath);
  const legalPage = legalPageAt(path);
  const userId = session?.user.id;

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    try { localStorage.setItem("lang", lang); } catch { /* private mode */ }
  }, [lang]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const update = () => setPath(currentPath());
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);

  const loadConsent = useCallback(async () => {
    setConsent(undefined);
    if (!userId) return;
    const { data, error } = await supabase.from("profiles").select("ai_consent_at").eq("id", userId).maybeSingle();
    setConsent(error || !data ? "error" : Boolean(data.ai_consent_at));
  }, [userId]);
  useEffect(() => { void loadConsent(); }, [loadConsent]);

  const agree = async () => {
    const { error } = await supabase.rpc("accept_ai_notice");
    setConsent(error ? "error" : true);
  };

  const switchLang = () => setLang(lang === "ar" ? "en" : "ar");

  // iPhones lay the keyboard over the page instead of shrinking it, which would
  // hide the message box. Follow the part of the screen that is really visible.
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const fit = () => {
      if (view.scale > 1.01) return; // zoomed in, not a keyboard
      document.documentElement.style.setProperty("--app-height", `${view.height}px`);
      window.scrollTo(0, 0);
    };
    fit();
    view.addEventListener("resize", fit);
    return () => view.removeEventListener("resize", fit);
  }, []);

  let page;
  let inChat = false; // the chat has its own top bar
  if (legalPage) page = <LegalView page={legalPage} lang={lang} t={t} signedIn={Boolean(session)} />;
  else if (!configured) page = <Card><Alert>{t("setup")}</Alert></Card>;
  else if (session === undefined || (session && consent === undefined)) page = <Card><p role="status" className="text-center text-muted">{t("loading")}…</p></Card>;
  else if (!session) page = <Card><SignIn t={t} lang={lang} /></Card>;
  else if (consent === "error") page = <Card><Alert>{t("err_load")}</Alert><Button onClick={loadConsent}>{t("retry")}</Button></Card>;
  else if (!consent) page = (
    <Card>
      <h1 className="text-2xl font-bold">{t("noticeTitle")}</h1>
      <p>{t("noticeWrong")}</p>
      <p>{t("noticeProviders")}</p>
      <label className="flex min-h-12 items-center gap-3">
        <input type="checkbox" className="size-6 shrink-0 accent-accent-strong" checked={adult} onChange={(e) => setAdult(e.target.checked)} />{t("age")}
      </label>
      <LegalLinks lang={lang} />
      <Button disabled={!adult} onClick={agree}>{t("agree")}</Button>
    </Card>
  );
  else if (path.replace(/\/$/, "") === "/owner") page = <Owner t={t} />;
  else { inChat = true; page = <Chat key={userId} t={t} lang={lang} onLang={switchLang} />; }

  return (
    <div className="mx-auto app flex max-w-3xl flex-col pt-[env(safe-area-inset-top)]">
      {!inChat && <header className="flex items-center justify-between gap-2 px-4 py-2">
        <Wordmark className="text-xl" />
        <div className="flex">
          <Quiet lang={lang === "ar" ? "en" : "ar"} onClick={switchLang}>{lang === "ar" ? "English" : "العربية"}</Quiet>
          {session && <Quiet onClick={() => void supabase.auth.signOut({ scope: "local" })}>{t("signOut")}</Quiet>}
        </div>
      </header>}
      {isDemo && <p className="bg-accent-strong px-4 py-1.5 text-center text-sm text-white">{t("demo")}</p>}
      {page}
    </div>
  );
}

const Card = ({ children }: { children: React.ReactNode }) => (
  <main className="m-auto flex w-full max-w-sm flex-col gap-5 px-5 py-8 leading-relaxed">{children}</main>
);
