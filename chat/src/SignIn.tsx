import { type FormEvent, useState } from "react";
import { LegalLinks } from "./Legal";
import type { Key, Lang, T } from "./strings";
import { supabase } from "./supabase";
import { Alert, Button, Quiet, Wordmark } from "./ui";

const field = "min-h-12 w-full rounded-2xl border border-field bg-panel px-4 text-start text-lg";

export function SignIn({ t, lang }: { t: T; lang: Lang }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Key | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    if (!sent) {
      const { error } = await supabase.auth.signInWithOtp({ email: email.trim() });
      if (error) setError(!navigator.onLine ? "err_offline" : error.status === 429 ? "err_email_wait" : "err_email");
      else setSent(true);
    } else {
      const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code, type: "email" });
      if (error) setError(navigator.onLine ? "err_code" : "err_offline");
    }
    setBusy(false);
  };
  // Phones set to Arabic can type Arabic-Indic digits; the server expects 0-9.
  const digits = (s: string) => s.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15)).replace(/\D/g, "").slice(0, 6);

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <h1 className="text-center text-4xl"><Wordmark /></h1>
      <p className="text-center text-muted">{t("tagline")}</p>
      {!sent ? (
        <label className="flex flex-col gap-2">{t("email")}
          <input key="email" className={field} dir="ltr" type="email" name="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
      ) : (
        <>
          <p>{t("codeSent")} <bdi dir="ltr" className="break-all">{email}</bdi></p>
          <label className="flex flex-col gap-2">{t("code")}
            <input key="code" className={`${field} text-center tracking-[0.4em]`} dir="ltr" inputMode="numeric" autoComplete="one-time-code" name="code" required autoFocus value={code} onChange={(e) => setCode(digits(e.target.value))} />
          </label>
        </>
      )}
      {error && <Alert>{t(error)}</Alert>}
      <Button type="submit" disabled={busy || (sent && code.length < 6)}>{t(sent ? "signIn" : "sendCode")}</Button>
      {!sent && <div className="text-center text-sm text-muted"><p>{t("signInTerms")}</p><LegalLinks lang={lang} /></div>}
      {sent && <Quiet onClick={() => { setSent(false); setCode(""); setError(null); }}>{t("otherEmail")}</Quiet>}
    </form>
  );
}
