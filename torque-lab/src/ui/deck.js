// The engine's own control panel: running it, taking it apart, looking inside, and reading what it does.
import { TOOLS } from '../engine/machine.js';
import { genRun, genRead } from './genPanel.js';
import { dieselRun, dieselRead } from './dieselPanel.js';
import { CARS, order } from '../engine/multi.js';
import { hint, wireTab, meterTab, planTab } from './wirePanel.js';

const $ = (id) => document.getElementById(id);
export const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, at = {}, ...kids) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) n.setAttribute(k, v); n.append(...kids); return n; };
const ENGINE_TABS = [['run', 'Run'], ['apart', 'Take apart'], ['view', 'View'], ['read', 'Readings']];
const C = (k) => Math.round(k - 273), RAD = Math.PI / 180;

// What to do next, read from the state of the engine
export function engineNext(e) {
  const s = e.sim, fuel = e.fluids().find((f) => f[1] === 'fuel')[2](), oil = e.fluids().find((f) => f[1] === 'oil'); if (e.paused) return 'Paused. Press Resume to carry on.'; if (s.seized) return 'The engine has seized. Replace the damaged parts before it can turn again.';
  if (s.out.fired && s.rpm > 600) return s.brake > 3 ? 'Running under load. Watch the torque and power.' : s.throttle > 0.05 ? 'Running. Add some brake load to make it work.' : 'Running at idle. Open the throttle to speed it up.'; if (s.starter) return 'Keep holding until it runs by itself.'; if (s.rpm > 60) return 'It is slowing down.';
  if (e.missing.length) return `${e.missing.length} ${e.missing.length > 1 ? 'parts are' : 'part is'} off. Refit in the Take apart tab, or start it and see what happens.`; if (oil[2]() < oil[3] * 0.4) return 'Fill the oil first, in the Take apart tab.'; if (fuel < 0.005) return 'The tank is empty. Fill it in the Take apart tab.';
  return s.ign ? 'Step 2 of 2: hold the start button for about 5 seconds, until it runs by itself.' : 'Step 1 of 2: turn the ignition on.';
}

export class Deck {
  constructor(app, ui) {
    this.app = app; this.ui = ui; this.e = app.shop.engine; this.tab = 'run'; this.open = !this.small; this.live = []; this.box = $('deck'); this.t = 0;
    const tabs = $('deck-tabs'); tabs.setAttribute('role', 'tablist');
    this.tabs(); new ResizeObserver(() => ui.measure()).observe(this.box); this.build();
  }
  get list() { return this.e.def.tabs || ENGINE_TABS; }
  tabs() {
    const TABS = this.list, tabs = $('deck-tabs'); tabs.replaceChildren();
    for (const [id, name] of TABS) {
      const b = el('button', { type: 'button', textContent: name, id: 'tab-' + id }); b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', 'deck-body');
      b.onclick = () => { if (this.tab === id && this.open) this.fold(false); else { this.tab = id; this.fold(true); } };
      b.onkeydown = (ev) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[ev.key]; if (!d) return; ev.stopPropagation(); const k = (TABS.findIndex((t) => t[0] === id) + d + TABS.length) % TABS.length; $('tab-' + TABS[k][0]).focus(); $('tab-' + TABS[k][0]).click(); };
      tabs.append(b);
    }
  }
  swap(m, was) { if (this.e !== was) return; this.ui.stopHold?.(); this.e = m; this.build(); }
  use(m) { if (m === this.e) return; this.ui.stopHold?.(); const was = this.list; (this.was ||= new Map()).set(was, this.tab); this.e = m; if (this.list !== was) { this.tab = this.was.get(this.list) || this.list[0][0]; this.tabs(); } this.build(); }
  // Small screens show either this panel or the part sheet, never both.
  get small() { return matchMedia('(max-width:1080px), (max-height:480px)').matches; }
  show(on) { if (this.box.hidden === !on) return; this.box.hidden = !on; document.body.classList.toggle('decked', on); this.ui.stopHold?.(); if (on) this.refresh(true); this.ui.measure(); }
  fold(open) { this.ui.stopHold?.(); this.open = open; if (open && this.small && this.app.selected) this.app.select(null); this.build(); this.ui.measure(); }

  build() {
    this.live = []; this.anim = null; this.box.classList.toggle('folded', !this.open);
    for (const [id] of this.list) { const b = $('tab-' + id), on = this.open && this.tab === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = this.tab === id ? 0 : -1; }
    const body = $('deck-body'); body.hidden = !this.open; body.setAttribute('aria-labelledby', 'tab-' + this.tab); body.scrollTop = 0; if (!this.open) { body.replaceChildren(); return; }
    body.replaceChildren(...this[this.tab]().flat().filter(Boolean)); this.refresh(true);
  }
  // Runs about ten times a second while something is changing.
  refresh(force) {
    const now = performance.now(); if (this.box.hidden || !this.open || (!force && now - this.t < 95)) return; this.t = now;
    for (const f of this.live) f();
  }
  control(c) { return this.ui.control(c, this.live, () => this.refresh(true)); }
  row(label, get, state) {
    const o = el('dd'), s = el('span', { className: 'state' }), r = el('div', {}, el('dt', { textContent: label }), o);
    this.live.push(() => { const st = state?.(); o.textContent = get(); s.textContent = st ? st[1] : ''; r.className = st ? st[0] : ''; if (st) o.prepend(s, ' '); }); return r;
  }
  head(t) { return el('h3', { textContent: t }); }
  button(label, run, cls = '') { const b = el('button', { type: 'button', className: cls }); const f = typeof label === 'function' ? label : () => label; b.onclick = () => { run(); this.app.touched(); this.refresh(true); }; this.live.push(() => { const t = f(); if (b.textContent !== t) b.textContent = t; }); return b; }
  arm(label, sure, run) { const b = el('button', { type: 'button', textContent: label }); let t = 0; const calm = () => { clearTimeout(t); t = 0; b.textContent = label; b.classList.remove('armed'); }; b.onclick = () => { if (t) { calm(); run(); this.app.touched(); this.refresh(true); } else { b.textContent = sure; b.classList.add('armed', 'danger'); t = setTimeout(() => { calm(); b.classList.remove('danger'); }, 4000); } }; return b; }

  // --- Run ---
  dial(max = 7000, red = this.e.sim.S.limit) {
    const a0 = -210 * RAD, a1 = 30 * RAD, at = (v) => a0 + (a1 - a0) * Math.min(1, v / max), P = (a, r) => [100 + Math.cos(a) * r, 92 + Math.sin(a) * r], arc = (v0, v1, r) => { const [x0, y0] = P(at(v0), r), [x1, y1] = P(at(v1), r); return `M${x0} ${y0}A${r} ${r} 0 ${at(v1) - at(v0) > Math.PI ? 1 : 0} 1 ${x1} ${y1}`; };
    const s = svg('svg', { viewBox: '0 0 200 156', class: 'dial', role: 'img', 'aria-label': 'Engine speed' });
    s.append(svg('path', { d: arc(0, max, 80), class: 'scale' }), svg('path', { d: arc(red, max, 80), class: 'redline' }));
    for (let v = 0; v <= max; v += 500) { const big = v % 1000 === 0, [x0, y0] = P(at(v), 80), [x1, y1] = P(at(v), big ? 69 : 74); s.append(svg('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: big ? 'tick big' : 'tick' })); if (big) { const [x, y] = P(at(v), 57), t = svg('text', { x, y: y + 4.5, class: 'num' }); t.textContent = v / 1000; s.append(t); } }
    const n = svg('path', { d: 'M-12 -2.6L74 -0.8L74 0.8L-12 2.6Z', class: 'needle' }), read = svg('text', { x: 100, y: 150, class: 'read' }); s.append(n, svg('circle', { cx: 100, cy: 92, r: 7, class: 'hub' }), read);
    this.live.push(() => { const v = this.e.sim.rpm; n.setAttribute('transform', `translate(100 92) rotate(${at(v) / RAD})`); read.textContent = `${Math.round(v)} rpm`; }); return s;
  }
  speed() { const e = this.e; return this.control({ type: 'slider', label: 'Speed of time', unit: '%', min: 0, max: 100, step: 1, get: () => Math.log10(e.rate * 100) * 50, set: (v) => { e.rate = Math.max(0.01, Math.min(1, Math.pow(10, v / 50) / 100)); }, show: () => `${e.rate < 0.1 ? (e.rate * 100).toFixed(1).replace('.0', '') : Math.round(e.rate * 100)}%` }); }
  run() { const u = this.e.def.ui; return u === 'genset' ? genRun(this) : u === 'diesel' ? dieselRun(this) : this.engineRun(); }
  engineRun() {
    const e = this.e, s = e.sim, o = s.out, live = () => s.turning, step = (d) => this.button(`${d > 0 ? '+' : '−'}${Math.abs(d)}°`, () => e.turnBy(d));
    const start = this.ui.holdButton({ label: 'Start', start: () => { e.crankIt(true); }, stop: () => e.crankIt(false) }, 'Starter motor'); start.className = 'start'; start.textContent = 'Hold to start';
    this.live.push(() => { start.disabled = s.out.fired && s.rpm > 600; if (start.disabled && s.starter) { s.starter = false; } });
    return [
      e.key ? this.pick('car', Object.entries(CARS).map(([k, c]) => [k, c.name]), () => e.key, (k) => { if (!e.still) return e.say('Stop the engine first.'); if (e.moves.length || e.jobs.length || e.held) return e.say('Finish what you are doing first.'); this.app.shop.setCar(k); e.say(`${CARS[k].name} on the bench. Firing order ${order(CARS[k]).join(', ')}.`); }) : null,
      el('div', { className: 'gauges' }, this.dial(), el('dl', { className: 'facts' },
        this.row('Torque', () => `${live() ? Math.round(o.torque) + 0 : 0} Nm`), this.row('Power', () => `${live() ? Math.max(0, (o.torque * s.rpm) / 9549).toFixed(1) : 0} kW`),
        this.row('Oil', () => `${(s.oilP / 1e5).toFixed(1)} bar`, () => (s.rpm > 500 && s.oilP < 4e4 ? ['bad', 'No pressure'] : null)),
        this.row('Coolant', () => `${C(s.Tc)} °C`, () => (s.steam > 0 ? ['bad', 'Boiling'] : s.Tc > 378 ? ['warn', 'Hot'] : null)))),
      hint(this, () => engineNext(e)),
      el('div', { className: 'pairline' }, this.control({ type: 'toggle', label: 'Ignition', get: () => s.ign, set: (v) => { if (v && s.seized) return e.say('The engine is seized. It will not run until the damaged parts are replaced.'); s.ign = v; } }), start),
      this.control({ type: 'slider', label: 'Throttle', unit: '%', min: 0, max: 100, step: 1, get: () => s.throttle * 100, set: (v) => { s.throttle = v / 100; e.dirtyPose = true; } }),
      this.control({ type: 'slider', label: 'Brake load', unit: 'Nm', min: 0, max: s.S.brakeMax || 45, step: 1, get: () => s.brake, set: (v) => { s.brake = v; } }),
      this.speed(),
      el('div', { className: 'steps' }, step(-10), step(-1), this.button(() => (e.paused ? 'Resume' : 'Pause'), () => { e.paused = !e.paused; }, 'mid'), step(1), step(10)),
      el('dl', { className: 'facts' }, this.row('Crank angle', () => `${Math.round(s.phi)}° of 720°`), this.row('Stroke', () => s.stroke)),
    ];
  }

  wire() { return wireTab(this); } meter() { return meterTab(this); } plan() { return planTab(this); }

  // --- Take apart ---
  apart() {
    const e = this.e, s = e.sim, tools = el('div', { className: 'seg tools4' });
    for (const t of TOOLS) { const i = el('input', { type: 'radio', name: 'tool', value: t.id }); i.onchange = () => { e.tool = t.id; this.app.touched(); this.refresh(true); this.ui.refresh(); }; this.live.push(() => { i.checked = e.tool === t.id; }); tools.append(el('label', {}, i, el('span', { textContent: t.name }))); }
    const go = (build) => { const n = e.next(build); if (!n) return e.say(build ? 'Everything is on and tight.' : 'Everything is off.'); this.app.select(n.id); this.app.focus(n.id); e.say(`${n.text}.`); };
    const tq = this.control({ type: 'slider', label: 'Torque wrench set to', unit: 'Nm', min: 1, max: e.def.torqueMax || 120, step: 1, get: () => e.setTorque, set: (v) => { e.setTorque = v; } }); this.live.push(() => { tq.hidden = e.tool !== 'torque'; });
    const fluid = (label, what, get, full) => el('div', { className: 'fluid' }, el('span', { textContent: label }), this.output(() => `${get().toFixed(1)} of ${full} litres`), this.button('Fill', () => e.fill(what)));
    return [
      this.head('Tool in hand'), tools, tq,
      this.head('Progress'), el('dl', { className: 'facts' }, this.row('Parts fitted', () => `${e.parts.size - e.missing.length} of ${e.parts.size}`), this.row('Bolts loose or out', () => String(e.looseBolts.length + e.bolts.filter((f) => f.out && !f.part.attached && !f.self).length))),
      el('div', { className: 'two' }, this.button('Show next to remove', () => go(false)), this.button('Show next to fit', () => go(true))),
      el('div', { className: 'two' }, this.button('See the whole bench', () => { this.app.select(null); this.app.focus(e.def.bench); })),
      this.control({ type: 'toggle', label: 'Snap guides', get: () => e.guides, set: (v) => { e.guides = v; this.ui.refresh(); } }),
      this.head('Fluids'), ...e.fluids().map(([l, w, get, full]) => fluid(l, w, get, full.toFixed(1))), el('div', { className: 'two' }, this.button('Cool the engine down', () => e.cool())),
      this.head(`Whole ${e.def.noun}`), el('div', { className: 'stack' }, this.arm('Lay every part out', 'Tap again to strip it', () => { this.app.select(null); e.strip(); }), this.arm('Build it for me', 'Tap again to rebuild it', () => { this.app.select(null); e.assemble(false); }), this.arm(`Bring in a worn ${e.def.noun}`, 'Tap again to swap it', () => { this.app.select(null); e.assemble(true); e.say(`A tired ${e.def.noun} is on the bench. Find what is worn and put it right.`); })),
    ];
  }
  // One choice out of a few, side by side
  pick(name, opts, get, set) { const seg = el('div', { className: 'seg three' }); for (const [v, t] of opts) { const i = el('input', { type: 'radio', name, value: v }); i.onchange = () => { set(v); this.app.touched(); this.refresh(true); }; this.live.push(() => { i.checked = get() === v; }); seg.append(el('label', {}, i, el('span', { textContent: t }))); } return seg; }
  output(get) { const o = el('output'); this.live.push(() => { o.textContent = get(); }); return o; }

  // --- View ---
  view() {
    const e = this.e, seg = el('div', { className: 'seg three' }), sub = el('div', { className: 'sub' });
    for (const [k, n] of ['z', 'x', 'y'].map((k) => [k, e.def.cutBox.names[k]])) { const i = el('input', { type: 'radio', name: 'axis', value: k }); i.onchange = () => { e.setCut({ cutAxis: k }); this.app.touched(); this.build(); }; this.live.push(() => { i.checked = e.cutAxis === k; }); seg.append(el('label', {}, i, el('span', { textContent: n }))); }
    const [lo, hi] = e.def.cutBox[e.cutAxis].map((v) => Math.round(v * 1000));
    sub.append(el('p', { textContent: 'Slice from the', className: 'lab' }), seg,
      this.control({ type: 'slider', label: 'Position', unit: 'mm', min: lo, max: hi, step: 1, get: () => e.cutPos[e.cutAxis] * 1000, set: (v) => { e.cutPos[e.cutAxis] = v / 1000; e.setCut({}); } }),
      this.control({ type: 'toggle', label: 'Keep the other half', get: () => e.cutFlip, set: (v) => e.setCut({ cutFlip: v }) }),
      this.control({ type: 'toggle', label: 'Cut moving parts too', get: () => e.cut.moving, set: (v) => e.mode({ moving: v }) }));
    this.live.push(() => { sub.hidden = !e.cut.on; });
    return [
      this.control({ type: 'slider', label: 'Exploded view', unit: '%', min: 0, max: 100, step: 1, get: () => e.explode * 100, set: (v) => { if (!e.still) return e.say('Stop the engine first.'); e.explode = v / 100; } }),
      this.control({ type: 'toggle', label: 'X-ray', get: () => e.cut.xray, set: (v) => e.mode({ xray: v }) }),
      this.control({ type: 'toggle', label: 'Cutaway', get: () => e.cut.on, set: (v) => e.mode({ on: v }) }), sub,
      this.control({ type: 'toggle', label: 'Show gas and flame', get: () => e.gasOn, set: (v) => { e.gasOn = v; e.dirtyPose = true; } }),
      el('p', { className: 'hint', textContent: 'Gas and flame show inside the cylinder in the cutaway and X-ray views. Blue is fresh mixture, orange is burning, grey-brown is exhaust.' }),
    ];
  }

  // --- Readings ---
  // One line on one axis, with a crosshair that reads off the nearest point.
  chart({ title, xs, xt, xl, ymax, line, tip, name, marks, both, keys }) {
    const W = 300, H = 158, L = 34, R = 8, T = 10, B = 34, X = (v) => L + ((v - xs[0]) / (xs[1] - xs[0])) * (W - L - R), s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: keys ? 'chart multi' : 'chart', role: 'img', 'aria-label': name, tabindex: '0' });
    const grid = svg('g', { class: 'grid' }), path = svg('path', { class: 'line' }), cross = svg('line', { class: 'cross', y1: T, y2: H - B }), dot = svg('circle', { class: 'dot', r: 4 }), now = svg('circle', { class: 'now', r: 4 }); const others = (keys || []).slice(1).map((_, i) => svg('path', { class: `line l${i + 2}` })); s.append(grid, ...others, path, now, cross, dot);
    for (const [v, t] of xt) { const q = svg('text', { x: X(v), y: H - B + 14, class: 'ax' }); q.textContent = t; s.append(q); } for (const v of marks || []) s.append(svg('line', { x1: X(v), x2: X(v), y1: T, y2: H - B, class: 'mark' }));
    const lab = svg('text', { x: L + (W - L - R) / 2, y: H - 4, class: 'ax' }); lab.textContent = xl; s.append(lab);
    const out = el('output', { className: 'tip' }); let ym = 0, pts = [], at = null; const Y = (v) => (both ? H - B - ((v / ym + 1) / 2) * (H - T - B) : H - B - (Math.max(0, v) / ym) * (H - T - B));
    const hover = () => { const q = at === null || !pts.length ? null : pts.reduce((a, b) => (Math.hypot(X(b[0]) - at[0], (at[1] < 0 ? 0 : Y(b[1]) - at[1])) < Math.hypot(X(a[0]) - at[0], (at[1] < 0 ? 0 : Y(a[1]) - at[1])) ? b : a)); cross.style.display = dot.style.display = q ? '' : 'none'; if (q) { cross.setAttribute('x1', X(q[0])); cross.setAttribute('x2', X(q[0])); dot.setAttribute('cx', X(q[0])); dot.setAttribute('cy', Y(q[1])); } out.textContent = q ? tip(q) : ' '; };
    const move = (ev) => { const r = s.getBoundingClientRect(); at = [((ev.clientX - r.left) / r.width) * W, ((ev.clientY - r.top) / r.height) * H]; hover(); }; s.onpointermove = s.onpointerdown = move; s.onpointerleave = () => { at = null; hover(); };
    s.onkeydown = (ev) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[ev.key]; if (!d) return; ev.preventDefault(); ev.stopPropagation(); at = [Math.max(L, Math.min(W - R, (at ? at[0] : L) + d * 6)), -1]; hover(); }; s.onblur = () => { at = null; hover(); };
    this.live.push(() => {
      const d = line(); pts = d.pts; const want = ymax(pts); if (want !== ym) { ym = want; grid.replaceChildren(); for (let i = 0; i <= 4; i++) { const v = both ? ym * (i / 2 - 1) : (ym * i) / 4, y = Y(v), t = svg('text', { x: L - 5, y: y + 4, class: 'ay' }); t.textContent = +v.toFixed(1); grid.append(svg('line', { x1: L, x2: W - R, y1: y, y2: y, class: v ? '' : 'base' }), t); } }
      path.setAttribute('d', pts.length ? 'M' + pts.map(([x, y]) => `${X(x).toFixed(1)} ${Y(y).toFixed(1)}`).join('L') : ''); (d.more || []).forEach((q, i) => others[i].setAttribute('d', q.length ? 'M' + q.map(([x, y]) => `${X(x).toFixed(1)} ${Y(y).toFixed(1)}`).join('L') : '')); now.style.display = d.now ? '' : 'none'; if (d.now) { now.setAttribute('cx', X(d.now[0])); now.setAttribute('cy', Y(d.now[1])); } hover();
    }); hover();
    return el('figure', {}, el('figcaption', { textContent: title }), ...(keys ? [el('p', { className: 'keys' }, ...keys.map((t, i) => el('span', { className: `k${i + 1}`, textContent: t })))] : []), s, out);
  }
  read() { const u = this.e.def.ui; return u === 'genset' ? genRead(this) : u === 'diesel' ? dieselRead(this) : this.engineRead(); }
  // Which cylinder the charts follow
  watchCyl() { const s = this.e.sim, seg = this.pick('cyl', s.cyl.map((c) => [String(c.i), String(c.i + 1)]), () => String(s.watch), (v) => { s.watch = +v; s.p720.fill(101325); s.last720.fill(101325); }); seg.className = 'seg cyls'; seg.style.setProperty('--n', s.cyl.length); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Cylinder shown in the charts'); return el('div', {}, el('p', { className: 'lab', textContent: 'Cylinder shown in the charts' }), seg); }
  // The work of each cylinder side by side, so a weak one stands out
  cylBars() {
    const s = this.e.sim, max = s.S.diesel ? 20 : 14, box = el('dl', { className: 'cylbars' }); for (const c of s.cyl) { const fill = el('i'), o = el('span'), row = el('div', {}, el('dt', { textContent: `Cylinder ${c.i + 1}` }), el('dd', {}, el('b', {}, fill), o)); box.append(row); this.live.push(() => { const on = s.turning && s.out.rpm > 0, v = on ? c.out.imep / 1e5 : 0, dead = on && s.ign && s.rpm > 400 && !c.out.fired; fill.style.width = `${Math.max(0, Math.min(100, (v / max) * 100))}%`; o.textContent = dead ? 'Not firing' : `${v.toFixed(1)} bar`; row.className = dead ? 'warn' : ''; }); } return el('figure', {}, el('figcaption', { textContent: 'Push from each cylinder, mean pressure' }), box);
  }
  engineRead() {
    const e = this.e, s = e.sim, o = s.out, live = () => s.turning && o.rpm > 0, or = (f) => () => (live() ? f() : 'None');
    const trace = () => { const a = []; for (let i = 0; i < 720; i += 4) { const p = i < ph() ? s.p720[i] : s.last720[i]; a.push([i, p / 1e5]); } return a; }, top = (pts) => { const m = Math.max(...pts.map((p) => p[1])); return [4, 8, 20, 40, 60, 80, 120].find((v) => v >= m * 1.03) || 160; };
    const cc = (i) => (s.G.VC + s.G.AP * s.G.drop(i * RAD)) * 1e6, vm = (s.G.VC + s.G.VD) * 1e6, many = s.cyl?.length, ph = () => (many ? s.at(s.cyl[s.watch]) : s.phi);
    return [
      many ? this.watchCyl() : null, many ? this.cylBars() : null,
      this.chart({ title: many ? 'Pressure in this cylinder, bar' : 'Cylinder pressure, bar', name: 'Cylinder pressure against crank angle', xs: [0, 720], xt: [[90, 'Power'], [270, 'Exhaust'], [450, 'Intake'], [630, 'Squeeze']], xl: 'One full cycle, 720° of crank', marks: [180, 360, 540], ymax: top, line: () => ({ pts: trace(), now: [ph(), s.p / 1e5] }), tip: (q) => `${q[0]}° ${q[1].toFixed(1)} bar` }),
      this.chart({ title: 'Pressure against volume, bar', name: 'Cylinder pressure against volume', xs: [0, Math.ceil(vm / 50) * 50], xt: [[0, '0'], [200, '200'], [400, '400']], xl: 'Volume, cm³. The area inside the loop is work done.', ymax: top, line: () => ({ pts: trace().map(([i, p]) => [cc(i), p]), now: [cc(ph()), s.p / 1e5] }), tip: (q) => `${Math.round(q[0])} cm³ ${q[1].toFixed(1)} bar` }),
      el('dl', { className: 'facts' },
        this.row('Peak pressure', or(() => `${(o.peak / 1e5).toFixed(0)} bar`)), this.row('Mean effective pressure', or(() => `${(o.imep / 1e5).toFixed(1)} bar`)), this.row('Friction', or(() => `${o.friction.toFixed(1)} Nm`)),
        this.row('Efficiency', or(() => `${Math.max(0, o.eff * 100).toFixed(0)}%`)), this.row('Cylinder filling', or(() => `${(o.ve * 100).toFixed(0)}%`)), this.row('Air to fuel', or(() => (o.lambda ? `${(o.lambda * (s.S.diesel ? 14.5 : 14.7)).toFixed(1)} to 1` : 'No fuel'))), this.row('Fuel use', or(() => `${((o.fuel * 3600) / (s.S.diesel ? 0.84 : 0.745)).toFixed(2)} l/h`)),
        this.row('Misfires', or(() => `${Math.round(s.misfires * 100)}%`), () => (live() && s.ign && s.misfires > 0.08 ? ['warn', 'Missing'] : null)),
        this.row('Cylinder wall', () => `${C(s.Tw)} °C`, () => (s.Tw > 470 ? ['bad', 'Overheating'] : null)), this.row('Oil temperature', () => `${C(s.To)} °C`), this.row('Bearings', () => `${C(s.Tb)} °C`, () => (s.Tb > 425 ? ['bad', 'Overheating'] : null)), this.row('Exhaust pipe', () => `${C(s.Tx)} °C`), this.row('Oil film', () => `${Math.round(s.film * 100)}%`, () => (s.film < 0.5 ? ['bad', 'Metal touching'] : null)), this.row('Coolant flow', () => `${Math.round(s.flow * 100)}%`)),
      this.control({ type: 'toggle', label: 'Heat and wear 10 times faster', get: () => s.heatRate === 10, set: (v) => { s.heatRate = v ? 10 : 1; } }),
    ];
  }
}
