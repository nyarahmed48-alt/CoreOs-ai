import type { ModelKey } from "../supabase/functions/chat/models.ts";

const PATHS = {
  menu: "M4 9h16M4 15h10",
  close: "M6 6l12 12M18 6L6 18",
  compose: "M12 5v14M5 12h14",
  chevron: "M9 6l6 6-6 6",
  back: "M15 6l-6 6 6 6",
  check: "M5 13l4 4L19 7",
  send: "M12 19V6M6 11.5L12 5.5l6 6",
  stop: "M8 8h8v8H8z",
  owner: "M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4",
  verano: "M13 3L5 14h6l-1 7 8-11h-6z",
  aurelis: "M12 3l9 5-9 5-9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5",
  calyx: "M4 20l4.5-1L20 7.5 16.5 4 5 15.5zM14 6.5l3.5 3.5",
} satisfies Record<string, string> & Record<ModelKey, string>;

export const Icon = ({ name, className = "size-6" }: { name: keyof typeof PATHS; className?: string }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill={name === "stop" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}><path d={PATHS[name]} /></svg>
);

/** The CoreOs mark, same shape as public/icon.svg. */
export const Mark = ({ className = "" }: { className?: string }) => (
  <svg aria-hidden="true" viewBox="16 16 68 68" className={className}>
    <defs><linearGradient id="mark" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#5aa2ff" /><stop offset="1" stopColor="#9a7bff" /></linearGradient></defs>
    <circle cx="50" cy="50" r="34" fill="url(#mark)" />
    <path d="M84 50C60 40 48 35 37 24 47 40 47 60 37 76 48 65 60 60 84 50Z" fill="var(--color-ink)" />
  </svg>
);
