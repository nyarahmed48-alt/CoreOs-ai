// Standby diesel generator: a turbocharged four-cylinder diesel turning a 4-pole, three-phase alternator, with a
// controller that starts it by itself when the mains fails and a transfer switch that swaps the building over.
// Each phase is solved as a real circuit. The current in all three pulls back on the crankshaft, so load slows the
// engine until the governor feeds it more fuel. No three.js, so it can be tested on its own.
import { MultiSim, DIESEL } from '../engine/multi.js';
import { Circuit, Coil, Switch, Breaker, Resistor, Source, Battery, Meter, GND } from '../electric/circuit.js';
const { PI, sin, abs, max, min, sqrt, exp, ceil } = Math, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), W3 = (2 * PI) / 3;

export const DRATED = { kw: 40, kva: 50, volts: 230, amps: 57, rpm: 1500, poles: 4 };
export const BANK = 60;                                      // kW, load bank at full
const HOT = 453, TIME = { fail: 3, crank: 6, rest: 4, good: 2, gap: 0.35, back: 8, cool: 15 };
export const ALARMS = {
  start: 'It would not start after three tries.', oil: 'Low oil pressure.', temp: 'The coolant is too hot.', speed: 'Overspeed.', volts: 'The voltage is wrong.', stop: 'The emergency stop is pressed.', breaker: 'The breaker tripped on overload.',
};

export class DieselGen {
  constructor() {
    const s = (this.sim = new MultiSim(DIESEL)); this.poles = DRATED.poles; this.onEvent = (t) => s.onEvent(t);
    this.hw = { rotor: 1, stator: 1, avr: 1, exciter: 1, panel: 1, battery: 1, kn: 1, kg: 1, fuelFilter: 1, burnt: 0, w: { fuelFilter: 0, turbo: 0 } };
    this.build(); this.clear(); this.reset();
    s.load = (w, h) => { this.owed += h; if (this.owed < 1.5e-4 && h > 6e-5) return this.T; const k = this.owed; this.owed = 0; return (this.T = this.electric(w, k)); };
  }
  // One circuit for each phase, all alike: winding, breaker and contactor on one side, mains and its contactor on the other
  build() {
    this.ph = [0, 1, 2].map((k) => {
      const c = new Circuit(), add = (p) => c.add(p), q = { c, shift: k * W3 };
      q.W = add(new Coil({ a: 'G', b: GND, r: 0.10, l: 7.0e-3 })); q.leak = add(new Resistor({ a: 'G', b: GND, r: 4700 }));
      q.B = add(new Breaker({ a: 'G', b: 'O', amps: DRATED.amps, tau: 16, magnet: 2.5 }));
      q.KG = add(new Switch({ a: 'O', b: 'L', on: false, r: 0.004 })); q.KN = add(new Switch({ a: 'N', b: 'L', on: true, r: 0.004 })); q.main = add(new Source({ a: 'N', b: GND, e: 0, r: 0.12 }));
      q.bank = add(new Resistor({ a: 'L', b: GND, r: 1e7 })); q.lamp = add(new Resistor({ a: 'L', b: GND, r: 1e7 })); q.short = add(new Switch({ a: 'L', b: GND, on: false, r: 0.02 }));
      q.st = add(new Coil({ a: 'L', b: 'm', r: 1.1, l: 4.2e-3 })); q.mg = add(new Coil({ a: 'm', b: GND, r: 1.6, l: 0.105 })); q.rt = add(new Coil({ a: 'm', b: GND, r: 0.9, l: 4.2e-3 }));
      q.B.onFail = (b) => { if (this.tripped) return; this.tripped = true; for (const o of this.ph) o.B.on = false; this.lock('breaker'); this.onEvent(b.why === 'magnetic' ? 'The breaker snapped open: a short circuit.' : 'The breaker tripped: too much current for too long.'); };
      q.mv = new Meter(0.06); q.mi = new Meter(0.06); q.gv = new Meter(0.06); return q;
    });
    this.battery = new Battery({ ah: 90, soc: 0.95, r: 0.0035 }); this.motor = { w: 0, J: 0.05, on: false, bar: 0 };
    this.wave = { v: [0, 1, 2].map(() => new Float32Array(400)), i: [0, 1, 2].map(() => new Float32Array(400)), n: 0, t: 0 };
  }
  // Everything as it stands on an ordinary day: mains on, controller waiting, a light load
  clear() {
    this.mode = 'auto'; this.mains = true; this.bank = 0; this.lights = true; this.motor.on = false; this.motor.w = 0; this.motor.bar = 5.5; this.shorted = false; this.estop = false; this.bypass = false; this.set = DRATED.rpm; this.battery.soc = 0.95; this.tripped = false;
    for (const q of this.ph) { q.B.on = true; q.B.heat = 0; q.B.over = 0; }
  }
  reset() {
    this.owed = 0; this.T = 0; this.Tavg = 0; this.th = 0; this.thm = 0; this.ifd = 0; this.int = 0; this.gi = 0; this.gn = 0; this.gd = 0; this.vs = 0; this.is = 0; this.Tw = 293; this.kw = 0; this.kva = 0; this.wake = 1.5; this.alarm = null; this.state = 'ready'; this.t = 0; this.tries = 0; this.spin = 0; this.arc = 0; this.warm = false; this.vb = 12.6; this.ib = 0;
    this.source = 'mains'; this.gapT = 0; this.lostT = 0; this.backT = 0; this.goodT = 0; this.runT = 0; this.sim.rack = 0; this.sim.crankK = 1;
    for (const q of this.ph) { q.mv.zero(); q.mi.zero(); q.gv.zero(); q.c.V.fill(0); q.W.i = q.st.i = q.mg.i = q.rt.i = 0; }
  }
  get hz() { return (abs(this.sim.rpm) * this.poles) / 120; }
  get out() { const a = (f) => (f(this.ph[0]) + f(this.ph[1]) + f(this.ph[2])) / 3; return { v: a((q) => q.gv.rms), i: a((q) => q.mi.rms), load: a((q) => q.mv.rms), hz: this.hz, kw: this.kw, kva: this.kva, pf: this.kva > 0.3 ? clamp(abs(this.kw) / this.kva, 0, 1) : 1 }; }
  get powered() { return this.source === 'mains' ? this.mains && !!this.hw.kn : this.source === 'gen' && this.out.load > 120; }
  get brain() { return this.hw.panel && this.hw.battery && this.vb > 7; }             // the controller runs on the starting battery
  get running() { return this.sim.out.fired && this.sim.rpm > 700; }
  poke() { this.wake = max(this.wake, 1.2); }                                          // something was switched, so the still circuits need solving again

  // One small step of the alternator and all that hangs on it. Returns the torque it takes from the crankshaft.
  electric(w, h) {
    const H = this.hw, s = this.sim, p = this.poles / 2, R = s.hw.crank && H.rotor, coil = R && H.stator; this.th = (this.th + p * w * h) % (2 * PI); this.thm = (this.thm + 2 * PI * 50 * h) % (2 * PI);
    const x = this.ifd + 0.030; this.flux = R ? (1.9 * x) / sqrt(x * x + 1.96) : 0; const em = p * w * this.flux * (H.burnt ? 0.25 : 1), G = this.source === 'gen' && H.kg, M = this.source === 'mains' && H.kn, m = this.motor;
    // The motor's rotor slips behind the field; its resistance looks small until it gets up to speed
    const ws = M ? 157 : max(1, w), slip = clamp(1 - m.w / ws, -1, 1), rr = 0.9 / (abs(slip) < 0.004 ? 0.004 : abs(slip)); let P = 0, Pg = 0, S2 = 0, Tm = 0, av = 0, ai = 0, W = this.wave; W.t += h; const mark = W.t >= 4e-4; if (mark) W.t -= 4e-4;
    for (let k = 0; k < 3; k++) {
      const q = this.ph[k], c = q.c, e = coil ? em * sin(this.th - q.shift) : 0; q.W.e = e; q.W.r = coil ? 0.10 * (1 + 0.0039 * (this.Tw - 293)) * (H.burnt ? 6 : 1) : 1e7; q.KG.on = !!G; q.KN.on = !!M; q.main.e = this.mains ? 325 * sin(this.thm - q.shift) : 0;
      q.main.r = this.mains ? 0.12 : 1e7; q.bank.r = this.bank > 0 ? (3 * 230 * 230) / (this.bank * 1000) : 1e7; q.lamp.r = this.lights ? 132 : 1e7; q.short.on = this.shorted; q.st.r = m.on ? 1.1 : 1e7; q.rt.r = rr; q.B.speed = s.heatRate; c.step(h);
      const i = -q.W.i, vl = c.volts('L'), il = G ? q.KG.i : M ? q.KN.i : 0; P += vl * il; Pg += e * i; Tm += (q.rt.i ** 2 * rr * Math.sign(slip)) / ws; q.mv.add(vl, h); q.mi.add(il, h); q.gv.add(c.volts('G'), h); S2 += q.mv.rms * q.mi.rms; av += abs(c.volts('G')); ai += abs(i); q.i = i;
      if (this.shorted && abs(q.short.i) > 60) this.arc = 0.12; if (mark) { const n = W.n % 400; W.v[k][n] = vl; W.i[k][n] = il; }
    } if (mark) W.n++;
    this.kw += (P / 1000 - this.kw) * min(1, h / 0.08); this.kva = S2 / 1000; this.vs += (av / 3 - this.vs) * min(1, h / 0.02); this.is += (ai / 3 - this.is) * min(1, h / 0.02);
    m.w = max(0, m.w + ((Tm - (m.w > 0 ? 1.5 + (m.on ? 26 : 26) * min(1, m.w / 40) : 0)) / m.J) * h);
    // Regulator: compares the output with 230 V and feeds the exciter. Below 47 Hz it lets the volts sag to spare the engine.
    const V = this.vs * 1.1107, hz = (p * w) / (2 * PI), err = (DRATED.volts * clamp(1 - 1.5 * (1 - hz / 47), 0.05, 1) - V) / DRATED.volts;
    if (H.avr && H.exciter && R && w > 20) { this.int = clamp(this.int + err * h * 7, 0, 1); this.ifd += ((clamp(err * 2.2 + this.int, 0, 1) * 1.55 * min(1, (V + 1.2 * this.is + 8) / 70) - this.ifd) * h) / 0.09; } else { this.int = 0; this.ifd *= exp(-h / 0.15); }
    // Copper heats with the square of the current; the fan on the shaft carries it away
    const Hh = h * s.heatRate, i2 = this.ph.reduce((a, q) => a + q.i * q.i, 0); this.Tw += ((coil ? i2 * 0.10 * (1 + 0.0039 * (this.Tw - 293)) + 380 * (w / 157) ** 2 : 0) - 14 * (0.2 + min(1.3, w / 157)) * (this.Tw - 293)) * (Hh / 6500);
    let T = abs(w) > 0.5 ? Pg / w : 0; if (R) T += (0.6 + 0.012 * w + (this.ifd * this.ifd * 260) / max(20, w)) * (w > 0 ? 1 : 0); this.Tavg += (T - this.Tavg) * min(1, h / 0.08); return T;
  }

  // Electronic governor: a pickup counts flywheel teeth, and the controller sets how much fuel each shot carries
  govern(dt) {
    const s = this.sim, H = this.hw; const was = this.gn; this.gn += ((s.w * 30) / PI - this.gn) * min(1, dt / 0.02); this.gd += ((this.gn - was) / dt - this.gd) * min(1, dt / 0.05); const go = this.fuelOn && this.brain; this.aim = go ? min(this.set, max(this.aim || 0, this.gn, 700) + 620 * dt) : 0; const err = (this.aim - this.gn) / DRATED.rpm;
    if (!go) { this.gi = 0; s.rack = 0; s.ign = false; return; }
    s.ign = true; const most = 1 - 0.72 * max(0, H.w.fuelFilter - 0.15); this.gi = this.gn < 500 ? 0.15 : clamp(this.gi + err * (err < 0 ? 5 : 2.4) * dt, 0, this.aim < this.set ? min(0.35, most) : most); s.rack = this.gn < 500 ? min(0.7, most) : clamp(err * 6 + this.gi - this.gd * 1.6e-4, 0, most);
  }

  // The controller: watches the mains, starts and stops the engine, and guards it
  think(dt) {
    const s = this.sim, o = this.out, up = this.running, go = (st) => { this.state = st; this.t = 0; }; this.t += dt; this.lostT = this.mains ? 0 : this.lostT + dt; this.backT = this.mains ? this.backT + dt : 0; this.runT = up ? this.runT + dt : 0;
    if (this.estop && !this.alarm) this.lock('stop');
    if (!this.brain) { s.starter = false; this.fuelOn = false; if (this.state !== 'dead') go('dead'); return; } if (this.state === 'dead') go('ready');
    const wants = !this.alarm && this.mode !== 'off' && (this.mode === 'manual' ? this.order : this.lostT > TIME.fail || (this.source === 'gen' && this.backT < TIME.back));
    switch (this.state) {
      case 'ready': s.starter = false; this.fuelOn = false; this.tries = 0; if (wants && !this.hold) { go('crank'); this.tries = 1; if (this.mode === 'auto') this.onEvent('The mains has failed. The controller is starting the engine.'); } break;
      case 'crank': this.fuelOn = true; s.starter = !up && !!s.hw.starter && !!s.hw.flywheel && !s.seized; if (!wants) go('ready'); else if (up) { s.starter = false; go('run'); } else if (this.t > TIME.crank) { s.starter = false; this.fuelOn = false; if (this.tries >= 3) { this.lock('start'); go('ready'); } else go('rest'); } break;
      case 'rest': s.starter = false; if (!wants) go('ready'); else if (this.t > TIME.rest) { this.tries++; go('crank'); } break;
      case 'run': this.fuelOn = true; s.starter = false; if (this.alarm && this.alarm !== 'breaker') { go('stopping'); break; } if (!wants && this.source !== 'gen') go('cool'); else if (!wants && this.mode !== 'auto') { this.move(this.mains ? 'mains' : 'none'); go('cool'); } if (s.rpm < 200) go('ready'); break;
      case 'cool': this.fuelOn = true; if (wants) go('run'); else if (this.t > (this.mode === 'auto' ? TIME.cool : 4) || this.alarm || this.mode === 'off') go('stopping'); break;
      case 'stopping': this.fuelOn = false; s.starter = false; if (s.rpm < 30) go('ready'); break;
    }
    // Guards. A real set shuts itself down before it is ruined, unless someone overrides it.
    if (this.runT > 6 && !this.bypass) { if (s.oilP < 1e5) this.lock('oil'); else if (s.Tc > 378 || s.Tw > 480) this.lock('temp'); if (o.v < 150 || o.v > 275) { this.badV = (this.badV || 0) + dt; if (this.badV > 4) this.lock('volts'); } else this.badV = 0; } if (s.rpm > DRATED.rpm * 1.15 && this.set < 1700) this.lock('speed');
    // Transfer switch: never both contactors at once, and only onto a supply that is good
    const good = up && o.v > 205 && o.v < 255 && this.hz > 47 && this.hz < 53; this.goodT = good ? this.goodT + dt : 0;
    if (this.mode === 'auto') { if (this.lostT > 0.1 && this.source === 'mains' && this.goodT > TIME.good && !this.tripped) this.move('gen'); else if (this.source === 'gen' && this.backT > TIME.back) this.move('mains'); }
    if (this.source !== 'mains' && this.source !== 'gap' && this.mains && !up && this.mode === 'auto') this.move('mains');
  }
  lock(k) { if (this.alarm) return; this.alarm = k; if (k !== 'breaker') { this.onEvent(k === 'stop' ? 'Emergency stop. The fuel is cut.' : `Shut down: ${ALARMS[k]}`); if (this.source === 'gen') this.move(this.mains ? 'mains' : 'none'); if (this.state === 'run' || this.state === 'cool' || this.state === 'crank') { this.state = 'stopping'; this.t = 0; } this.fuelOn = false; } }
  move(to) { if (this.source === to || this.next === to) return; this.source = 'gap'; this.next = to; this.gapT = TIME.gap; this.poke(); }
  // Buttons on the panel
  press(k) {
    if (!this.brain) return this.hw.panel ? 'The panel is dead: it has no battery voltage.' : 'The control panel is off the machine.';
    if (k === 'reset') { if (this.estop) return 'Pull the emergency stop out first.'; this.alarm = null; this.badV = 0; return null; }
    if (k === 'start') { if (this.mode !== 'manual') return 'Turn the selector to Manual first.'; if (this.alarm && this.alarm !== 'breaker') return `Alarm: ${ALARMS[this.alarm]} Reset it first.`; this.order = true; } if (k === 'stop') this.order = false; return null;
  }
  select(m) { this.mode = m; if (m !== 'manual') this.order = false; else this.order = this.running; this.poke(); }
  transfer(to) { if (this.mode === 'auto') return 'The controller does this by itself in Automatic. Turn the selector to Manual first.'; if (to === 'gen' && !(this.out.v > 180)) return 'The generator is not making voltage yet.'; this.move(to); return null; }
  resetBreaker() { if (this.ph.some((q) => q.B.heat > 1.1)) return false; for (const q of this.ph) q.B.reset(); this.tripped = false; if (this.alarm === 'breaker') this.alarm = null; this.poke(); return true; }

  step(dt) {
    if (dt <= 0) return; const s = this.sim, m = this.motor; if (this.arc > 0) this.arc -= dt;
    this.think(dt); this.govern(dt);
    if (this.gapT > 0) { this.gapT -= dt; if (this.gapT <= 0) { this.source = this.next; this.next = null; this.poke(); } }
    // Battery and starter: cranking pulls hundreds of amps, so a flat battery turns the engine slowly or not at all
    const b = this.battery, pull = s.starter && this.hw.battery ? 700 * max(0.12, 1 - s.w / 32) * clamp(b.e / 12, 0, 1.1) : 0, own = this.hw.battery && this.hw.panel ? 1.2 : 0, charge = this.hw.battery && this.hw.panel && (this.powered || this.running) && b.soc < 1 ? 8 : 0;
    this.ib = charge - pull - own; this.vb = this.hw.battery ? b.e + this.ib * b.r * (1 + 2 * (1 - b.soc)) : 0; b.i = this.ib; b.after(dt); s.crankK = clamp((this.vb - 5) / 4.2, 0, 1.15);
    this.spin = (this.spin + s.Nt * dt) % (2 * PI * 1000);
    // Air compressor: the receiver fills, the pressure switch stops the motor, and use lets the pressure fall again
    if (m.want) { if (m.bar < 6) m.on = true; if (m.bar >= 8) m.on = false; } else m.on = false; if (m.on !== m.was) { m.was = m.on; this.poke(); } m.bar = clamp(m.bar + (m.on ? (m.w / 157) * 0.045 : 0) * dt - (m.want ? 0.012 : 0) * dt, 0, 8.2);
    s.step(dt); if (!s.turning && !s.pushing && !s.starter) this.rest(dt);
    if (this.Tw > HOT && !this.hw.burnt) s.damage('stator', dt * s.heatRate * (this.Tw - HOT) * 0.004); if (this.Tw > 428 && !this.warm) { this.warm = true; this.onEvent('The alternator windings are overheating. Take some load off.'); } if (this.Tw < 410) this.warm = false;
  }
  // With the engine still, the mains feeds the loads. The circuits are solved until everything has settled, then left alone.
  rest(dt) {
    this.wake -= dt; const m = this.motor, moving = m.on ? abs(m.w - 150) > 9 || this.wake > 0 : m.w > 0.5; if (this.wake <= 0 && !moving && !this.shorted) { if (!this.mains || this.source !== 'mains') { this.kw = this.kva = 0; } if (this.Tw > 294) this.Tw -= ((this.Tw - 293) * 2.8 * dt * this.sim.heatRate) / 6500; return; }
    if (this.wake <= 0) this.wake = 0.1; const n = ceil(dt / 5e-4); for (let i = 0; i < n; i++) this.electric(0, dt / n);
    if (this.shorted && this.source === 'mains' && this.mains && (this.shT = (this.shT || 0) + dt) > 0.15) { this.shT = 0; this.shorted = false; this.poke(); this.onEvent('Short circuit on the mains. The building fuse cleared it. Try it on the generator.'); }
  }
  // Last few cycles in time order, starting where phase 1 rises through zero
  trace(span = 101) { const W = this.wave, at = (a, k) => a[((k % 400) + 400) % 400]; let k0 = W.n - span - 60; for (let k = W.n - span - 1; k > W.n - 399; k--) if (at(W.v[0], k) < 0 && at(W.v[0], k + 1) >= 0) { k0 = k; break; } const f = (src) => src.map((a) => Array.from({ length: span }, (_, k) => [k * 0.4, at(a, k0 + k)])); return { v: f(W.v), i: f(W.i) }; }
}
