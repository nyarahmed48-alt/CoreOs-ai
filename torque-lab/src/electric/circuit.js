// Circuit solver. Every node obeys Kirchhoff's current law and every component obeys its own law
// (Ohm's law for a resistor), and all of them are solved together at each small step of time.
// Each two-terminal part is reduced to i = G (va - vb) + J for the step; Newton's method repeats
// the solve for parts that are not straight lines, such as diodes. No three.js, so it runs in tests.
const { abs, exp, log, max, min, sqrt, sign, pow } = Math;
export const GND = 'gnd';
const LEAK = 1e-9, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// --- components ------------------------------------------------------------------------------
// Each has a and b (node names), v and i (volts across, amps from a to b through the part), and:
//   law(h)       sets G and J for the coming step
//   bend(v)      non-linear parts only: sets G and J around v, returns true when that was close enough
//   after(h)     what the current does to the part: heat, charge, motion, failure
class Part { constructor(o) { Object.assign(this, { v: 0, i: 0, G: LEAK, J: 0 }, o); } law() {} after() {} get p() { return this.v * this.i; } }

export class Resistor extends Part { law() { this.G = 1 / max(1e-4, this.r); this.J = 0; } }
// Any source is an EMF behind its own internal resistance, as real ones are.
export class Source extends Part { law() { this.G = 1 / max(1e-4, this.r); this.J = -this.G * this.e; } }
export class Battery extends Part { // lead-acid, 12 V nominal
  constructor(o) { super({ ah: 7, soc: 1, r: 0.03, ...o }); }
  get e() { return this.soc <= 0 ? 0 : (this.volts || 12) / 12 * (11.4 + 1.35 * this.soc - 1.4 * exp(-this.soc * 40)); }
  law() { this.G = 1 / (this.r * (1 + 2 * (1 - this.soc))); this.J = -this.G * this.e; }
  after(h) { this.soc = clamp(this.soc + (this.i * h) / (this.ah * 3600), 0, 1); }   // current into the + terminal charges it
}
export class Switch extends Part { law() { this.G = this.on && !this.gone ? 1 / (this.r || 0.004) : LEAK; this.J = 0; } }
export class Capacitor extends Part { law(h) { this.G = this.c / h; this.J = -this.G * this.v; } get q() { return this.c * this.v; } }
// Resistance and inductance in series, with an optional EMF: coils, windings, motors, generators.
export class Coil extends Part { constructor(o) { super({ r: 0, l: 0, e: 0, ...o }); } law(h) { const x = this.l / h; this.G = 1 / (this.r + x); this.J = this.G * (x * this.i - this.e); } }

// Diode: exponential law. LEDs are the same with a higher forward voltage.
export class Diode extends Part {
  constructor(o) { super({ is: 1e-9, n: 1.8, rs: 0.02, max: 6, heat: 0, blown: false, vd: 0, ...o }); this.vt = this.n * 0.02585; this.crit = this.vt * log(this.vt / (Math.SQRT2 * this.is)); }
  law() { this.bend(this.v); }
  bend(v) {
    if (this.blown) { this.G = LEAK; this.J = 0; return true; }
    // Solve the junction in series with its bulk resistance, then linearise the pair
    let x = this.vd, k = 0, i = 0, g = 0; if (v < 0.2) x = v; else if (x < 0) x = 0;
    for (; k < 40; k++) { const ex = exp(min(80, x / this.vt)); i = this.is * (ex - 1); g = (this.is * ex) / this.vt + 1e-12; const f = v - x - i * this.rs, d = f / (1 + g * this.rs); let step = d; if (x + d > this.crit && abs(d) > 2 * this.vt) step = sign(d) * this.vt * log(1 + abs(d) / this.vt); x += step; if (abs(step) < 1e-7) break; }
    const was = this.lin; this.vd = x; i = this.is * (exp(min(80, x / this.vt)) - 1); g = (this.is * exp(min(80, x / this.vt))) / this.vt + 1e-12;
    this.G = g / (1 + g * this.rs) + 1e-9; this.J = i - this.G * v; this.lin = v; return was !== undefined && abs(v - was) < 1e-5 + 1e-5 * abs(v);
  }
  after(h) { this.heat += ((max(0, this.i) / this.max) ** 2 - this.heat) * min(1, h / (this.tau || 0.8)); if (this.heat > 1.7 && !this.blown) { this.blown = true; this.onFail?.(this); } }
}
export class LED extends Diode { constructor(o) { super({ is: 1e-18, n: 2.0, rs: 6, max: 0.03, ...o }); } get light() { return this.blown ? 0 : clamp(this.i / 0.015, 0, 2); } }

// Lamp: a filament whose resistance rises with its own temperature. Cold, it draws many times its running current.
export class Lamp extends Part {
  constructor(o) { super({ volts: 12, watts: 10, T: 293, life: 1, blown: false, ...o }); this.hot = 2700; this.R0 = this.volts ** 2 / this.watts / pow(this.hot / 293, 1.2); this.C = this.watts * 4.4e-5 * (this.slow || 1); this.k = this.watts / (this.hot ** 4 - 293 ** 4); }
  get r() { return this.R0 * pow(this.T / 293, 1.2); }
  law() { this.G = this.blown || this.on === false ? LEAK : 1 / this.r; this.J = 0; }   // on: its own switch, if it has one
  after(h) { this.T = clamp(this.T + ((this.p - this.k * (this.T ** 4 - 293 ** 4)) * h) / this.C / (1 + (1600 * this.k * this.T ** 3 * h) / this.C / 1600), 293, 3650); if (this.T > 3250 && !this.blown) { this.blown = true; this.onFail?.(this); } }
  get light() { return this.blown && this.T < 900 ? 0 : pow(this.T / this.hot, 9); }   // share of full brightness
}
// Heating element: nearly constant resistance, slow to warm.
export class Heater extends Part {
  constructor(o) { super({ volts: 230, watts: 1000, T: 293, ...o }); this.R0 = this.volts ** 2 / this.watts; this.C = this.watts * 0.012; this.k = this.watts / (1050 - 293); }
  law() { this.G = this.on === false ? LEAK : 1 / (this.R0 * (1 + 1e-4 * (this.T - 1050))); this.J = 0; }
  after(h) { this.T += ((this.p - this.k * (this.T - 293)) * h) / this.C; }
}

// Fuse: a thin wire that heats with the square of the current and melts.
export class Fuse extends Part {
  constructor(o) { super({ amps: 5, heat: 0, blown: false, tau: 1.4, ...o }); }
  law() { this.G = this.blown ? LEAK : 1 / (0.12 / this.amps); this.J = 0; }
  after(h) { if (this.blown) { this.heat *= 1 - min(1, h); return; } this.heat += ((this.i / this.amps) ** 2 - this.heat) * (h / this.tau); if (this.heat > 2.4) { this.blown = true; this.onFail?.(this); } }
}
// Circuit breaker: a bimetal strip that bends as it heats, and a magnet that snaps it open on a short circuit.
export class Breaker extends Part {
  constructor(o) { super({ amps: 10, heat: 0, on: true, tau: 45, magnet: 7, over: 0, ...o }); }
  law() { this.G = this.on && !this.gone ? 1 / 0.01 : LEAK; this.J = 0; }
  after(h) {
    const k = this.i / this.amps; this.heat += ((this.on ? k * k : 0) - this.heat) * ((h * (this.speed || 1)) / this.tau);
    this.over = abs(k) > this.magnet * Math.SQRT2 ? this.over + h : 0;
    if (this.on && (this.heat > 1.75 || this.over > 0.0005)) { this.on = false; this.why = this.over > 0 ? 'magnetic' : 'thermal'; this.onFail?.(this); }
  }
  reset() { if (this.heat > 1.1) return false; this.on = true; this.over = 0; return true; }
}
// Relay: a coil pulls an arm once its current is high enough, and lets go at a lower one. Contacts are switches.
export class Relay extends Coil {
  constructor(o) { super({ r: 80, l: 0.12, pull: 0.105, drop: 0.045, on: false, lag: 0, contacts: [], ...o }); }
  after(h) {
    const want = this.on ? abs(this.i) > this.drop : abs(this.i) > this.pull; this.lag = want === this.on ? 0 : this.lag + h;
    if (this.lag > 0.006) { this.on = want; this.lag = 0; this.onMove?.(this.on); }
    for (const c of this.contacts) c.on = c.closed ? !this.on : this.on;
  }
}

// Permanent-magnet DC motor: the faster it spins, the more voltage it makes against the supply.
export class Motor extends Coil {
  constructor(o) { super({ r: 1.6, l: 0.002, k: 0.045, w: 0, mass: 2.5e-5, drag: 0.004, fan: 1.5e-7, load: 0, turn: 0, T: 293, ...o }); }
  law(h) { this.e = this.k * this.w; super.law(h); }
  after(h) {
    const push = this.k * this.i - sign(this.w) * this.fan * this.w ** 2, hold = this.drag + this.load, w = this.w + (push / this.mass) * h, d = (hold / this.mass) * h;
    this.w = this.stuck ? 0 : abs(w) <= d ? 0 : w - sign(w) * d; this.turn += this.w * h; this.T += ((this.i ** 2 * this.r - 0.12 * (this.T - 293)) * h) / 14;
  }
  get rpm() { return (this.w * 30) / Math.PI; }
}
// Induction motor for AC mains: stator winding, magnetising branch, and a rotor whose resistance looks
// large when it keeps up with the field and small when it stands still, which is why it gulps current to start.
export function inductionMotor(c, name, a, b, o) {
  const S = { w: 0, J: 0.004, load: 1.1, poles: 2, r1: 4, l1: 0.018, lm: 0.42, r2: 4.2, l2: 0.018, hz: 50, turn: 0, on: true, ...o }, m = `${a}~${name}`;
  S.stator = c.add(new Coil({ a, b: m, r: S.r1, l: S.l1 })); S.mag = c.add(new Coil({ a: m, b, r: 1.5, l: S.lm })); S.rotor = c.add(new Coil({ a: m, b, r: S.r2, l: S.l2 }));
  c.extras.push({ before: () => { S.w0 = (4 * Math.PI * S.hz) / S.poles; S.slip = clamp(1 - S.w / S.w0, -1, 1); S.rotor.r = S.r2 / (abs(S.slip) < 0.004 ? 0.004 : abs(S.slip)); },
    after: (h) => { const T = S.slip >= 0 ? (S.rotor.i ** 2 * S.rotor.r) / S.w0 : -(S.rotor.i ** 2 * S.rotor.r) / S.w0, hold = 0.12 + S.load * (S.w / 300) ** 2; S.torque = T; const w = S.w + ((T - (S.w > 0 ? hold : 0)) / S.J) * h; S.w = max(0, w); S.turn += S.w * h; } });
  S.get = () => S.stator.i; return S;
}

// --- sensors: parts whose resistance follows something in the world --------------------------------
export class Thermistor extends Part { constructor(o) { super({ r25: 10000, beta: 3950, T: 298, ...o }); } get r() { return this.r25 * exp(this.beta * (1 / this.T - 1 / 298.15)); } law() { this.G = 1 / this.r; this.J = 0; } }
export class LightSensor extends Part { constructor(o) { super({ lux: 300, ...o }); } get r() { return clamp(5e5 * pow(max(0.1, this.lux), -0.85), 150, 2e6); } law() { this.G = 1 / this.r; this.J = 0; } }
// Transistor used as a switch: a small base current lets a hundred times as much through from collector to emitter.
export function transistor(c, base, col, em, beta = 120) {
  const j = c.add(new Diode({ a: base, b: em, is: 1e-14, n: 1.0, rs: 1, max: 0.2 })), q = c.add(new Transistor({ a: col, b: em, junction: j, beta })); return q;
}
class Transistor extends Part {
  law() { this.bend(this.v); }
  bend(v) { // collector current follows the base until the collector is pulled down to about 0.15 V
    const ic = this.beta * max(0, this.junction.i), x = v / 0.12, t = Math.tanh(x), g = (ic * (1 - t * t)) / 0.12 + 1e-9, i = ic * t + 1e-9 * v, was = this.lin, wi = this.ic; this.ic = ic; this.G = g; this.J = i - g * v; this.lin = v;
    return was !== undefined && abs(v - was) < 1e-4 + 1e-4 * abs(v) && abs(ic - wi) < 1e-6 + 1e-3 * ic;
  }
}

// --- the solver ---------------------------------------------------------------------------------
export class Circuit {
  constructor() { this.parts = []; this.names = new Map(); this.extras = []; this.V = new Float64Array(0); this.t = 0; this.rounds = 0; }
  add(p) { this.parts.push(p); this.stale = true; return p; }
  remove(p) { this.parts = this.parts.filter((q) => q !== p); this.stale = true; }
  node(name) { if (name === GND) return -1; if (!this.names.has(name)) this.names.set(name, this.names.size); return this.names.get(name); }
  wire() {
    const old = this.V, was = this.names; this.names = new Map(); for (const p of this.parts) { p.na = this.node(p.a); p.nb = this.node(p.b); }
    const n = (this.n = this.names.size); this.A = new Float64Array(n * n); this.B = new Float64Array(n); this.V = new Float64Array(n); for (const [k, i] of this.names) if (was.has(k)) this.V[i] = old[was.get(k)] || 0;
    this.curved = this.parts.filter((p) => p.bend); this.stale = false;
  }
  volts(a, b = GND) { const v = (k) => (k === GND || !this.names.has(k) ? 0 : this.V[this.names.get(k)]); return v(a) - v(b); }
  // Gathers every part into G V = I and solves by elimination. The matrix is symmetric and dominated by its
  // diagonal except where a transistor bends, so no reordering is needed.
  solve() {
    const { n, A, B, V } = this; A.fill(0); B.fill(0); for (let i = 0; i < n; i++) A[i * n + i] = LEAK;
    for (const p of this.parts) { const a = p.na, b = p.nb, G = p.G, J = p.J; if (a >= 0) { A[a * n + a] += G; B[a] -= J; if (b >= 0) A[a * n + b] -= G; } if (b >= 0) { A[b * n + b] += G; B[b] += J; if (a >= 0) A[b * n + a] -= G; } }
    for (let k = 0; k < n; k++) { const d = A[k * n + k]; for (let i = k + 1; i < n; i++) { const f = A[i * n + k] / d; if (f === 0) continue; for (let j = k; j < n; j++) A[i * n + j] -= f * A[k * n + j]; B[i] -= f * B[k]; } }
    for (let i = n - 1; i >= 0; i--) { let s = B[i]; for (let j = i + 1; j < n; j++) s -= A[i * n + j] * V[j]; V[i] = s / A[i * n + i]; }
  }
  read() { const V = this.V; for (const p of this.parts) { p.v = (p.na < 0 ? 0 : V[p.na]) - (p.nb < 0 ? 0 : V[p.nb]); p.i = p.G * p.v + p.J; } }
  step(h) {
    if (this.stale) this.wire(); for (const x of this.extras) x.before?.(h); for (const p of this.parts) p.law(h);
    let k = 0; for (; k < 60; k++) {
      this.solve(); this.read(); if (!this.curved.length) break;
      let done = true; for (const p of this.curved) if (!p.bend(p.v)) done = false; if (done) break;
    }
    this.rounds = k; if (this.curved.length) this.read();
    for (const p of this.parts) p.after(h); for (const x of this.extras) x.after?.(h); this.t += h;
  }
  // Largest current imbalance at any node: zero if Kirchhoff's law holds.
  imbalance() { const s = new Float64Array(this.n); for (const p of this.parts) { if (p.na >= 0) s[p.na] += p.i; if (p.nb >= 0) s[p.nb] -= p.i; } return s.reduce((m, x) => max(m, abs(x)), 0); }
}
// Running average of a changing signal: true RMS, average size, and frequency from upward zero crossings.
export class Meter {
  constructor(tau = 0.06) { this.tau = tau; this.sq = this.ab = this.hz = 0; this.last = 0; this.t = 0; this.gap = 0; }
  add(x, h) {
    const k = min(1, h / this.tau); this.sq += (x * x - this.sq) * k; this.ab += (abs(x) - this.ab) * k; this.t += h;
    if (this.last < 0 && x >= 0) { const f = this.last / (this.last - x), at = this.t - h + f * h; if (this.up !== undefined && at - this.up > 1e-3) { this.hz += (1 / (at - this.up) - this.hz) * 0.35; } this.up = at; }
    if (this.up !== undefined && this.t - this.up > 0.25) { this.hz = 0; this.up = undefined; } this.last = x;
  }
  get rms() { return sqrt(this.sq); }
  zero() { this.sq = this.ab = this.hz = this.last = 0; this.up = undefined; }
}
