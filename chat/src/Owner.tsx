import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from "react";
import { MODEL_KEYS, type ModelKey } from "../supabase/functions/chat/models.ts";
import { Icon } from "./icons";
import { pageHref } from "./Legal";
import { NAMES, TINT } from "./ModelSheet";
import type { T } from "./strings";
import { supabase } from "./supabase";
import { Alert, Button } from "./ui";

interface Model { enabled: boolean; engine: string; daily_messages: number; max_input_usd_per_m: number; max_output_usd_per_m: number }
interface Settings { ai_enabled: boolean; daily_cap_usd: number; company_facts: string; used_today_usd: number; models: Record<ModelKey, Model> }
type Prices = Map<string, { input: number; output: number }>;

const field = "min-h-12 w-full min-w-0 rounded-2xl border border-field bg-ink px-4 text-base";
const card = "flex flex-col gap-4 rounded-3xl bg-panel p-5";

/** OpenRouter's public list, per million tokens. The page works without it. */
async function loadPrices(): Promise<Prices> {
  const res = await fetch("https://openrouter.ai/api/v1/models");
  const { data } = (await res.json()) as { data: { id: string; pricing: { prompt: string; completion: string } }[] };
  return new Map(data.map((m) => [m.id, { input: Number(m.pricing.prompt) * 1e6, output: Number(m.pricing.completion) * 1e6 }]));
}
const usd = (n: number) => `$${Number(n.toFixed(3))}`;

export function Owner({ t }: { t: T }) {
  const [s, setS] = useState<Settings | "error" | null>(null);
  const [prices, setPrices] = useState<Prices | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "saved" | "error">("idle");

  const load = useCallback(async () => {
    setS(null);
    const { data, error } = await supabase.rpc("get_owner_settings");
    setS(error || !data ? "error" : (data as Settings));
  }, []);
  useEffect(() => { void load(); loadPrices().then(setPrices, () => {}); }, [load]);

  const back = <a href={pageHref("")} className="inline-flex min-h-11 items-center text-muted underline underline-offset-4">{t("back")}</a>;
  if (s === null) return <main className="flex-1 px-5">{back}<p role="status" className="text-muted">{t("loading")}…</p></main>;
  if (s === "error") return <main className="flex flex-1 flex-col items-start gap-4 px-5">{back}<Alert>{t("err_owner")}</Alert><Button onClick={load}>{t("retry")}</Button></main>;

  const change = (x: Partial<Settings>) => { setS({ ...s, ...x }); setState("idle"); };
  const model = (k: ModelKey, x: Partial<Model>) => change({ models: { ...s.models, [k]: { ...s.models[k], ...x } } });
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setState("busy");
    const { error } = await supabase.rpc("save_owner_settings", { p: s });
    setState(error ? "error" : "saved");
  };

  return (
    <main className="flex-1 overflow-y-auto px-5" tabIndex={0}>
      {back}
      <h1 className="text-3xl font-bold">{t("owner")}</h1>
      <p className="mt-1 mb-5 text-muted">{t("ownerIntro")}</p>
      <datalist id="engines">{prices && [...prices.keys()].map((id) => <option key={id} value={id} />)}</datalist>
      <form onSubmit={save} className="flex flex-col gap-4">
        <section className={card}>
          <Toggle label={t("aiOn")} on={s.ai_enabled} onChange={(ai_enabled) => change({ ai_enabled })} />
          <NumberField label={t("cap")} value={s.daily_cap_usd} step="0.01" onChange={(daily_cap_usd) => change({ daily_cap_usd })} />
          <p className="text-sm text-muted">{t("usedToday")} <bdi>{usd(s.used_today_usd)}</bdi></p>
        </section>

        {MODEL_KEYS.map((k) => {
          const m = s.models[k], id = m.engine.trim(), price = prices?.get(id);
          const dear = price && (price.input > m.max_input_usd_per_m || price.output > m.max_output_usd_per_m);
          return (
            <section key={k} className={card} aria-label={NAMES[k]}>
              <h2 className={`flex items-center gap-2 text-lg font-semibold ${TINT[k]}`}><Icon name={k} />{NAMES[k]}</h2>
              <Toggle label={t("modelOn")} on={m.enabled} onChange={(enabled) => model(k, { enabled })} />
              <Field label={t("engine")}>
                <input dir="ltr" list="engines" className={field} value={m.engine} autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={200}
                  pattern="\s*[A-Za-z0-9~][A-Za-z0-9._~\-]*/[A-Za-z0-9][A-Za-z0-9._:~\-]*\s*" placeholder="maker/model-name"
                  onChange={(e) => model(k, { engine: e.target.value })} />
              </Field>
              {!id && <p className="text-sm text-muted">{t("engineEmpty")}</p>}
              {price && <p className="text-sm text-muted">{t("price")} <bdi>{usd(price.input)} / {usd(price.output)}</bdi></p>}
              {id && prices && !price && <p role="alert" className="text-sm text-danger">{t("engineUnknown")}</p>}
              {dear && (
                <div role="alert" className="flex flex-col items-start gap-2 text-sm text-danger">{t("engineDear")}
                  <Button className="bg-raised" onClick={() => model(k, { max_input_usd_per_m: Math.max(m.max_input_usd_per_m, Number(price.input.toFixed(4))), max_output_usd_per_m: Math.max(m.max_output_usd_per_m, Number(price.output.toFixed(4))) })}>{t("raiseLimit")}</Button>
                </div>
              )}
              <NumberField label={t("perDay")} value={m.daily_messages} step="1" onChange={(daily_messages) => model(k, { daily_messages })} />
              <div className="grid grid-cols-2 gap-3">
                <NumberField label={t("maxIn")} value={m.max_input_usd_per_m} step="0.0001" onChange={(max_input_usd_per_m) => model(k, { max_input_usd_per_m })} />
                <NumberField label={t("maxOut")} value={m.max_output_usd_per_m} step="0.0001" onChange={(max_output_usd_per_m) => model(k, { max_output_usd_per_m })} />
              </div>
            </section>
          );
        })}

        <section className={card}>
          <Field label={t("facts")}>
            <textarea dir="auto" rows={12} maxLength={12000} value={s.company_facts} onChange={(e) => change({ company_facts: e.target.value })} className={`${field} py-3 leading-relaxed`} />
          </Field>
          <p className="text-sm text-muted">{t("factsHint")}</p>
        </section>

        <div className="sticky bottom-0 flex flex-col gap-2 bg-ink py-3">
          {state === "error" && <Alert>{t("err_save")}</Alert>}
          <Button type="submit" disabled={state === "busy"}>{state === "saved" ? t("saved") : t("save")}</Button>
          <p role="status" className="sr-only">{state === "saved" ? t("saved") : ""}</p>
        </div>
      </form>
    </main>
  );
}

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="flex min-w-0 flex-col justify-end gap-1.5"><span className="text-sm text-muted">{label}</span>{children}</label>
);
const Toggle = ({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) => (
  <label className="flex min-h-11 items-center justify-between gap-3">{label}
    <input type="checkbox" className="size-6 shrink-0 accent-accent-strong" checked={on} onChange={(e) => onChange(e.target.checked)} />
  </label>
);

/** Keeps the raw text while typing, so clearing the box does not snap to 0. */
function NumberField({ label, value, step, onChange }: { label: string; value: number; step: string; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText((x) => (x !== "" && Number(x) === value ? x : String(value))); }, [value]);
  return (
    <Field label={label}>
      <input dir="ltr" type="number" inputMode="decimal" required min="0" max="100000" step={step} className={field} value={text}
        onChange={(e) => { setText(e.target.value); if (e.target.value !== "") onChange(Number(e.target.value)); }} />
    </Field>
  );
}
