import type { Session } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import { Chat } from "./Chat";
import { SignIn } from "./SignIn";
import { type Lang, readLang, translator } from "./strings";
import { configured, supabase } from "./supabase";
import { Alert, Button, Quiet, Wordmark } from "./ui";

export function App() {
  const [lang, setLang] = useState<Lang>(readLang);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [consent, setConsent] = useState<boolean | "error" | undefined>(undefined);
  const t = translator(lang);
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

  let page;
  if (!configured) page = <Card><Alert>{t("setup")}</Alert></Card>;
  else if (session === undefined || (session && consent === undefined)) page = <Card><p role="status" className="text-center text-muted">{t("loading")}…</p></Card>;
  else if (!session) page = <Card><SignIn t={t} /></Card>;
  else if (consent === "error") page = <Card><Alert>{t("err_load")}</Alert><Button onClick={loadConsent}>{t("retry")}</Button></Card>;
  else if (!consent) page = (
    <Card>
      <h1 className="text-2xl font-bold">{t("noticeTitle")}</h1>
      <p>{t("noticeWrong")}</p>
      <p>{t("noticeProviders")}</p>
      <Button onClick={agree}>{t("agree")}</Button>
    </Card>
  );
  else page = <Chat key={userId} t={t} />;

  return (
    <div className="mx-auto flex h-dvh max-w-3xl flex-col pt-[env(safe-area-inset-top)]">
      <header className="flex items-center justify-between gap-2 px-4 py-2">
        <Wordmark className="text-xl" />
        <div className="flex">
          <Quiet lang={lang === "ar" ? "en" : "ar"} onClick={() => setLang(lang === "ar" ? "en" : "ar")}>{lang === "ar" ? "English" : "العربية"}</Quiet>
          {session && <Quiet onClick={() => void supabase.auth.signOut({ scope: "local" })}>{t("signOut")}</Quiet>}
        </div>
      </header>
      {page}
    </div>
  );
}

const Card = ({ children }: { children: React.ReactNode }) => (
  <main className="m-auto flex w-full max-w-sm flex-col gap-5 px-5 py-8 leading-relaxed">{children}</main>
);
