import { PRESETS, type Game, type Quality } from '../Game';
import type { TimeOfDay } from '../world/World';

const h = (tag: string, props: Record<string, any> = {}, ...kids: (Node | string)[]) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : v === true ? e.setAttribute(k, '') : v !== false && e.setAttribute(k, v); e.append(...kids); return e; };
const SIZES = ['A few sticks', 'Small campfire', 'Campfire', 'Big campfire', 'Bonfire'];
const TIMES: [TimeOfDay, string][] = [['night', 'Night'], ['golden', 'Golden hour'], ['overcast', 'Overcast']];

export class UI {
  private title!: HTMLElement; private hud?: HTMLElement; private status!: HTMLElement; private bar!: HTMLElement; private choices!: HTMLElement; private lightBtn?: HTMLElement; private hint?: HTMLElement; private muted = false; private lit = false; private relaxed = false; private menu?: HTMLElement; private throwBtn?: HTMLElement; private matchBtn?: HTMLElement; private wasLit = false;

  constructor(private root: HTMLElement, private g: Game) {
    this.bar = h('i'); this.status = h('p', { class: 'status', role: 'status' }); const pick = (m: 'camp' | 'yard') => () => { g.audio.start(); this.enter(m); };
    this.choices = h('div', { class: 'choices', hidden: true }, h('button', { class: 'choice', onclick: pick('camp') }, h('b', {}, 'Campfire'), h('span', {}, 'Pick a size, light it and sit by the lake.')), h('button', { class: 'choice', onclick: pick('yard') }, h('b', {}, 'Test yard'), h('span', {}, 'Walk up to a log, an oil drum and a bush, and burn them.')));
    this.title = h('div', { class: 'title' }, h('h1', {}, 'BURN'), h('div', { class: 'loadwrap' }, h('div', { class: 'load' }, this.bar), this.status), this.choices); root.append(this.title);
    g.input.onStick = (s) => { let e = root.querySelector('.stick') as HTMLElement | null; if (!s) { e?.remove(); return; } if (!e) { e = h('div', { class: 'stick' }, h('i')); root.append(e); } e.style.left = s.x + 'px'; e.style.top = s.y + 'px'; (e.firstChild as HTMLElement).style.transform = `translate(${s.dx}px,${s.dy}px)`; };
    g.input.onTouchMode = () => { if (g.mode === 'yard') { this.hud?.remove(); this.yard(); } };
    g.input.onKey = (k) => { if (this.relaxed) { this.relax(false); return; } if (k === 'KeyR' && g.mode === 'yard') g.reset(); if (k === 'KeyG' && g.mode === 'yard') g.throwMatch(); if (k === 'KeyM' && g.mode === 'yard') this.toggleMenu(); if (k === 'KeyH' && g.mode !== 'title') this.relax(true); };
    addEventListener('resize', () => this.frame());
    addEventListener('pointerdown', () => { if (this.relaxed) this.relax(false); });
  }
  loading(p: number, s: string) { this.bar.style.width = p * 100 + '%'; this.status.textContent = s; }
  ready() { this.title.querySelector('.loadwrap')!.remove(); this.choices.hidden = false; }
  failed(e: unknown) { this.status.textContent = 'BURN could not start on this device. It needs WebGPU or WebGL 2. Try the latest Chrome, Edge or Safari. ' + (e instanceof Error ? `(${e.message})` : ''); this.bar.style.width = '0'; }

  private enter(m: 'camp' | 'yard' | 'title') { this.g.setMode(m); this.hud?.remove(); this.hud = undefined; this.menu = undefined; this.lightBtn = undefined; this.title.hidden = m !== 'title'; this.root.className = m; if (m === 'camp') this.camp(); if (m === 'yard') this.yard(); }
  private frame() { const p = this.root.querySelector('.camp .panel, .panel'); this.g.covered = this.g.mode === 'camp' && !this.relaxed && p ? p.getBoundingClientRect().height / innerHeight : 0; }
  private relax(v: boolean) { this.relaxed = v; this.frame(); setTimeout(() => this.root.classList.toggle('relax', v), 0); }
  private top(extra: HTMLElement[]) { const mute = h('button', { class: 'chip', 'aria-pressed': String(this.muted), onclick: () => { this.muted = !this.muted; this.g.audio.setMuted(this.muted); mute.textContent = this.muted ? 'Sound off' : 'Sound on'; mute.setAttribute('aria-pressed', String(this.muted)); } }, this.muted ? 'Sound off' : 'Sound on'); return h('div', { class: 'top' }, h('button', { class: 'chip', onclick: () => this.enter('title') }, 'Back'), h("span", { style: "margin-left:auto" }), ...extra, mute); }
  private times() { const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Time of day' }); for (const [k, l] of TIMES) seg.append(h('button', { 'aria-pressed': String(this.g.time === k), onclick: (e: Event) => { this.g.setTime(k); seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } }, l)); return seg; }
  private slider(label: string, v: number, show: (v: number) => string, on: (v: number) => void, lazy = false) { const id = 'r' + label.replace(/\W/g, ''), out = h('output', { for: id }, show(v)), i = h('input', { type: 'range', id, min: '0', max: '1', step: '0.01', value: String(v) }) as HTMLInputElement; i.style.setProperty('--v', v * 100 + '%'); let t = 0; i.addEventListener('input', () => { const n = +i.value; out.textContent = show(n); i.style.setProperty('--v', n * 100 + '%'); if (!lazy) on(n); else { clearTimeout(t); t = window.setTimeout(() => on(n), 220); } }); return h('div', { class: 'field' }, h('div', { class: 'head' }, h('label', { for: id }, label), out), i); }
  private wind() { return this.slider('Wind', this.g.fire.windStrength / 3, (v) => (v < 0.05 ? 'Still' : v < 0.35 ? 'Light breeze' : v < 0.7 ? 'Breezy' : 'Strong'), (v) => { this.g.fire.windStrength = v * 3; }); }

  private camp() {
    const g = this.g; this.lit = g.campLit; this.lightBtn = h('button', { class: 'act', onclick: () => { g.campLit ? g.douse() : g.lightCampfire(); } }, this.lit ? 'Put it out' : 'Light the fire'); const logs = h('button', { class: 'act quiet', onclick: () => g.addLogs() }, 'Add wood');
    const chk = h('input', { type: 'checkbox', checked: g.endless }) as HTMLInputElement; chk.addEventListener('change', () => { g.setEndless(chk.checked); logs.hidden = chk.checked; }); logs.hidden = g.endless;
    const panel = h('div', { class: 'panel' }, this.slider('Fire size', g.size, (v) => SIZES[Math.min(4, Math.round(v * 4))], (v) => g.setSize(v), true), h('div', { class: 'row' }, this.times(), h('label', { class: 'check' }, chk, 'Never burns out')), h('div', { class: 'acts' }, this.lightBtn, logs, h('button', { class: 'act quiet', onclick: () => this.relax(true) }, 'Hide controls')));
    const hint = this.hint = h('div', { class: 'hint' }, `${g.input.touch ? 'Tap' : 'Click'} anywhere to strike a match, then ${g.input.touch ? 'tap' : 'click'} where you want to throw it.`); setTimeout(() => hint.classList.add('off'), 8000);
    this.hud = h('div', {}, this.top([]), hint, panel); this.root.append(this.hud); this.frame();
  }
  private yard() {
    this.throwBtn = this.matchBtn = undefined; this.wasLit = false;
    const g = this.g, touch = g.input.touch, q = h('div', { class: 'seg', role: 'group', 'aria-label': 'Graphics quality' }); for (const k of Object.keys(PRESETS) as Quality[]) q.append(h('button', { 'aria-pressed': String(g.quality === k), onclick: () => { try { localStorage.setItem('burn-quality', k); } catch { /* private mode */ } if (new URLSearchParams(location.search).has('q')) { const u = new URL(location.href); u.searchParams.set('q', k); location.replace(u.href); } else location.reload(); } }, k[0].toUpperCase() + k.slice(1)));
    this.menu = h('div', { class: 'panel', hidden: true }, this.times(), this.wind(), this.slider('Burn speed', 0.2, (v) => `${(0.5 + v * 2.5).toFixed(1)}×`, (v) => { g.fire.spreadSpeed = 0.5 + v * 2.5; }), h('div', { class: 'field' }, h('label', {}, 'Graphics (reloads)'), q), h('button', { class: 'act quiet', onclick: () => g.reset() }, 'Reset everything'));
    this.hint = h('div', { class: 'hint' }, touch ? 'Left side to move, right side to look. Tap Match to strike one, then hold it to something or tap a spot to throw it.' : 'Click to look, WASD to move. Click to strike a match, click again to throw it, hold to light something. Right mouse is water, R resets, M is the menu.'); const hint = this.hint; setTimeout(() => hint.classList.add('off'), 11000);
    this.hud = h('div', {}, h('div', { class: 'dot' }), this.top([h('button', { class: 'chip', onclick: () => this.toggleMenu() }, 'Menu')]), this.menu); if (!touch) this.hud.append(this.hint); else {
      const pad = (l: string, c: string, set: (v: boolean) => void) => { const b = h('button', { class: 'pad ' + c }, l); const f = (v: boolean) => (e: Event) => { e.preventDefault(); set(v); b.classList.toggle('on', v); }; b.addEventListener('pointerdown', f(true)); for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, f(false)); return b; };
      this.hint.classList.add('high'); this.throwBtn = pad('Throw', 'throw', (v) => { if (v) g.throwMatch(); }); this.matchBtn = pad('Match', 'main', (v) => { g.input.igniteBtn = v; if (v) g.input.tapped = true; });
      this.hud.append(this.hint, h('div', { class: 'pads' }, this.throwBtn, pad('Water', 'water', (v) => { g.input.waterBtn = v; }), this.matchBtn, pad('Jump', 'jump', (v) => { g.input.jumpBtn = v; })));
    } this.root.append(this.hud);
  }
  private toggleMenu() { if (!this.menu) return; this.menu.hidden = !this.menu.hidden; if (!this.menu.hidden) this.g.input.release(); }
  update() {
    if (this.g.mode === 'yard' && this.throwBtn && this.g.matches.lit !== this.wasLit) { this.wasLit = this.g.matches.lit; this.throwBtn.classList.toggle('ready', this.wasLit); this.matchBtn!.textContent = this.wasLit ? 'Hold to' : 'Match'; if (this.wasLit) this.matchBtn!.append(h('br'), 'light'); }
    if (this.g.mode === 'camp' && this.lightBtn && this.g.campLit !== this.lit) { this.lit = this.g.campLit; this.lightBtn.textContent = this.lit ? 'Put it out' : 'Light the fire'; } }
}
