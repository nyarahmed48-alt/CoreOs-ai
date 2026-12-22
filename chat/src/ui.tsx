import type { ButtonHTMLAttributes, ReactNode } from "react";

export const Wordmark = ({ className = "" }: { className?: string }) => (
  <span dir="ltr" className={`font-extrabold tracking-tight ${className}`}>core<span className="wordmark">Os</span>.ai</span>
);

export const Button = ({ className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" {...p} className={`min-h-12 rounded-2xl bg-accent-strong px-5 font-semibold text-white ${className}`} />
);

export const Round = ({ label, className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) => (
  <button type="button" aria-label={label} {...p} className={`round ${className}`} />
);

export const Quiet = ({ className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" {...p} className={`min-h-11 min-w-11 rounded-xl px-3 text-sm text-muted hover:text-text ${className}`} />
);

export const Alert = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="rounded-2xl border border-danger/40 px-4 py-3 text-danger">{children}</p>
);
