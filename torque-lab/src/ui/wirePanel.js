// The wiring board's tabs: running cables, the multimeter, and the live circuit diagram.
import { el } from './deck.js';
import { COMPS, TERMS, GAUGES, COLORS, MODES, CIRCUITS, termName } from '../electric/harness.js';
import { route, cell } from '../electric/schematic.js';

const NS = 'http://www.w3.org/2000/svg', svg = (tag, at = {}, ...kids) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) n.setAttribute(k, v); n.append(...kids); return n; };
const hex = (n) => '#' + n.toString(16).padStart(6, '0'), amps = (v) => { const a = Math.abs(v); return a < 0.0005 ? '0 A' : a < 1 ? `${(a * 1000).toFixed(a < 0.01 ? 1 : 0)} mA` : `${a.toFixed(a < 100 ? 1 : 0)} A`; };
export const WIRE_TABS = [['wire', 'Wire'], ['meter', 'Meter'], ['plan', 'Diagram']];

// One line that always says what to do next
function next(e) {
  const h = e.h, q = h.q; if (e.paused) return 'Paused. Press Resume to let the current flow.'; if (e.pending) return `Wire started at ${termName(e.pending)}. Tap the terminal where it should end.`;
  if (!h.wires.length) return 'Drag from one brass terminal to another to run a wire. Or pick a circuit below and it will be wired for you.';
  const burnt = h.wires.find((w) => w.burnt); if (burnt) return 'A wire has melted through. Tap it, then replace it with a thicker one.'; const f = ['F1', 'F2'].find((k) => q[k].blown && !q[k].quiet); if (f) return `${COMPS[f].name} has blown. Find out why, then tap it to fit a new one.`; if (!q.CB.on) return 'The breaker is off. Tap it to switch it back on.';
  if (h.amps > 60) return 'Short circuit. Plus is joined almost straight to minus, so the current is huge. Take a wire off.';
  if (h.hidden) return 'Something is wrong. Use the meter to find it, then replace the bad part or wire.'; if (h.wires.some((w) => w.over > 0)) return 'A wire is carrying more than it should. Tap it and make it thicker, or use a smaller load.';
  if (Math.abs(h.amps) < 0.002) { const s = ['S1', 'S2'].find((k) => !q[k].on && h.wires.some((w) => TERMS[w.from].c === k || TERMS[w.to].c === k)); return s ? `No current yet. Tap ${COMPS[s].name} on the board and turn it on.` : 'No current. It needs an unbroken loop from battery plus to battery minus.'; }
  return `Working: ${amps(h.amps)} from the battery. Tap any part or wire to see its volts and amps.`;
}
export function hint(d, get) { const p = el('p', { className: 'next' }); d.live.push(() => { const t = get(); if (p.textContent !== t) p.textContent = t; }); return p; }

export function wireTab(d) {
  const e = d.e, h = e.h, seg = (name, list, get, set, cls = '') => { const o = el('div', { className: 'seg ' + cls }); o.setAttribute('role', 'radiogroup'); o.setAttribute('aria-label', name); list.forEach(([v, t, c]) => { const i = el('input', { type: 'radio', name: 'w-' + name, value: v }), s = el('span', { textContent: c ? '' : t }); if (c) { s.style.background = c; i.setAttribute('aria-label', t); s.title = t; } i.onchange = () => { set(v); d.app.touched(); d.refresh(true); }; d.live.push(() => { i.checked = get() === v; }); o.append(el('label', {}, i, s)); }); return o; };
  const undo = d.button('Undo', () => h.undo()), redo = d.button('Redo', () => h.redo()); d.live.push(() => { undo.disabled = !h.past.length; redo.disabled = !h.future.length; }); const tell = el('p', { className: 'hint' }), pick = el('select', { id: 'circuit' }); CIRCUITS.forEach((c, i) => pick.append(el('option', { value: i, textContent: c.name }))); pick.value = e.pick || 0; const say = () => { e.pick = +pick.value; tell.textContent = CIRCUITS[e.pick].tell; }; pick.onchange = say; say();
  return [
    hint(d, () => next(e)),
    d.head('Next wire'), el('div', { className: 'lab' }, el('span', { textContent: 'Thickness, mm²' }), d.output(() => `Safe to ${GAUGES[e.gauge].max} A`)), seg('thickness', GAUGES.map((g, i) => [i, String(g.mm)]), () => e.gauge, (v) => { e.gauge = v; }, 'four'),
    el('div', { className: 'lab gap' }, el('span', { textContent: 'Colour' }), d.output(() => COLORS[e.color][0])), seg('colour', COLORS.map(([n, c], i) => [i, n, hex(c)]), () => e.color, (v) => { e.color = v; }, 'swatch'),
    el('div', { className: 'two gap' }, undo, redo),
    d.control({ type: 'toggle', label: 'Show the current flowing', get: () => e.flowOn, set: (v) => { e.flowOn = v; } }),
    el('dl', { className: 'facts' }, d.row('Battery current', () => amps(h.amps), () => (h.amps > 60 ? ['bad', 'Short circuit'] : null)), d.row('Hottest wire', () => (h.hottest ? `${Math.round(h.hottest.T - 273)} °C` : 'No wires'), () => (h.hottest?.smoke > 0 ? ['bad', 'Smoking'] : h.hottest?.T > 343 ? ['warn', 'Too hot'] : null))),
    d.head('Wire one for me'), el('label', { className: 'vh', htmlFor: 'circuit', textContent: 'Circuit' }), pick, tell, el('div', { className: 'stack' }, d.button('Wire it up', () => { h.load(+pick.value); d.app.select(null); }, 'primary')),
    d.head('Fault finding'), el('p', { className: 'hint', textContent: 'Hides one fault in the circuit you have: a broken wire, a bad joint or a dead part. Nothing will look wrong.' }), el('div', { className: 'two' }, d.button('Hide a fault', () => { const no = h.hide(); d.app.select(null); e.say(no || 'One fault is hidden. Switch things on, see what is wrong, then find it with the meter.'); }), d.button('Mend everything', () => { h.mend(); e.touch(); })),
    d.head('Board'), d.control({ type: 'toggle', label: 'Wires heat 10 times faster', get: () => h.rate === 10, set: (v) => { h.rate = v ? 10 : 1; } }), el('div', { className: 'two' }, d.button(() => (e.paused ? 'Resume' : 'Pause'), () => { e.paused = !e.paused; }), d.arm('Take all wires off', 'Tap again to clear', () => { d.app.select(null); h.clear(); })),
  ];
}

const HOW = { off: 'Turn it to Volts, Amps, Ohms or Continuity.', V: 'Put one probe each side of a part, with the circuit on. The meter barely loads the circuit, so it changes nothing.', A: 'The current has to pass through the meter. Take off one wire, or open a switch, and put the probes across the gap. Never put it straight across the battery.', R: 'Switch the circuit off first. The meter sends its own tiny current through the part. OL means no path at all.', C: 'Switch the circuit off first. It shows when there is an easy path between the probes: good for finding broken wires and blown fuses.' };
export function meterTab(d) {
  const e = d.e, M = e.h.meter, big = el('output', { className: 'lcd' }), note = el('p', { className: 'lcd-note' }), how = el('p', { className: 'hint' }), chips = el('div', { className: 'seg modes' }), names = { off: 'Off', V: 'Volts', A: 'Amps', R: 'Ohms', C: 'Contin.' };
  d.live.push(() => { const r = M.read(); big.textContent = `${r[0]} ${r[1]}`.trim() || 'Off'; note.textContent = r[2] || ' '; how.textContent = HOW[M.mode]; });
  for (const k in MODES) { const i = el('input', { type: 'radio', name: 'mode', value: k }); i.setAttribute('aria-label', MODES[k]); i.onchange = () => { M.set(k); d.app.touched(); d.refresh(true); }; d.live.push(() => { i.checked = M.mode === k; }); chips.append(el('label', {}, i, el('span', { textContent: names[k] }))); }
  const fuse = d.button('Fit a new meter fuse', () => { M.fuse.blown = false; M.fuse.heat = 0; }, 'primary'); d.live.push(() => { fuse.hidden = !M.fuse.blown; }); const swap = d.button('Swap the probes', () => M.set(M.mode, M.black, M.red)), away = d.button('Put them away', () => M.set(M.mode, null, null)); d.live.push(() => { swap.disabled = away.disabled = !M.red && !M.black; });
  return [big, note, chips, how, fuse, d.head('Probes'), el('dl', { className: 'facts' }, d.row('Red', () => (M.red ? termName(M.red) : 'Not touching')), d.row('Black', () => (M.black ? termName(M.black) : 'Not touching'))), el('p', { className: 'hint', textContent: 'Drag a probe by its handle onto a terminal, or tap a terminal and choose a probe.' }), el('div', { className: 'two' }, swap, away)];
}

// --- circuit diagram ---
const U = 10, S = (d, c = 'sym') => svg('path', { d, class: c });
// Symbols drawn between two pins at a (top) and b (bottom), x across the page. l is half the gap.
const DRAW = {
  F: (l) => [S(`M0 ${-l}V${l}M-9 -22H9V22H-9Z`)], CB: (l) => [S(`M0 ${-l}V-16M0 ${l}V16M-5 -21L5 -11M5 -21L-5 -11`), svg('path', { class: 'sym arm' })], S: (l) => [S(`M0 ${-l}V-16M0 ${l}V16`), svg('circle', { cx: 0, cy: -14, r: 2.6, class: 'pin' }), svg('circle', { cx: 0, cy: 14, r: 2.6, class: 'pin' }), svg('path', { class: 'sym arm' })],
  LAMP: (l) => [svg('circle', { r: 17, class: 'sym fill' }), S(`M0 ${-l}V-17M0 ${l}V17M-12 -12L12 12M12 -12L-12 12`)], HEAT: (l) => [S(`M0 ${-l}V-24M0 ${l}V24M-11 -24H11V24H-11ZM-11 -12H11M-11 0H11M-11 12H11`)], M: (l) => [svg('circle', { r: 21, class: 'sym' }), S(`M0 ${-l}V-21M0 ${l}V21M-8 8V-8L0 3L8 -8V8`)], R: (l) => [S(`M0 ${-l}V-20M0 ${l}V20M-8 -20H8V20H-8ZM-16 15L16 -15M16 -15L8 -14M16 -15L14 -7`)], TH: (l) => [S(`M0 ${-l}V-18M0 ${l}V18M-8 -18H8V18H-8ZM-18 16H-13L14 -13`)],
  D: (l) => [S(`M0 ${-l}V${l}M-11 -10H11L0 10ZM-11 10H11`)], LED: (l) => [svg('path', { d: 'M-11 -10H11L0 10Z', class: 'sym fill' }), S(`M0 ${-l}V${l}M-11 10H11M15 -6L24 -13M24 -13L18 -12M24 -13L22 -7M17 3L26 -4M26 -4L20 -3M26 -4L24 2`)], C: (l) => [S(`M0 ${-l}V-4M0 ${l}V5M-13 -4H13M-13 10Q0 1 13 10M-13 -13H-7M-10 -16V-10`)],
};
export class Plan {
  constructor(e) { this.e = e; this.svg = svg('svg', { viewBox: '-10 20 1200 740', class: 'plan', role: 'img', 'aria-label': 'Live circuit diagram' }); this.stamp = -1; this.flows = []; }
  at(t) { const [x, y] = cell(TERMS[t].x, TERMS[t].y); return [x * U, y * U]; }
  draw() {
    const e = this.e, h = e.h, { shown, routes } = route(h.wires), g = [svg('rect', { x: -10, y: 20, width: 1200, height: 740, class: 'paper' })], parts = [], text = (x, y, t, c = 'tag', a = 'start') => { const n = svg('text', { x, y, class: c, 'text-anchor': a }); n.textContent = t; return n; }; this.flows = []; this.up = [];
    for (const { w, p } of routes) { const d = 'M' + p.map(([x, y]) => `${x * U} ${y * U}`).join('L'), line = svg('path', { d, class: 'wire', stroke: hex(COLORS[w.color][1]) }), hit = svg('path', { d, class: 'hit' }), fl = svg('path', { d, class: 'flow' }), title = svg('title'); title.textContent = `${COLORS[w.color][0]} wire, ${termName(w.from)} to ${termName(w.to)}`; hit.append(title); hit.onclick = () => this.onPick?.(w.id); g.push(svg('path', { d, class: 'case' }), line, fl, hit); this.flows.push([w, fl, line]);
      if (w.burnt) { const m = p[Math.floor(p.length / 2)], q = p[Math.floor(p.length / 2) - 1] || m, x = ((m[0] + q[0]) / 2) * U, y = ((m[1] + q[1]) / 2) * U; g.push(svg('path', { d: `M${x - 9} ${y - 9}L${x + 9} ${y + 9}M${x + 9} ${y - 9}L${x - 9} ${y + 9}`, class: 'burnt' })); } }
    for (const k of shown) {
      const d = COMPS[k], [cx, cy] = cell(...d.at).map((v) => v * U), q = h.q[k], o = svg('g', { class: 'part' }); o.onclick = () => this.onPick?.('w-' + k); const val = (get, x, y, a) => { const n = text(x, y, '', 'val', a); this.up.push(() => { const t = get(); if (n.textContent !== t) n.textContent = t; }); return n; };
      if (d.bus) { const xs = d.pins.map(([p]) => this.at(`${k}.${p}`)); o.append(svg('path', { d: `M${xs[0][0] - 20} ${xs[0][1]}H${xs.at(-1)[0] + 20}`, class: 'bus' }), text(xs[0][0] - 28, xs[0][1] + 6, k === 'P' ? '+' : '−', 'tag', 'end')); }
      else if (k === 'BAT') { const [a, b] = [this.at('BAT.+'), this.at('BAT.-')], y = a[1] + 40; o.append(S(`M${a[0]} ${a[1]}V${y}M${b[0]} ${b[1]}V${y}M${a[0]} ${y}H${cx - 14}M${b[0]} ${y}H${cx + 14}M${cx - 14} ${y - 20}V${y + 20}M${cx - 5} ${y - 10}V${y + 10}M${cx + 5} ${y - 20}V${y + 20}M${cx + 14} ${y - 10}V${y + 10}`), text(a[0] - 8, a[1] - 10, '+', 'tag', 'end'), text(b[0] + 8, b[1] - 10, '−'), text(cx, y + 46, 'Battery', 'tag', 'middle'), val(() => `${h.volts('BAT.+').toFixed(1)} V`, cx, y + 70, 'middle')); }
      else if (k === 'K1') {
        const P = (p) => this.at('K1.' + p), [ax, ay] = P('86'), [, by] = P('85'), [c0, cy0] = P('30'), [n1, ny] = P('87'), [n2] = P('87a'), arm = svg('path', { class: 'sym arm' }); o.append(S(`M${ax} ${ay}V${cy - 14}H${ax - 14}V${cy + 14}H${ax + 14}V${cy - 14}H${ax}M${ax} ${cy + 14}V${by}M${ax - 14} ${cy + 14}L${ax + 14} ${cy - 14}`), S(`M${c0} ${cy0}V${cy - 16}M${n1} ${ny}V${cy + 14}M${n2} ${ny}V${cy + 14}`), svg('path', { d: `M${ax + 14} ${cy}H${c0 - 4}`, class: 'link' }), arm, svg('circle', { cx: c0, cy: cy - 14, r: 2.6, class: 'pin' }), svg('circle', { cx: n1, cy: cy + 14, r: 2.6, class: 'pin' }), svg('circle', { cx: n2, cy: cy + 14, r: 2.6, class: 'pin' }), text(c0 + 10, cy - 22, 'Relay'));
        this.up.push(() => arm.setAttribute('d', `M${c0} ${cy - 14}L${(q.on ? n1 : n2) + (q.on ? 0 : 0)} ${cy + 12}`));
      } else {
        const l = Math.abs(this.at(`${k}.1`)[1] - this.at(`${k}.2`)[1]) / 2, [px, py] = this.at(`${k}.1`), type = { F1: 'F', F2: 'F', CB: 'CB', S1: 'S', S2: 'S', TS: 'S', H1: 'LAMP', H2: 'LAMP', H3: 'LAMP', E1: 'HEAT', M1: 'M', R1: 'R', D1: 'LED', V1: 'D', C1: 'C', B1: 'TH' }[k], s = svg('g', { transform: `translate(${px} ${py + l})` }, ...DRAW[type](l)), w = { M: 27, LAMP: 23, LED: 31, R: 21, TH: 21, HEAT: 17, C: 19, D: 17, F: 15 }[type] || 15, name = { F1: 'Fuse 1', F2: 'Fuse 2', CB: 'Breaker', S1: 'Switch 1', S2: 'Switch 2', TS: 'Temp.', H1: 'Lamp 1', H2: 'Lamp 2', H3: 'Warning', E1: 'Heater', M1: 'Fan', R1: 'Resistor', D1: 'LED', V1: 'Diode', C1: 'Capacitor', B1: 'Sensor' }[k];
        o.append(svg('rect', { x: px - 26, y: py, width: 52, height: l * 2, class: 'hit' }), s, text(px + w, py + l - 2, name)); const arm = s.querySelector('.arm'), fill = s.querySelector('.fill');
        o.append(val(() => (type === 'S' ? (q.on ? 'on' : 'off') : type === 'CB' ? (q.on ? 'on' : 'off') : type === 'F' ? (q.blown && !q.quiet ? 'blown' : `${q.amps} A`) : k === 'R1' ? `${q.r} Ω` : q.quiet ? '' : `${Math.abs(q.v).toFixed(1)} V`), px + w, py + l + 22)); if (arm) this.up.push(() => arm.setAttribute('d', q.on ? 'M0 -14V14' : 'M0 14L13 -11')); if (fill) this.up.push(() => { fill.style.fillOpacity = Math.min(1, q.light || 0); });
      }
      for (const [p] of d.pins) { const [x, y] = this.at(`${k}.${p}`), used = h.wires.filter((w) => w.from === `${k}.${p}` || w.to === `${k}.${p}`).length; if (used || !d.bus) parts.push(svg('circle', { cx: x, cy: y, r: used > 1 || (d.bus && used) ? 6 : 4, class: 'pin' })); } g.push(o);
    }
    // the meter, drawn as what it is: one more thing joined to two points
    const mk = svg('g'); this.up.push(() => { const M = h.meter, key = `${M.red}${M.black}`; if (key === this.mk) return; this.mk = key; mk.replaceChildren(...[['red', '#c4271c'], ['black', '#17212b']].filter(([c]) => M[c] && shown.has(TERMS[M[c]].c)).map(([c, f]) => { const [x, y] = this.at(M[c]); return svg('path', { d: `M${x} ${y}L${x + (c === 'red' ? -9 : 9)} ${y - 24}h${c === 'red' ? -10 : 10}v-10h${c === 'red' ? 18 : -18}Z`, style: 'fill:' + f, class: 'probe' }); })); }); this.mk = null;
    if (!shown.size) g.push(text(590, 380, 'Run a wire on the board and it is drawn here', 'none', 'middle')); this.svg.replaceChildren(...g, ...parts, mk); this.fit(shown, routes);
  }
  // Zoom to what is there, so a small circuit is drawn large
  fit(shown, routes) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const see = (x, y, l = 0, r = 0) => { x0 = Math.min(x0, x - l); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }; for (const { p } of routes) for (const [x, y] of p) see(x * U, y * U); for (const k of shown) for (const [p] of COMPS[k].pins) if (!COMPS[k].bus) { const [x, y] = this.at(`${k}.${p}`); see(x, y, 60, 120); } if (shown.has('BAT')) see(this.at('BAT.+')[0], this.at('BAT.+')[1] + 118); if (!shown.size) { x0 = 200; x1 = 980; y0 = 160; y1 = 600; }
    x0 -= 30; x1 += 30; y0 -= 34; y1 += 30; const w = Math.max(560, x1 - x0), h = Math.max(320, y1 - y0); this.svg.setAttribute('viewBox', `${(x0 + x1 - w) / 2} ${(y0 + y1 - h) / 2} ${w} ${h}`);
  }
  frame() {
    const h = this.e.h; const burnt = h.wires.filter((w) => w.burnt).length; if (this.stamp !== h.stamp || this.burnt !== burnt) { this.stamp = h.stamp; this.burnt = burnt; this.draw(); } const now = performance.now(); if (now - (this.t || 0) > 120) { this.t = now; for (const f of this.up) f(); }
    for (const [w, f, line] of this.flows) { const v = this.e.views.get(w.id), on = this.e.flowOn && !w.open && Math.abs(w.i) > 5e-4; if (f.on !== on) { f.on = on; f.style.display = on ? '' : 'none'; } if (on && v) f.setAttribute('stroke-dashoffset', (-v.phase / 0.055) * 30); const c = hex(COLORS[w.color][1]); if (line.c !== c) { line.c = c; line.setAttribute('stroke', c); } }
  }
}
export function planTab(d) {
  const e = d.e, p = new Plan(e); p.onPick = (id) => { if (d.app.items.has(id)) d.app.select(id); }; d.anim = () => p.frame(); p.frame();
  return [el('div', { className: 'planbox' }, p.svg), el('div', { className: 'stack gap' }, d.button('Show it full size', () => bigPlan(d))), el('p', { className: 'hint', textContent: 'Every wire on the board is one line here, in the same colour. The dots move the way the current does, from plus to minus. Tap a part or a line to select it.' }), d.control({ type: 'toggle', label: 'Show the current flowing', get: () => e.flowOn, set: (v) => { e.flowOn = v; } })];
}
function bigPlan(d) {
  const dlg = document.getElementById('plan'), p = new Plan(d.e), box = document.getElementById('plan-body'); p.onPick = (id) => { if (d.app.items.has(id)) { dlg.close(); d.app.select(id); } }; box.replaceChildren(p.svg); const tick = () => { if (!dlg.open) { box.replaceChildren(); return; } p.frame(); requestAnimationFrame(tick); }; d.ui.open(dlg); tick();
  if (box.scrollWidth > box.clientWidth) box.scrollLeft = 0;
}
