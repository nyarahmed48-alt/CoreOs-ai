// Portable generator: a 196 cc air-cooled engine turning a single-phase alternator, with a governor holding
// the speed, a regulator holding the voltage, and everything downstream solved as a real circuit.
// The alternator's back-torque goes straight into the crankshaft equation, so load and speed affect each other
// the way they do in the metal. No three.js, so it can be tested on its own.
import { EngineSim } from '../engine/physics.js';
import { Circuit, Coil, Switch, Breaker, Lamp, Heater, Resistor, Source, Diode, Fuse, Battery, Meter, inductionMotor, GND } from '../electric/circuit.js';
const { PI, sin, abs, max, min, sqrt, exp } = Math, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const GEN = {
  bore: 0.068, stroke: 0.054, rod: 0.084, gasket: 0.0010, squish: 0.0015, dome: 0.0589,
  valve: { tilt: 0, x: 0.0155, rI: 0.0125, rE: 0.0120, lift: 0.0055 },
  cam: { base: 0.011, H: 1.09, t2: 0.786, a2: 0.01283, a1: 0.03318, I: 468, E: 252 },
  gap: 0.0085, meet: 1, ports: { I: 2.3e-4, E: 2.1e-4 }, throat: 1.65e-4, plenum: 1.6e-4, idleA: 1.5e-6,
  recip: 0.19, inertia: 0.004, flywheel: 0.030, hot: 500, idle: 1400, limit: 6200, tank: 0.005, oil: 0.6, coolant: 0,
  drag: { ring: 45, pin: 0.014, oil: 0.035, train: 0.12, chain: 0.10 },
  mount: { m: 30, k: 7.0e4, c: 330, J: 0.45, kr: 700, cr: 4 },
  governed: true, splash: true, decomp: 5.5e-6, air: { C: 1000, still: 2.0, fan: 8.5, toOil: 3.5 },
};
export const TANK = 12, RATED = { watts: 2200, volts: 230, amps: 10, rpm: 3000 };
const CORD = 1.25, SPOOL = 0.055, INSULATION = 408; // m, m, K

export class Genset {
  constructor() {
    const s = (this.sim = new EngineSim(GEN)); Object.assign(s.hw, { fan: 1, shroud: 1, dipper: 1, waterPump: 0, belt: 0, hoses: 0 });
    this.hw = { rotor: 1, stator: 1, avr: 1, brush: 1, panel: 1, breaker: 1, outA: 1, outB: 1, rect: 1, dcOut: 1, gov: 1, arm: 1, hose: 1, recoil: 1, cup: 1, tank: 1, float: 1, sw: 1, burnt: 0, w: { brush: 0, stator: 0, carb: 0, rotor: 0 } };
    this.poles = 2; this.set = 3000; this.onEvent = (t) => s.onEvent(t);
    this.build(); s.load = (w, h) => { this.owed += h; if (this.owed < 1.5e-4 && h > 6e-5) return this.T; const k = this.owed; this.owed = 0; return (this.T = this.electric(w, k)); }; this.reset();
  }
  build() {
    const c = (this.c = new Circuit()), add = (p) => c.add(p);
    this.W = add(new Coil({ a: 'L0', b: GND, r: 0.9, l: 0.018 }));                    // stator winding
    this.B = add(new Breaker({ a: 'L0', b: 'L1', amps: RATED.amps, tau: 45, magnet: 3.6 })); this.B.onFail = (b) => this.onEvent(b.why === 'magnetic' ? 'The breaker snapped open: a short circuit.' : 'The breaker tripped: too much current for too long.');
    this.plugA = add(new Switch({ a: 'L1', b: 'A', on: true, r: 0.05 })); this.plugB = add(new Switch({ a: 'L1', b: 'M', on: true, r: 0.05 }));
    this.meter = add(new Resistor({ a: 'L1', b: GND, r: 47000 }));
    this.lamps = [0, 1, 2, 3].map(() => add(new Lamp({ a: 'A', b: GND, volts: 230, watts: 100, slow: 1.6, on: false, onFail: () => this.onEvent('A lamp has burned out: the voltage went far too high.') })));
    this.heaters = [1000, 1500].map((w) => add(new Heater({ a: 'A', b: GND, volts: 230, watts: w, on: false })));
    this.short = add(new Switch({ a: 'A', b: GND, on: false, r: 0.12 }));
    this.motor = inductionMotor(c, 'grinder', 'M', GND, { r1: 9, l1: 0.036, lm: 0.75, r2: 8.5, l2: 0.036, load: 0.95, J: 0.0032 }); this.run = false;
    // The 12 V outlet: its own small winding, four diodes that turn AC into DC, a fuse, and a battery to charge
    const d = (this.dc = new Circuit()); this.S12 = d.add(new Source({ a: 'x', b: 'y', e: 0, r: 0.55 }));
    this.diodes = [['x', 'p'], ['y', 'p'], [GND, 'x'], [GND, 'y']].map(([a, b]) => d.add(new Diode({ a, b, is: 1e-8, max: 25 })));
    this.fuse = d.add(new Fuse({ a: 'p', b: 'q', amps: 10 })); this.plug12 = d.add(new Switch({ a: 'q', b: 'r', on: true, r: 0.02 })); this.battery = d.add(new Battery({ a: 'r', b: GND, ah: 7, soc: 0.4 }));
    this.fuse.onFail = () => this.onEvent('The 12 V fuse has blown.');
    this.mv = new Meter(0.05); this.mi = new Meter(0.05); this.mp = 0; this.m12 = 0; this.wave = { v: new Float32Array(400), i: new Float32Array(400), n: 0, t: 0 };
  }
  // Everything plugged in, but switched off and sound.
  clear() {
    for (const l of this.lamps) { l.on = l.blown = false; l.T = 293; } for (const q of this.heaters) { q.on = false; q.T = 293; } this.short.on = false; this.run = false; Object.assign(this.motor, { w: 0, slip: 1 });
    this.plugA.on = this.plugB.on = this.plug12.on = true; this.reverse(false); this.fuse.blown = false; this.fuse.heat = 0; for (const d of this.diodes) { d.blown = false; d.heat = 0; }
  }
  reverse(on) { this.reversed = on; const b = this.battery; [b.a, b.b] = on ? [GND, 'r'] : ['r', GND]; this.dc.stale = true; }  // clips on the wrong way round
  reset() {
    this.owed = 0; this.T = 0; this.th = 0; this.ifd = 0; this.int = 0; this.gx = 1; this.gv = 0; this.tank = TANK; this.tap = true; this.choke = false; this.sw = false; this.cord = 0; this.pull = null;
    this.Tw = 293; this.Tr = 293; this.sim.throttle = 0.8; this.flux = 0; this.mv.zero(); this.mi.zero(); this.mp = 0; this.B.on = true; this.B.heat = 0; this.c.V.fill(0); this.overT = 0; this.warm = false;
  }
  get out() { const v = this.mv.rms, i = this.mi.rms; return { v, i, hz: this.hz, w: this.mp, va: v * i, pf: v * i > 5 ? clamp(abs(this.mp) / (v * i), 0, 1) : 1, mech: (abs(this.Tavg || 0) * this.sim.w) }; }
  get hz() { return (abs(this.sim.rpm) * this.poles) / 120; }
  get cut() { return this.hw.float && this.sim.oil < 0.22; }           // the low-oil switch grounds the ignition

  // One small step of the alternator and all that hangs on it. Returns the torque it takes from the crankshaft.
  electric(w, h) {
    const H = this.hw, s = this.sim, R = s.hw.crank && H.rotor, p = this.poles / 2, coil = R && H.stator;
    this.govern(h);
    this.th = (this.th + p * w * h) % (2 * PI);
    // Magnetising curve: iron saturates, and keeps a trace of magnetism when the current stops
    const x = this.ifd + 0.022; this.flux = R ? (1.9 * x) / sqrt(x * x + 1.96) : 0;
    const em = p * w * this.flux * (H.burnt ? 0.25 : 1), e = coil ? em * sin(this.th) : 0;
    this.W.e = e; this.W.r = coil ? 0.9 * (1 + 0.0039 * (this.Tw - 293)) * (H.burnt ? 3 : 1) : 1e7; this.W.l = 0.018;
    const c = this.c; this.B.gone = !(H.panel && H.breaker); this.plugA.gone = !(H.outA && H.panel); this.plugB.gone = !(H.outB && H.panel && this.run);
    this.motor.hz = max(1, (p * w) / (2 * PI)); this.B.speed = s.heatRate; c.step(h);
    const v = c.volts('L0'), i = -this.W.i, io = this.B.i; if (this.short.on && abs(this.short.i) > 15) this.arc = 0.12; this.mv.add(c.volts('L1'), h); this.mi.add(io, h); this.mp += (c.volts('L1') * io - this.mp) * min(1, h / 0.08);
    this.vs = (this.vs || 0) + (abs(v) - (this.vs || 0)) * min(1, h / 0.02); this.is = (this.is || 0) + (abs(i) - (this.is || 0)) * min(1, h / 0.02);
    // Regulator: compares the output with 230 V and meters current to the rotor through the brushes.
    // Its own supply is a tap on the stator, so when an overload drags the voltage down it runs out of push.
    const V = this.vs * 1.1107, hz = (p * w) / (2 * PI), aim = RATED.volts * clamp(1 - 1.7 * (1 - hz / 49.5), 0.05, 1), err = (aim - V) / RATED.volts, supply = max(0, 0.36 * (V + 1.6 * this.is) - 0.9);
    if (H.avr && H.brush && R) { this.int = clamp(this.int + err * h * 9, 0, 1); const duty = clamp(err * 1.6 + this.int, 0, 1); this.duty = duty; const Rf = 22 * (1 + 0.0039 * (this.Tr - 293)) + 150 * max(0, H.w.brush - 0.25) ** 1.5; this.ifd = max(0, this.ifd + ((duty * supply - this.ifd * Rf) / 1.9) * h); }
    else { this.int = 0; this.duty = 0; this.ifd *= exp(-h / 0.08); }
    // 12 V side
    let T12 = 0; const live12 = this.plug12.on && H.rect && H.panel; if ((live12 && (w || this.reversed)) || this.fuse.heat > 0.01) { this.S12.e = coil ? 0.054 * em * sin(this.th) : 0; this.plug12.gone = !live12; this.dc.step(h); T12 = -this.S12.i * this.S12.e; }
    this.m12 += ((live12 ? this.battery.i : 0) - this.m12) * min(1, h / 0.1);
    // Heat in the copper
    const Hh = h * s.heatRate, cool = 1.7 * (0.25 + min(1.3, abs(w) / 314)); this.Tw += ((i * i * this.W.r * (coil ? 1 : 0) + (coil ? 45 * (w / 314) ** 2 : 0) - cool * (this.Tw - 293)) * Hh) / 900; this.Tr += ((this.ifd ** 2 * 26 - 0.9 * (this.Tr - 293)) * Hh) / 700;
    // Traces for the panel: one point every 0.4 ms
    const W = this.wave; W.t += h; if (W.t >= 4e-4) { W.t -= 4e-4; const k = W.n % 400; W.v[k] = c.volts('L1'); W.i[k] = io; W.n++; }
    // Power through the air gap comes out of the shaft, along with the rotor's current and iron losses
    let T = 0; if (abs(w) > 0.5) T = (e * i + T12) / w; if (R) T += (0.10 + 0.00035 * w + (this.ifd ** 2 * 22) / max(20, w)) * (w > 0 ? 1 : 0);
    this.Tavg = (this.Tavg || 0) + (T - (this.Tavg || 0)) * min(1, h / 0.08); return T;
  }
  // Flyweights spread as they spin and close the throttle against a spring; the balance point is the running speed.
  // It needs a real change of speed to move, which is why the frequency sags a little under load.
  govern(h) {
    const H = this.hw, band = this.set * 0.055, n = (this.sim.w * 30) / PI; this.gn = (this.gn || 0) + (n - (this.gn || 0)) * min(1, h / 0.012);
    const want = !H.arm ? 0 : !H.gov ? 1 : clamp((this.set + band * 0.55 - this.gn) / band + 0.45, 0, 1);
    this.gv += ((want - this.gx) * 2600 - this.gv * 88) * h; this.gx = clamp(this.gx + this.gv * h, 0, 1); if (this.gx === 0 || this.gx === 1) this.gv = 0;
    this.sim.throttle = 0.018 + 0.81 * this.gx ** 1.35;
  }
  // Pull the starter cord. Returns why not, if it cannot be pulled.
  yank() { if (this.pull) return null; if (this.sim.rpm > 700) return 'It is already running.'; this.pull = { x: 0, t: 0 }; return null; }
  step(dt) {
    const s = this.sim, H = this.hw; if (dt <= 0) return; if (this.arc > 0) this.arc -= dt;
    if (this.pull) {
      const q = this.pull; q.t += dt;
      if (!q.back) { s.pushing = 15.5 * max(0, 1 - s.w / 78); q.x += max(0.02, min(s.w * SPOOL, 4.2)) * dt; if (q.x >= CORD || q.t > 1.6 || s.w * SPOOL > 4.4) { if (q.t > 1.6 && q.x < CORD * 0.8 && s.rpm < 60) this.onEvent('It will not pull through.'); q.back = true; s.pushing = 0; } }
      else { q.x -= 2.6 * dt; if (q.x <= 0) this.pull = null; }
      this.cord = this.pull ? this.pull.x : 0;
    }
    // Fuel runs from the tank to a small bowl in the carburettor, so closing the tap does not stop it at once
    if (this.tap && H.hose && this.tank > 0 && s.fuel < GEN.tank) { const d = min(GEN.tank - s.fuel, 0.002 * dt, this.tank); s.fuel += d; this.tank -= d; }
    if (!H.hose && H.tank && this.tap) this.tank = max(0, this.tank - 0.02 * dt);
    // Cold petrol barely evaporates, so a cold engine needs the choke to get a mixture that burns
    const vapour = clamp(0.52 + (0.48 * (s.Tw - 293)) / 18, 0.52, 1); s.mix = vapour * (this.choke ? 1.75 : 1) * (1 - 0.4 * H.w.carb);
    s.ign = this.sw && H.sw && !this.cut && (s.rpm > 180 || !!this.pull);
    if (this.cut && this.sw && s.rpm > 900 && !this.told) { this.told = true; this.onEvent('The low-oil switch cut the ignition. Top up the oil.'); } if (!this.cut) this.told = false;
    if (s.turning || s.pushing) s.step(dt); else { s.step(dt); this.rest(dt); }
    if (this.Tw > INSULATION && !H.burnt) { s.damage('stator', dt * s.heatRate * (this.Tw - INSULATION) * 0.004); } if (this.Tw > 388 && !this.warm) { this.warm = true; this.onEvent('The alternator windings are overheating. Take some load off.'); } if (this.Tw < 375) this.warm = false;
    if (s.rpm > this.set * 1.35 && s.rpm > 3300) { this.overT += dt; if (this.overT > 1 && !this.toldOver) { this.toldOver = true; this.onEvent('Overspeed. The governor is not holding it back.'); } } else { this.overT = 0; this.toldOver = false; }
  }
  // With the shaft still, only things that cool down or coast are worth solving.
  rest(dt) {
    const busy = this.lamps.some((l) => l.T > 300) || this.heaters.some((q) => q.T > 298) || this.motor.w > 0.5 || this.mv.sq > 0.5 || this.fuse.heat > 0.01 || (this.reversed && this.plug12.on && !this.fuse.blown) || this.B.heat > 0.005 || this.Tw > 294;
    this.gx = min(1, this.gx + dt * 3); this.sim.throttle = 0.018 + 0.81 * this.gx ** 1.35; if (!busy) { this.mv.zero(); this.mi.zero(); this.mp = 0; this.m12 = 0; this.ifd = 0; return; } const n = Math.ceil(dt / 1e-3); for (let i = 0; i < n; i++) this.electric(0, dt / n);
  }
  resetBreaker() { return this.B.reset(); }
  // Last few cycles in time order, starting on a rising zero of the voltage.
  trace(span = 100) { const W = this.wave, at = (a, k) => a[((k % 400) + 400) % 400]; let k0 = W.n - span - 60; for (let k = W.n - span - 1; k > W.n - 399; k--) if (at(W.v, k) < 0 && at(W.v, k + 1) >= 0) { k0 = k; break; } const v = [], i = []; for (let k = 0; k < span; k++) { v.push([k * 0.4, at(W.v, k0 + k)]); i.push([k * 0.4, at(W.i, k0 + k)]); } return { v, i }; }
}
