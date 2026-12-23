import type { Game } from '../game/game';
import { h, setText } from './dom';

/** Anything that refreshes itself from the simulation while it is on screen. */
export type Live = () => void;
/** Builds on-screen controls from the shared control table, so panels and 3D objects always agree. */
export class Widgets {
  live: Live[] = [];
  constructor(private g: Game) {}
  text(tag: 'span' | 'b' | 'p' | 'small', get: () => string) { const e = h(tag); const u = () => setText(e, get()); u(); this.live.push(u); return e; }
  rows(get: () => [string, string][]) { const e = h('dl.rows'); const u = () => { const r = get(); while (e.children.length < r.length) e.append(h('div', null, h('dt'), h('dd'))); while (e.children.length > r.length) e.lastChild!.remove(); r.forEach(([a, b], i) => { setText(e.children[i].children[0], a); setText(e.children[i].children[1], b); }); }; u(); this.live.push(u); return e; }
  meter(label: string, get: () => { v: number; text: string; warn?: boolean; bad?: boolean }) { const fill = h('i'), val = h('b'), e = h('div.meter', null, h('span', null, label), val, h('div.bar', null, fill)); this.live.push(() => { const m = get(); fill.style.width = `${Math.max(0, Math.min(1, m.v)) * 100}%`; setText(val, m.text + (m.bad ? ' (over limit)' : '')); e.classList.toggle('bad', !!m.bad); e.classList.toggle('warn', !!m.warn); }); return e; }
  control(id: string, label?: string): HTMLElement {
    const T = this.g.controls, c = T.c(id), name = label ?? c.label;
    if (c.type === 'toggle') { const b = h('button.switch', { type: 'button', role: 'switch', title: c.hint, onclick: () => T.press(id) }, h('span', null, name), h('i')); this.live.push(() => b.setAttribute('aria-checked', String(!!c.get()))); return b; }
    if (c.type === 'button') { const b = h('button.key', { type: 'button', title: c.hint, onclick: () => T.press(id) }, name); this.live.push(() => b.classList.toggle('lit', !!c.get())); return b; }
    if (c.type === 'hold') { const off = () => { if (b.dataset.on) { delete b.dataset.on; T.release(id); } }, on = () => { if (!b.dataset.on) { b.dataset.on = '1'; T.press(id); } }; const b = h('button.key.hold', { type: 'button', title: c.hint, onpointerdown: (e: PointerEvent) => { b.setPointerCapture(e.pointerId); on(); }, onpointerup: off, onpointercancel: off, onblur: off, onkeydown: (e: KeyboardEvent) => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); on(); } }, onkeyup: off, oncontextmenu: (e: Event) => e.preventDefault() }, name); this.live.push(() => b.classList.toggle('lit', !!c.get())); return b; }
    const val = h('b'), key = id.replace('.', '-'), inp = h('input', { type: 'range', id: `ctl-${key}`, min: String(c.min), max: String(c.max), step: String(c.step), oninput: () => T.set(id, +inp.value) }); const e = h('div.slider', null, h('label', { htmlFor: `ctl-${key}`, title: c.hint }, name), val, h('div', null, h('button.step', { type: 'button', 'aria-label': `Lower ${name}`, onclick: () => T.set(id, Math.max(c.min!, (c.get() as number) - c.step!)) }, '−'), inp, h('button.step', { type: 'button', 'aria-label': `Raise ${name}`, onclick: () => T.set(id, Math.min(c.max!, (c.get() as number) + c.step!)) }, '+')));
    this.live.push(() => { const v = c.get() as number; if (document.activeElement !== inp || Math.abs(+inp.value - v) > c.step!) inp.value = String(v); setText(val, `${c.fmt ? c.fmt(v) : +v.toFixed(2)}${c.unit ? `${c.unit.startsWith(':') ? '' : ' '}${c.unit}` : ''}`); }); return e;
  }
  group(title: string, ...kids: (Node | string | null)[]) { return h('section.group', null, h('h3', null, title), ...kids); }
  keys(...kids: Node[]) { return h('div.keys', null, ...kids); }
  toggle(name: string, get: () => boolean, set: (v: boolean) => void, hint?: string) { const b = h('button.switch', { type: 'button', role: 'switch', title: hint, onclick: () => { set(!get()); this.g.audio.click(); } }, h('span', null, name), h('i')); this.live.push(() => b.setAttribute('aria-checked', String(get()))); return b; }
  slider(id: string, name: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, fmt: (v: number) => string) { const val = h('b'), inp = h('input', { type: 'range', id, min: String(min), max: String(max), step: String(step), oninput: () => set(+inp.value) }); this.live.push(() => { if (document.activeElement !== inp) inp.value = String(get()); setText(val, fmt(get())); }); return h('div.slider', null, h('label', { htmlFor: id }, name), val, h('div', null, inp)); }
  select<T extends string>(id: string, name: string, opts: [T, string][], get: () => T, set: (v: T) => void) { const e = h('select', { id, onchange: () => set(e.value as T) }, ...opts.map(([v, t]) => h('option', { value: v }, t))); this.live.push(() => { if (e.value !== get()) e.value = get(); }); return h('div.field', null, h('label', { htmlFor: id }, name), e); }
  button(name: string, fn: () => void, lit?: () => boolean, cls = '') { const b = h('button.key', { type: 'button', onclick: () => { this.g.audio.click(); fn(); } }, name); if (cls) b.classList.add(cls); if (lit) this.live.push(() => b.classList.toggle('lit', lit())); return b; }
}
