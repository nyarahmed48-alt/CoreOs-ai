import { ARCADE } from '../game/arcade';
import type { Game } from '../game/game';
import { BUILDING } from '../config';
import { h, icon, setText } from './dom';

/** Score board, countdown and the big controls of the sandbox games. */
export class ArcadeView {
  private top = h('div.score', { hidden: true }); private big = h('div.big', { hidden: true, 'aria-live': 'assertive' }); private ctl = h('div.ctl', { hidden: true }); private live: (() => void)[] = [];
  constructor(private g: Game, root: HTMLElement) { root.append(this.top, this.big, this.ctl); }
  /** Part of the screen under the dispatcher board. */
  inset(portrait: boolean): [number, number] | null { return this.g.arcade.id === 'rush' ? (portrait ? [0, this.ctl.offsetHeight - 110] : [this.ctl.offsetWidth + 10, 0]) : null; }

  build() {
    const A = this.g.arcade, d = A.def; document.body.classList.toggle('arc', !!d); document.body.dataset.arc = d?.id ?? ''; this.top.hidden = this.ctl.hidden = !d; this.big.hidden = true; this.live = []; if (!d) { this.top.replaceChildren(); this.ctl.replaceChildren(); return; }
    const cell = (label: string, get: () => string, warn: () => boolean = () => false) => { const b = h('b'); this.live.push(() => { setText(b, get()); b.classList.toggle('warn', warn()); }); return h('div', null, h('span', null, label), b); };
    const cells = [cell(d.unit[0].toUpperCase() + d.unit.slice(1), () => String(A.score))]; if (d.id === 'drop') cells.push(cell('Drop', () => `${Math.min(3, A.round + 1)} of 3`)); if (d.id === 'load') cells.push(cell('Car', () => `${Math.min(5, A.round + 1)} of 5`)); if (d.id === 'race') cells.push(cell('Round', () => String(A.round + 1)));
    if (['target', 'parcel', 'fix', 'spill', 'seek'].includes(d.id)) cells.push(cell('Time', () => `${Math.max(0, A.clock).toFixed(d.id === 'fix' ? 1 : 0)} s`, () => A.clock < (d.id === 'fix' ? 3 : 15))); if (['fix', 'rush', 'coins'].includes(d.id)) cells.push(cell(d.id !== 'rush' ? 'Lives' : 'Can still lose', () => String(A.lives), () => A.lives < 2)); cells.push(cell('Best', () => String(Math.max(A.best[d.id] ?? 0, A.score))));
    const line = h('p'); if (d.id !== 'fix') this.live.push(() => { const how = (this.g.input.touch && d.touch) || d.how; setText(line, A.phase === 'count' && A.round === 0 ? (A.line ? `${A.line}. ${how}` : how) : A.line || how); }); this.top.replaceChildren(h('div.cells', null, ...cells), ...(d.id === 'fix' ? [] : [line]));
    this.ctl.className = 'ctl c-' + d.id; this.ctl.replaceChildren(...(d.id === 'spill' ? [this.cup(), ...this.lever()] : d.lever ? this.lever() : d.id === 'drop' ? this.brake() : d.id === 'rush' ? this.board() : d.id === 'fix' ? this.card() : d.id === 'float' ? this.pads('+50 kg', '−50 kg') : d.id === 'load' ? this.pads('Let one in', 'Send the car') : d.id === 'memory' ? this.memory() : [])); if (d.walk) this.ctl.hidden = true;
  }
  /** A sprung lever: drag for speed, let go to stop. Small movements give fine control. */
  private lever() {
    const A = this.g.arcade, knob = h('i'), e = h('div.biglever', { role: 'slider', 'aria-label': 'Drive lever', 'aria-orientation': 'vertical', 'aria-valuemin': '-100', 'aria-valuemax': '100', 'aria-valuenow': '0' }, h('span', null, icon('up')), knob, h('span', null, icon('down'))); let id = -1;
    const mv = (ev: PointerEvent) => { const r = e.getBoundingClientRect(), k = Math.max(-1, Math.min(1, (r.top + r.height / 2 - ev.clientY) / (r.height * 0.38))); A.lever = Math.abs(k) < 0.08 ? 0 : Math.sign(k) * Math.abs(k) ** 1.7; }; const end = (ev: PointerEvent) => { if (ev.pointerId === id) { id = -1; A.lever = 0; } };
    e.addEventListener('pointerdown', (ev) => { id = ev.pointerId; e.setPointerCapture(id); this.g.input.touch = ev.pointerType !== 'mouse'; mv(ev); }); e.addEventListener('pointermove', (ev) => { if (ev.pointerId === id) mv(ev); }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) e.addEventListener(n, end);
    this.live.push(() => { const v = A.phase === 'play' ? this.g.sim.cars[0].lever : 0; knob.style.top = `${50 - Math.sign(v) * Math.abs(v) ** (1 / 1.7) * 34}%`; e.setAttribute('aria-valuenow', String(Math.round(v * 100))); }); return [e];
  }
  private cup() { const A = this.g.arcade, fill = h('i'), t = h('b'), e = h('div.cup', { 'aria-label': 'Coffee left' }, h('div', null, fill), t); this.live.push(() => { fill.style.height = `calc(${A.coffee}% + 16px)`; fill.style.transform = `skewY(${Math.max(-16, Math.min(16, A.slosh * 9)).toFixed(1)}deg)`; setText(t, `${A.coffee.toFixed(0)} %`); e.classList.toggle('over', Math.abs(A.slosh) > 1); }); return e; }
  private pads(a: string, b: string) { const A = this.g.arcade, mk = (t: string, i: 0 | 1) => { const k = h('button.key', { onclick: () => A.pad(i) }, t); if (!i) k.classList.add('main'); this.live.push(() => { k.disabled = A.phase !== 'play'; }); return k; }; return [mk(a, 0), mk(b, 1)]; }
  private memory() { const A = this.g.arcade; return [h('div.floors', null, ...Array.from({ length: BUILDING.floors }, (_, i) => BUILDING.floors - 1 - i).map((f) => { const b = h('button', { 'aria-label': `Floor ${f + 1}`, onpointerdown: () => A.press(f), onclick: (e: Event) => { if (!(e as MouseEvent).detail) A.press(f); } }, String(f + 1)); this.live.push(() => b.classList.toggle('on', A.lit === f)); return b; }))]; }
  private brake() { const A = this.g.arcade, b = h('button.brake', { 'aria-label': 'Brake', onpointerdown: (e: Event) => { e.preventDefault(); A.brake(); }, onclick: () => A.brake() }, 'Brake'); this.live.push(() => { b.disabled = A.phase !== 'play' || A.braked; }); return [b]; }
  private board() {
    const g = this.g, A = g.arcade, S = g.sim, rows = Array.from({ length: BUILDING.floors }, (_, i) => BUILDING.floors - 1 - i).map((f) => {
      const btn = (c: number) => { const b = h('button', { 'aria-label': `Send car ${c + 1} to floor ${f + 1}`, onclick: () => A.send(c, f) }, String(c + 1)); this.live.push(() => { const e = S.cars[c]; b.classList.toggle('lit', e.carCalls[f]); b.classList.toggle('here', e.floor === f); }); return b; };
      const crowd = h('span.crowd'), a = btn(0), z = btn(1); let key = ''; this.live.push(() => { const w = S.people.list.filter((p) => p.state === 'waiting' && p.floor === f).sort((p, q) => q.waited - p.waited).slice(0, 7), k = w.map((p) => `${p.to > f ? 'u' : 'd'}${p.waited > 52 ? 'r' : p.waited > 28 ? 'y' : 'n'}`).join(); if (k === key) return; key = k; crowd.replaceChildren(...w.map((p) => { const i = icon(p.to > f ? 'up' : 'down'); i.classList.add(p.waited > 52 ? 'r' : p.waited > 28 ? 'y' : 'n'); return i; })); crowd.setAttribute('aria-label', `${w.length} waiting`); });
      return h('div', null, a, h('b', null, String(f + 1)), crowd, z);
    }); const aboard = [0, 1].map((c) => { const e = h('span'); this.live.push(() => { const n = S.people.aboard(c).length; setText(e, `Car ${c + 1}: ${n} aboard`); }); return e; }); return [h('header', null, ...aboard), h('div.brows', null, ...rows)];
  }
  private card() {
    const g = this.g, A = g.arcade, text = h('p'), bar = h('i'), opts = h('div.opts'), src: { k: unknown } = { k: null }; this.live.push(() => {
      setText(text, A.phase === 'count' ? 'Get ready' : A.line); const c = A.card; bar.style.width = `${c && A.phase === 'play' ? Math.max(0, (A.clock / c.limit) * 100) : 0}%`; if (!c) return; if (src.k !== c) { src.k = c; opts.replaceChildren(...c.options.map((o, i) => h('button.key', { onclick: () => A.answer(i) }, o.name))); }
      if (A.phase !== 'play') [...opts.children].forEach((b, i) => { b.classList.toggle('good', c.options[i].id === c.fault.part); b.classList.toggle('wrong', i === c.chosen && c.options[i].id !== c.fault.part); });
    }); return [text, h('div.bar', null, bar), opts];
  }
  update() { const A = this.g.arcade; if (!A.id) return; for (const f of this.live) f(); setText(this.big, A.big); this.big.hidden = !A.big || A.phase === 'over'; }
  list(play: (id: (typeof ARCADE)[number]['id']) => void) { const A = this.g.arcade; return h('div.missions.games', null, ...ARCADE.map((d) => h('button', { onclick: () => play(d.id) }, h('b', null, d.name), h('span', null, d.text), h('small', null, A.best[d.id] ? `Best: ${A.best[d.id]} ${d.unit}` : 'Not played yet')))); }
}
