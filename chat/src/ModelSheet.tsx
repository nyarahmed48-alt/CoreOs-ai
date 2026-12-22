import { useEffect, useState } from "react";
import { EFFORTS, type Effort, MODEL_KEYS, type ModelKey } from "../supabase/functions/chat/models.ts";
import { Icon } from "./icons";
import { Panel } from "./Panel";
import type { T } from "./strings";
import { Round } from "./ui";

export const NAMES: Record<ModelKey, string> = { verano: "Verano", aurelis: "Aurelis", calyx: "Calyx" };
export const TINT: Record<ModelKey, string> = { verano: "text-verano", aurelis: "text-aurelis", calyx: "text-calyx" };

interface Props {
  open: boolean; onClose: () => void; t: T;
  model: ModelKey; onModel: (m: ModelKey) => void;
  effort: Effort; onEffort: (e: Effort) => void;
}

// New models added to MODEL_KEYS show up in this list by themselves.
export function ModelSheet({ open, onClose, t, model, onModel, effort, onEffort }: Props) {
  const [view, setView] = useState<"model" | "effort">("model");
  useEffect(() => { if (open) setView("model"); }, [open]);
  const title = t(view);

  return (
    <Panel open={open} onClose={onClose} label={title} side="bottom">
      <div className="px-5 pt-1 pb-[max(2rem,env(safe-area-inset-bottom))] sm:pt-5">
        <div className="mb-6 grid grid-cols-[3rem_1fr_3rem] items-center">
          {view === "model"
            ? <Round label={t("close")} onClick={onClose}><Icon name="close" /></Round>
            : <Round label={t("model")} onClick={() => setView("model")}><Icon name="back" className="size-6 rtl:rotate-180" /></Round>}
          <h2 className="text-center text-lg font-semibold">{title}</h2>
        </div>
        {view === "model" ? (
          <>
            <ul className="divide-y divide-line rounded-3xl bg-raised px-5">
              {MODEL_KEYS.map((k) => (
                <Option key={k} name={NAMES[k]} about={t(k)} on={k === model} icon={<Icon name={k} className={`size-6 ${TINT[k]}`} />} onClick={() => { onModel(k); onClose(); }} />
              ))}
            </ul>
            <button type="button" onClick={() => setView("effort")} className="mt-4 flex min-h-14 w-full items-center gap-2 rounded-full bg-raised px-5 text-start">
              <span className="flex-1">{t("effort")}</span>
              <span className="text-muted">{t(effort)}</span>
              <Icon name="chevron" className="size-5 text-muted rtl:rotate-180" />
            </button>
          </>
        ) : (
          <ul className="divide-y divide-line rounded-3xl bg-raised px-5">
            {EFFORTS.map((e) => <Option key={e} name={t(e)} about={t(`${e}About`)} on={e === effort} onClick={() => { onEffort(e); onClose(); }} />)}
          </ul>
        )}
      </div>
    </Panel>
  );
}

const Option = ({ name, about, on, icon, onClick }: { name: string; about: string; on: boolean; icon?: React.ReactNode; onClick: () => void }) => (
  <li>
    <button type="button" aria-pressed={on} onClick={onClick} className="flex min-h-18 w-full items-center gap-4 py-3 text-start">
      {icon}
      <span className="min-w-0 flex-1"><span className="block text-lg leading-snug"><bdi>{name}</bdi></span><span className="block text-sm text-muted">{about}</span></span>
      {on && <Icon name="check" className="size-6 text-accent" />}
    </button>
  </li>
);
