import type { MatchResult } from '../modes/MatchMode';
import { clear, h } from './dom';

export interface SummaryOpts {
  title: string;
  result: MatchResult;
  primary: { label: string; fn: () => void };
  secondary: { label: string; fn: () => void } | null;
  autoSeconds: number;
}

let autoTimer: number | null = null;

export function statsTable(r: MatchResult): HTMLElement {
  const [a, b] = r.stats;
  const rows: [string, string, string][] = [
    [`${a.possession}%`, 'Possession', `${b.possession}%`],
    [String(a.shots), 'Shots', String(b.shots)],
    [String(a.onTarget), 'On target', String(b.onTarget)],
    [a.xG.toFixed(2), 'xG', b.xG.toFixed(2)],
    [String(a.corners), 'Corners', String(b.corners)],
    [String(a.fouls), 'Fouls', String(b.fouls)],
    [`${a.yellows} / ${a.reds}`, 'Cards (Y/R)', `${b.yellows} / ${b.reds}`],
    [String(a.saves), 'Saves', String(b.saves)],
  ];
  return h('div', { class: 'stats-cmp' }, rows.flatMap(([x, l, y]) => [h('div', {}, x), h('div', {}, l), h('div', {}, y)]));
}

/** Half-time / full-time summary overlay. */
export function showMatchSummary(overlay: HTMLElement, o: SummaryOpts): void {
  if (autoTimer !== null) window.clearTimeout(autoTimer);
  clear(overlay);
  overlay.classList.remove('hidden');
  const r = o.result;
  const pens = r.pens ? h('div', { style: 'text-align:center;color:var(--muted);font-weight:800' }, `Penalties ${r.pens[0]} - ${r.pens[1]}`) : null;
  const scorers = h('div', { class: 'row', style: 'justify-content:space-between;font-size:13px;color:var(--muted)' },
    h('div', {}, r.scorers.filter((s) => s.side === 0).map((s) => h('div', {}, `⚽ ${s.name} ${s.minute}'`))),
    h('div', { style: 'text-align:right' }, r.scorers.filter((s) => s.side === 1).map((s) => h('div', {}, `${s.name} ${s.minute}' ⚽`))),
  );
  const btns = h('div', { class: 'row', style: 'margin-top:16px' },
    h('button', { class: 'btn', onclick: () => { if (autoTimer !== null) window.clearTimeout(autoTimer); o.primary.fn(); } }, o.primary.label),
    o.secondary ? h('button', { class: 'btn ghost', onclick: () => { if (autoTimer !== null) window.clearTimeout(autoTimer); o.secondary!.fn(); } }, o.secondary.label) : null,
  );
  overlay.appendChild(h('div', { class: 'box panel' },
    h('h2', { style: 'text-align:center' }, o.title),
    h('div', { class: 'row', style: 'justify-content:space-between;font-weight:900;font-size:22px' }, h('div', {}, r.home.name), h('div', {}, r.away.name)),
    h('div', { class: 'result-score' }, `${r.goals[0]} - ${r.goals[1]}`),
    pens, scorers, statsTable(r), btns,
    o.autoSeconds > 0 ? h('div', { class: 'footer-note' }, `Continuing automatically in ${o.autoSeconds}s…`) : null,
  ));
  if (o.autoSeconds > 0) autoTimer = window.setTimeout(() => o.primary.fn(), o.autoSeconds * 1000);
}

export function showMessage(overlay: HTMLElement, title: string, body: string, buttons: { label: string; fn: () => void; ghost?: boolean }[]): void {
  clear(overlay);
  overlay.classList.remove('hidden');
  overlay.appendChild(h('div', { class: 'box panel', style: 'max-width:620px;text-align:center' },
    h('h2', {}, title), h('p', { style: 'color:var(--muted);line-height:1.5' }, body),
    h('div', { class: 'row' }, buttons.map((b) => h('button', { class: `btn${b.ghost ? ' ghost' : ''}`, onclick: b.fn }, b.label)))));
}
