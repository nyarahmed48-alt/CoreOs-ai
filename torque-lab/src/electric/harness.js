// The wiring board as a circuit: components with terminals, wires between them that have real resistance and
// real heat, and a multimeter that is itself part of the circuit it measures. No three.js, so it can be tested.
import { Circuit, Battery, Switch, Fuse, Breaker, Relay, Lamp, Heater, Motor, Resistor, LED, Diode, Capacitor, Thermistor, Source, GND } from './circuit.js';
const { PI, max, min, abs, sqrt } = Math, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Copper cross-section, current it can carry all day with its insulation safe, and outer radius
export const GAUGES = [{ mm: 0.5, max: 9, r: 0.0018 }, { mm: 1.5, max: 18, r: 0.0024 }, { mm: 2.5, max: 26, r: 0.0029 }, { mm: 6, max: 45, r: 0.0039 }];
export const COLORS = [['Red', 0xc4271c], ['Black', 0x1b1d20], ['Blue', 0x1f55b5], ['Yellow', 0xe3b51a], ['Green', 0x2a8a45], ['Brown', 0x74431f], ['White', 0xe6e8e6]];
const SMOKE = 393, CHAR = 470, MELT = 1357, AIR = 293; // K

// Board layout in metres from the centre. The terminals are listed with what they are and which way a wire leaves them.
const two = (y, a = 'top', b = 'bottom') => [['1', a, 0, y, 1], ['2', b, 0, -y, -1]];
export const COMPS = {
  BAT: { name: 'Battery, 12 V', at: [-0.655, -0.08], box: [0.115, 0.100, 0.115], pins: [['+', 'plus', -0.060, 0.118, 1], ['-', 'minus', 0.060, 0.118, 1]] },
  P: { name: 'Positive busbar', at: [0, 0.465], box: [0.38, 0.010, 0.012], bus: true, pins: [1, 2, 3, 4, 5, 6].map((n) => [String(n), `stud ${n}`, -0.40 + n * 0.115, 0, -1]) },
  N: { name: 'Negative busbar', at: [0, -0.455], box: [0.38, 0.010, 0.012], bus: true, pins: [1, 2, 3, 4, 5, 6].map((n) => [String(n), `stud ${n}`, -0.40 + n * 0.115, 0, 1]) },
  F1: { name: 'Fuse 1', at: [-0.40, 0.29], box: [0.026, 0.044, 0.030], pins: two(0.064) },
  F2: { name: 'Fuse 2', at: [-0.285, 0.29], box: [0.026, 0.044, 0.030], pins: two(0.064) },
  CB: { name: 'Circuit breaker, 15 A', at: [-0.165, 0.29], box: [0.024, 0.050, 0.052], pins: two(0.070) },
  S1: { name: 'Switch 1', at: [-0.045, 0.29], box: [0.026, 0.040, 0.026], pins: two(0.060) },
  S2: { name: 'Switch 2', at: [0.070, 0.29], box: [0.026, 0.040, 0.026], pins: two(0.060) },
  TS: { name: 'Temperature switch', at: [0.190, 0.29], box: [0.030, 0.040, 0.034], pins: two(0.060) },
  K1: { name: 'Relay', at: [0.390, 0.29], box: [0.082, 0.046, 0.056], pins: [['86', '86, coil', -0.062, 0.066, 1], ['30', '30, common', 0.045, 0.066, 1], ['85', '85, coil', -0.062, -0.066, -1], ['87', '87, closes', 0.012, -0.066, -1], ['87a', '87a, opens', 0.068, -0.066, -1]] },
  B1: { name: 'Heat sensor', at: [0.585, 0.29], box: [0.022, 0.030, 0.016], pins: two(0.050) },
  H1: { name: 'Headlamp 1', at: [-0.390, 0.035], box: [0.062, 0.062, 0.070], pins: two(0.082) },
  H2: { name: 'Headlamp 2', at: [-0.230, 0.035], box: [0.062, 0.062, 0.070], pins: two(0.082) },
  H3: { name: 'Warning lamp', at: [-0.095, 0.035], box: [0.020, 0.024, 0.040], pins: two(0.048) },
  E1: { name: 'Heater, 240 W', at: [0.065, 0.035], box: [0.080, 0.056, 0.040], pins: two(0.080) },
  M1: { name: 'Cooling fan', at: [0.265, 0.035], box: [0.080, 0.080, 0.060], pins: two(0.102, 'plus', 'minus') },
  R1: { name: 'Resistor, adjustable', at: [-0.390, -0.235], box: [0.016, 0.040, 0.026], pins: two(0.062) },
  D1: { name: 'LED', at: [-0.275, -0.235], box: [0.014, 0.016, 0.026], pins: two(0.044, 'anode, plus', 'cathode, minus') },
  V1: { name: 'Diode', at: [-0.160, -0.235], box: [0.012, 0.028, 0.020], pins: two(0.052, 'anode', 'cathode, striped end') },
  C1: { name: 'Capacitor', at: [-0.040, -0.235], box: [0.026, 0.030, 0.066], pins: two(0.056, 'plus', 'minus') },
};
export const TERMS = {}; for (const [c, d] of Object.entries(COMPS)) for (const [p, label, x, y, dir] of d.pins) TERMS[`${c}.${p}`] = { id: `${c}.${p}`, c, p, label, x: d.at[0] + x, y: d.at[1] + y, z: c === 'BAT' ? 0.085 : d.bus ? 0.022 : 0.020, dir };
export const termName = (t) => `${COMPS[TERMS[t].c].name.replace(/, (12 V|15 A|240 W|adjustable)$/, '')} ${TERMS[t].label.split(',')[0]}`;
const node = (t) => (t === 'BAT.-' ? GND : t.startsWith('P.') ? 'P' : t.startsWith('N.') ? 'N' : t);

// A length of copper in PVC: warmed by its own current, cooled by the air around it and, when very hot, by glowing.
export class Wire extends Resistor {
  constructor(o) { super({ T: AIR, char: 0, burnt: false, fault: null, rate: 1, ...o }); this.dT = 0; }
  get g() { return GAUGES[this.gauge]; }
  get r() { return ((0.0172 * this.len) / this.g.mm) * (1 + 0.0039 * (this.T - AIR)) + (this.fault === 'joint' ? 6 : 0); }
  get open() { return this.burnt || this.fault === 'broken'; }
  law() { this.G = this.open ? 1e-9 : 1 / max(1e-4, this.r); this.J = 0; }
  after(h) {
    const L = this.len, A = this.g.mm, heat = this.fault === 'joint' ? this.i ** 2 * (this.r - 6) : this.p, k = L * (0.07 + 0.043 * (sqrt(A) - 0.707)), area = 2 * PI * this.g.r * L, C = L * (3.45 * A + 2 + 1.6 * A);
    const out = k * (this.T - AIR) + 5.1e-8 * area * (this.T ** 4 - AIR ** 4) - 5.1e-8 * area * 4 * AIR ** 3 * (this.T - AIR) * 0.9;
    // Once the insulation has burned away, bare copper this thin sheds far less heat
    this.T = clamp(this.T + ((heat - out * (1 - 0.6 * this.char)) * h * this.rate) / C, AIR, 1500); if (this.T > CHAR) this.char = min(1, this.char + ((this.T - CHAR) / 300) * h * this.rate);
    if (this.T > MELT && !this.burnt) { this.burnt = true; this.onFail?.(this); }
  }
  get smoke() { return clamp((this.T - SMOKE) / 90, 0, 1) * (1 - 0.6 * this.char); }
}
// The adjustable resistor is wirewound and rated 5 W. It takes more for a while, then burns out.
class Wirewound extends Resistor {
  law() { this.G = this.blown ? 1e-9 : 1 / this.r; this.J = 0; }
  after(h) { this.heat += (abs(this.p) / 5 - this.heat) * min(1, h / 12); if (this.heat > 2.2 && !this.blown) { this.blown = true; this.onFail?.(this); } }
}
class Electrolytic extends Capacitor { // conducts and gasses when connected backwards
  law(h) { if (this.blown) { this.G = 1e-9; this.J = 0; return; } super.law(h); }
  after(h) { this.back = this.v < -1.2 ? this.back + h : max(0, this.back - h); if (this.back > 1.2 && !this.blown) { this.blown = true; this.onFail?.(this); } }
}

export const MODES = { off: 'Off', V: 'Volts', A: 'Amps', R: 'Ohms', C: 'Continuity' };
export class Meter {
  constructor(H) { this.H = H; this.mode = 'V'; this.red = this.black = null; this.shown = 0; this.t = 0; this.fuse = new Fuse({ amps: 10, a: 'mm', b: 'mm2', onFail: () => H.say('The fuse inside the multimeter has blown. On Amps it is almost a plain wire, so it must sit in line with a load, never straight across a supply.') }); this.parts = []; }
  set(mode, red = this.red, black = this.black) {
    for (const p of this.parts) this.H.c.remove(p); this.parts = []; this.mode = mode; this.red = red; this.black = black; this.v = this.i = 0; this.t = 1;
    if (!red || !black || mode === 'off') return; const a = node(red), b = node(black), add = (p) => { this.parts.push(this.H.c.add(p)); return p; };
    if (mode === 'V') this.m = add(new Resistor({ a, b, r: 1e7 })); if (mode === 'A') { this.fuse.a = a; this.fuse.b = 'mm'; add(this.fuse); this.m = add(new Resistor({ a: 'mm', b, r: 0.01 })); } if (mode === 'R' || mode === 'C') this.m = add(new Source({ a, b, e: 1.5, r: 1500 }));
  }
  get joined() { return !!(this.red && this.black); }
  step(h) {
    if (!this.parts.length) { this.v = this.i = 0; return; } const k = min(1, h / 0.05); this.v += (this.m.v - this.v) * k; this.i += (this.m.i - this.i) * k;
    if (h && (this.t += h) > 0.2) { this.t = 0; this.hold = [this.v, this.i]; }
  }
  // What the display says: [figure, unit, remark]
  read() {
    const m = this.mode; if (m === 'off') return ['', '', 'Switched off']; const [v, i] = this.hold && this.parts.length ? this.hold : [0, 0];
    if (m === 'V') return [abs(v) < 0.0005 ? '0.00' : v.toFixed(2), 'V', this.joined ? (v < -0.05 ? 'Probes are the other way round' : '') : 'Touch both probes to something'];
    if (m === 'A') return [this.fuse.blown ? '0.00' : abs(i) < 0.0005 ? '0.00' : i.toFixed(abs(i) < 0.1 ? 3 : 2), 'A', this.fuse.blown ? 'Meter fuse blown' : this.joined ? '' : 'Put the meter in line with the load'];
    if (!this.joined) return ['OL', 'Ω', 'Touch both probes to something']; const cur = -i, r = cur > 0 ? v / cur : -1;
    if (v < -0.02 || v > 1.52 || cur < -1e-6) return ['Error', '', 'Voltage present. Switch the circuit off first'];
    const t = r > 2e7 || cur < 2e-8 ? ['OL', 'Ω'] : r >= 1e6 ? [(r / 1e6).toFixed(2), 'MΩ'] : r >= 1000 ? [(r / 1000).toFixed(2), 'kΩ'] : [r < 100 ? max(0, r).toFixed(1) : String(Math.round(r)), 'Ω'];
    return [...t, m === 'C' ? (r < 30 ? 'Continuous' : 'No connection') : t[0] === 'OL' ? 'No path: open circuit' : ''];
  }
  get beeping() { return this.mode === 'C' && this.read()[2] === 'Continuous'; }
}

const RED = 0, BLK = 1, BLU = 2, YEL = 3, GRN = 4;
export const CIRCUITS = [
  { name: 'One lamp', tell: 'A complete loop: battery, fuse, switch, lamp, and back. Turn on Switch 1.', fuse: 10, w: [['BAT.+', 'F1.1', RED, 1], ['F1.2', 'S1.1', RED, 1], ['S1.2', 'H1.1', YEL, 1], ['H1.2', 'BAT.-', BLK, 1]] },
  { name: 'Series and parallel', tell: 'Switch 1 feeds two lamps in a row, which share the voltage. Switch 2 feeds the fan side by side with them, at full voltage.', fuse: 20, w: [['BAT.+', 'F1.1', RED, 2], ['F1.2', 'P.1', RED, 2], ['P.3', 'S1.1', RED, 1], ['S1.2', 'H1.1', YEL, 1], ['H1.2', 'H2.1', YEL, 1], ['H2.2', 'N.2', BLK, 1], ['P.5', 'S2.1', RED, 1], ['S2.2', 'M1.1', BLU, 1], ['M1.2', 'N.5', BLK, 1], ['N.1', 'BAT.-', BLK, 2]] },
  { name: 'Headlamps on a relay', tell: 'Switch 1 carries only the small coil current. The relay switches the heavy current for both lamps.', fuse: 20, w: [['BAT.+', 'F1.1', RED, 2], ['F1.2', 'P.1', RED, 2], ['P.3', 'S1.1', RED, 0], ['S1.2', 'K1.86', BLU, 0], ['K1.85', 'N.5', BLK, 0], ['P.6', 'K1.30', RED, 2], ['K1.87', 'H2.1', YEL, 1], ['H2.1', 'H1.1', YEL, 1], ['H1.2', 'N.1', BLK, 1], ['H2.2', 'N.2', BLK, 1], ['N.1', 'BAT.-', BLK, 2]] },
  { name: 'Automatic cooling fan', tell: 'Warm the temperature switch past 90 °C. It pulls the relay in, the relay runs the fan, and the warning lamp lights.', fuse: 20, w: [['BAT.+', 'F1.1', RED, 2], ['F1.2', 'P.1', RED, 2], ['P.5', 'TS.1', RED, 0], ['TS.2', 'K1.86', BLU, 0], ['K1.85', 'N.6', BLK, 0], ['P.6', 'K1.30', RED, 2], ['K1.87', 'M1.1', YEL, 1], ['M1.2', 'N.5', BLK, 1], ['M1.1', 'H3.1', GRN, 0], ['H3.2', 'N.3', BLK, 0], ['N.1', 'BAT.-', BLK, 2]] },
  { name: 'LED and resistor', tell: 'The resistor holds the current to what the LED can take. Lower it and watch the current climb.', fuse: 5, w: [['BAT.+', 'F1.1', RED, 0], ['F1.2', 'S1.1', RED, 0], ['S1.2', 'R1.1', YEL, 0], ['R1.2', 'D1.1', YEL, 0], ['D1.2', 'BAT.-', BLK, 0]] },
  { name: 'Too thin a wire', tell: 'A 20 A heater on 0.5 mm² wire, which is good for 9 A. Turn on Switch 1 and watch the wires. Then make them thicker.', fuse: 30, w: [['BAT.+', 'F1.1', RED, 0], ['F1.2', 'S1.1', RED, 0], ['S1.2', 'E1.1', RED, 0], ['E1.2', 'BAT.-', BLK, 0]] },
  { name: 'Short circuit', tell: 'Switch 1 joins plus straight to minus. The fuse has to save the wiring.', fuse: 10, w: [['BAT.+', 'F1.1', RED, 2], ['F1.2', 'S1.1', RED, 2], ['S1.2', 'BAT.-', BLK, 2]] },
];

export class Harness {
  constructor() {
    const c = (this.c = new Circuit()), add = (C, a, b, o) => c.add(new C({ a: node(a), b: node(b), ...o })), q = (this.q = {}), bad = (t) => (p) => { this.say(t); this.onBurst?.(p.key, p); }; this.wires = []; this.n = 0; this.rate = 1; this.onNotice = null; this.past = []; this.future = [];
    q.BAT = add(Battery, 'BAT.+', 'BAT.-', { ah: 45, r: 0.010, soc: 0.9 });
    for (const f of ['F1', 'F2']) q[f] = add(Fuse, f + '.1', f + '.2', { amps: 10, key: f, onFail: (p) => { this.say(`${COMPS[f].name} has blown. Its ${p.amps} A wire melted before the cables could.`); this.onBurst?.(f, p); } });
    q.CB = add(Breaker, 'CB.1', 'CB.2', { amps: 15, key: 'CB', onFail: (p) => { this.say(p.why === 'magnetic' ? 'The breaker snapped open: a short circuit.' : 'The breaker tripped: too much current for too long.'); this.onBurst?.('CB', p); } });
    for (const s of ['S1', 'S2', 'TS']) q[s] = add(Switch, s + '.1', s + '.2', { on: false, r: 0.004 }); this.temp = 20;
    q.no = add(Switch, 'K1.30', 'K1.87', { on: false, r: 0.004 }); q.nc = add(Switch, 'K1.30', 'K1.87a', { on: true, closed: true, r: 0.004 }); q.K1 = add(Relay, 'K1.86', 'K1.85', { r: 90, l: 0.2, pull: 0.085, drop: 0.032, contacts: [q.no, q.nc] });
    for (const h of ['H1', 'H2']) q[h] = add(Lamp, h + '.1', h + '.2', { volts: 12, watts: 55, slow: 1.6, key: h, onFail: bad('A headlamp has burned out.') }); q.H3 = add(Lamp, 'H3.1', 'H3.2', { volts: 12, watts: 2, slow: 2, key: 'H3', onFail: bad('The warning lamp has burned out.') });
    q.E1 = add(Heater, 'E1.1', 'E1.2', { volts: 12, watts: 240 }); q.M1 = add(Motor, 'M1.1', 'M1.2', { r: 0.35, l: 0.0006, k: 0.036, fan: 5.2e-6, mass: 4e-4, drag: 0.006 });
    q.R1 = add(Wirewound, 'R1.1', 'R1.2', { r: 680, heat: 0, blown: false, key: 'R1', onFail: bad('The resistor has burned out. It turned more power into heat than its 5 W body can shed.') });
    q.D1 = add(LED, 'D1.1', 'D1.2', { key: 'D1', onFail: bad('The LED has burned out. It needs a resistor in line to hold the current back.') }); q.V1 = add(Diode, 'V1.1', 'V1.2', { max: 6, key: 'V1', onFail: bad('The diode has burned out: more current than its 6 A.') });
    q.C1 = add(Electrolytic, 'C1.1', 'C1.2', { c: 0.01, back: 0, blown: false, key: 'C1', onFail: bad('The capacitor has burst. This kind must never be connected backwards.') }); q.B1 = add(Thermistor, 'B1.1', 'B1.2', {}); this.meter = new Meter(this);
  }
  say(t) { this.onNotice?.(t); }

  // --- wires ---
  why(a, b) { if (!TERMS[a] || !TERMS[b]) return 'There is nothing there to connect to.'; if (a === b) return 'Both ends are on the same terminal.'; if (TERMS[a].c === TERMS[b].c && COMPS[TERMS[a].c].bus) return 'The busbar already joins those studs.'; if (this.wires.some((w) => (w.from === a && w.to === b) || (w.from === b && w.to === a))) return 'Those two are already joined by a wire.'; if (this.wires.length >= 60) return 'The board is full. Take a wire off first.'; return null; }
  put(a, b, color, gauge) {
    const A = TERMS[a], B = TERMS[b], w = new Wire({ a: node(a), b: node(b), from: a, to: b, color, gauge, id: 'w-' + ++this.n, len: Math.hypot(A.x - B.x, A.y - B.y, A.z - B.z) * 1.10 + 0.05 });
    w.onFail = () => { this.say(`The wire from ${termName(a)} to ${termName(b)} has melted through.`); this.onBurst?.(w.id, w); }; this.wires.push(this.c.add(w)); this.stamp = (this.stamp || 0) + 1; this.onPut?.(w); return w;
  }
  drop(w) { this.wires = this.wires.filter((q) => q !== w); this.c.remove(w); this.stamp = (this.stamp || 0) + 1; this.onDrop?.(w); }
  // The same, but remembered, so it can be undone
  list() { return this.wires.map((w) => [w.from, w.to, w.color, w.gauge, w.burnt ? 1 : 0, w.fault || 0]); }
  mark() { this.past.push(this.list()); if (this.past.length > 60) this.past.shift(); this.future = []; }
  join(a, b, color, gauge) { const no = this.why(a, b); if (no) { this.say(no); return null; } this.mark(); return this.put(a, b, color, gauge); }
  cutOff(w) { const had = this.faulty; this.mark(); this.drop(w); this.solved(had); }
  // A new length of cable in the same place. Dragging the thickness slider counts as one change, not many.
  regauge(w, gauge) { const had = this.faulty; if (this.last !== w || this.past.length !== this.lastN) this.mark(); this.last = w; this.lastN = this.past.length; Object.assign(w, { gauge, T: AIR, char: 0, burnt: false, fault: null, over: 0, told: false }); this.stamp++; this.onPut?.(w, true); this.solved(had); return w; }
  setWires(list) { for (const w of [...this.wires]) this.drop(w); for (const [a, b, c, g, burnt, fault] of list) { const w = this.put(a, b, c, g); w.burnt = !!burnt; if (burnt) w.char = 1; w.fault = fault || null; } }
  undo() { const l = this.past.pop(); if (!l) return false; this.future.push(this.list()); this.setWires(l); return true; }
  redo() { const l = this.future.pop(); if (!l) return false; this.past.push(this.list()); this.setWires(l); return true; }
  clear() { this.mark(); this.setWires([]); }
  load(i) { const k = CIRCUITS[i], q = this.q; this.mark(); this.renew(); this.setWires(k.w); q.F1.amps = k.fuse; for (const s of ['S1', 'S2']) q[s].on = false; this.temp = 20; q.TS.on = false; q.R1.r = 680; this.hidden = false; this.meter.set(this.meter.mode, null, null); }

  // --- fault finding ---
  get faulty() { return this.hidden && (this.wires.some((w) => w.fault) || this.badPart); }
  hide(rnd = Math.random) {
    if (this.wires.length < 3) return 'Wire up a circuit first, or load one from the list.'; if (this.wires.some((w) => w.fault) || this.badPart) return 'There is already a fault to find.';
    this.meter.set(this.meter.mode, null, null); const used = (k) => this.wires.some((w) => w.from.startsWith(k + '.') || w.to.startsWith(k + '.')), parts = ['F1', 'F2', 'H1', 'H2', 'H3', 'D1'].filter((k) => used(k) && !this.q[k].blown), n = rnd();
    if (n < 0.3 && parts.length) { this.badPart = parts[Math.floor(rnd() * parts.length)]; this.q[this.badPart].blown = true; this.q[this.badPart].quiet = true; } else { const w = this.wires[Math.floor(rnd() * this.wires.length)]; w.fault = n < 0.75 ? 'broken' : 'joint'; }
    this.hidden = true; return null;
  }
  solved(had) { if (had && !this.faulty) { this.hidden = false; this.say('That was the fault. Well found.'); } }
  replace(k) { const had = this.faulty, p = this.q[k]; p.blown = false; p.quiet = false; p.heat = 0; if ('back' in p) p.back = 0; if (p instanceof Lamp) p.T = AIR; if (this.badPart === k) this.badPart = null; this.solved(had); }
  renew() { for (const k in this.q) if ('blown' in this.q[k]) { this.q[k].blown = false; this.q[k].quiet = false; this.q[k].heat = 0; if ('back' in this.q[k]) this.q[k].back = 0; if (this.q[k] instanceof Lamp) this.q[k].T = AIR; } this.badPart = null; this.q.CB.on = true; this.q.CB.heat = 0; this.q.C1.v = 0; this.q.M1.w = 0; this.meter.fuse.blown = false; this.meter.fuse.heat = 0; this.q.BAT.soc = 0.9; }
  mend() { const had = this.faulty; this.renew(); const l = this.list().map((w) => [w[0], w[1], w[2], w[3], 0, 0]); this.setWires(l); this.hidden = false; void had; }
  reset() { this.setWires([]); this.renew(); this.past = []; this.future = []; this.hidden = false; this.temp = 20; this.rate = 1; const q = this.q; q.S1.on = q.S2.on = q.TS.on = q.K1.on = q.no.on = false; q.nc.on = true; q.F1.amps = q.F2.amps = 10; q.R1.r = 680; q.B1.T = 298; this.meter.set('V', null, null); this.c.V.fill(0); }

  // --- time ---
  get amps() { return -this.q.BAT.i; }
  get hottest() { return this.wires.reduce((m, w) => (w.T > (m?.T || 0) ? w : m), null); }
  // Nothing is moving, warming or flowing
  get idle() { return !this.wires.length ? !this.meter.parts.length && this.q.M1.w === 0 : false; }
  step(dt) {
    if (this.idle) return; const q = this.q; if (q.TS.on ? this.temp < 80 : this.temp >= 90) q.TS.on = !q.TS.on;
    for (const w of this.wires) w.rate = this.rate; const n = Math.ceil(dt / 1.05e-3); for (let i = 0; i < n; i++) { this.c.step(dt / n); this.meter.step(dt / n); }
    for (const w of this.wires) { const over = abs(w.i) > w.g.max * 1.05 && !w.open; w.over = over ? (w.over || 0) + dt : 0; if (w.over > 1.2 && !w.told) { w.told = true; this.say(`${Math.round(abs(w.i))} A in a ${w.g.mm} mm² wire made for ${w.g.max} A. It is heating up.`); } }
  }
  volts(t) { return this.c.volts(node(t)); }
  // Every node: Kirchhoff's current law, for the tests
  imbalance() { return this.c.imbalance(); }

  // --- saving ---
  state() { const q = this.q, r = (v) => +v.toFixed(3); return { w: this.list(), on: ['S1', 'S2', 'CB'].map((k) => (q[k].on ? 1 : 0)), amps: [q.F1.amps, q.F2.amps], r: q.R1.r, t: [this.temp, Math.round(q.B1.T)], blown: Object.keys(q).filter((k) => q[k].blown), bad: this.badPart || 0, hidden: this.hidden ? 1 : 0, soc: r(q.BAT.soc), m: [this.meter.mode, this.meter.red, this.meter.black], rate: this.rate }; }
  restore(d) {
    this.reset(); if (!d || typeof d !== 'object') return; const q = this.q, arr = (x) => (Array.isArray(x) ? x : []), num = (v, a, b, e) => (Number.isFinite(v) ? clamp(v, a, b) : e), int = (v, n) => Number.isInteger(v) && v >= 0 && v < n;
    this.setWires(arr(d.w).filter((w) => Array.isArray(w) && TERMS[w[0]] && TERMS[w[1]] && w[0] !== w[1] && int(w[2], COLORS.length) && int(w[3], GAUGES.length)).slice(0, 60).map((w) => [w[0], w[1], w[2], w[3], w[4] ? 1 : 0, ['broken', 'joint'].includes(w[5]) ? w[5] : 0]));
    q.S1.on = !!arr(d.on)[0]; q.S2.on = !!arr(d.on)[1]; q.CB.on = arr(d.on)[2] !== 0; [q.F1.amps, q.F2.amps] = [0, 1].map((i) => ([5, 10, 20, 30].includes(arr(d.amps)[i]) ? d.amps[i] : 10)); q.R1.r = num(d.r, 10, 1500, 680); this.temp = num(arr(d.t)[0], 0, 130, 20); q.B1.T = num(arr(d.t)[1], 273, 393, 298);
    for (const k of arr(d.blown)) if (typeof k === 'string' && q[k] && 'blown' in q[k]) q[k].blown = true; this.badPart = typeof d.bad === 'string' && q[d.bad]?.blown ? d.bad : null; if (this.badPart) q[this.badPart].quiet = true; this.hidden = d.hidden === 1; q.BAT.soc = num(d.soc, 0, 1, 0.9); this.rate = d.rate === 10 ? 10 : 1;
    const m = arr(d.m); this.meter.set(m[0] in MODES ? m[0] : 'V', TERMS[m[1]] ? m[1] : null, TERMS[m[2]] ? m[2] : null);
  }
}

