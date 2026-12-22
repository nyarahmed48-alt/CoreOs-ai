import { useEffect, useState } from "react";
import { CONTACT_URL, LEGAL_PAGES, legal, type LegalPage } from "./legal";
import type { Lang, T } from "./strings";
import { isDemo, supabase } from "./supabase";
import { Alert, Button, Quiet } from "./ui";

const link = "inline-flex min-h-11 items-center underline underline-offset-4 hover:text-text";

// The demo is one file, so its pages sit behind "#" instead of real addresses.
export const pageHref = (page: string) => (isDemo ? `#${page || "home"}` : `/${page}`);

export const LegalLinks = ({ lang }: { lang: Lang }) => (
  <nav className="flex flex-wrap justify-center gap-x-4 text-sm text-muted">
    {LEGAL_PAGES.map((p) => <a key={p} href={pageHref(p)} className={link}>{legal[lang][p].title}</a>)}
  </nav>
);

export function LegalView({ page, lang, t, signedIn }: { page: LegalPage; lang: Lang; t: T; signedIn: boolean }) {
  const doc = legal[lang][page];
  useEffect(() => { document.title = `${doc.title} | coreOs.ai`; }, [doc]);
  return (
    <main className="flex-1 overflow-y-auto px-5 pb-10 leading-relaxed" tabIndex={0}>
      <a href={pageHref("")} className={`${link} text-muted`}>{t("back")}</a>
      <h1 className="mb-6 text-3xl font-bold">{doc.title}</h1>
      {page === "delete-account" && <DeleteAccount t={t} signedIn={signedIn} />}
      {doc.sections.map(([heading, ...paragraphs]) => (
        <section key={heading} className="mb-6">
          <h2 className="mb-1 text-lg font-semibold">{heading}</h2>
          {paragraphs.map((p) => (
            <p key={p} className="mb-2">{p.split(/(\[[^\]]+\])/).map((x, i) => x.startsWith("[") ? <mark key={i}>{x}</mark> : x)}</p>
          ))}
        </section>
      ))}
      <p><a href={CONTACT_URL} target="_blank" rel="noopener noreferrer" className={link}>{t("contactForm")}</a></p>
      <LegalLinks lang={lang} />
    </main>
  );
}

function DeleteAccount({ t, signedIn }: { t: T; signedIn: boolean }) {
  const [step, setStep] = useState<"idle" | "confirm" | "busy" | "done" | "error">("idle");
  const remove = async () => {
    setStep("busy");
    const { error } = await supabase.rpc("delete_my_account");
    if (error) return setStep("error");
    setStep("done");
    await supabase.auth.signOut({ scope: "local" });
  };
  let body;
  if (step === "done") body = <p role="status">{t("deleted")}</p>;
  else if (!signedIn) body = <p>{t("deleteSignIn")} <a href={pageHref("")} className={link}>{t("signIn")}</a></p>;
  else if (step === "idle") body = <Button onClick={() => setStep("confirm")}>{t("deleteAccount")}</Button>;
  else body = (
    <div className="flex flex-col gap-3">
      <p>{t("deleteSure")}</p>
      {step === "error" && <Alert>{t("err_delete")}</Alert>}
      <div className="flex gap-2">
        <Button className="bg-red-700" disabled={step === "busy"} onClick={remove}>{t("deleteYes")}</Button>
        <Quiet disabled={step === "busy"} onClick={() => setStep("idle")}>{t("cancel")}</Quiet>
      </div>
    </div>
  );
  return <div className="mb-8">{body}</div>;
}
