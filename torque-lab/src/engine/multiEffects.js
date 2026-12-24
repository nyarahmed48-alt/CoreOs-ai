// What you see a many-cylinder engine doing: every cylinder's own flame, smoke from every tailpipe, leaks and spray.
import * as THREE from 'three';
import { V } from '../core/geo.js';
import { Particles, Gas } from './effects.js';
import { CROWN, D, DECK, INJ } from './singleParts.js';
import { plugAt, tail, radiator, lean } from './multiParts.js';
import { SPEC, pinHeight } from './physics.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), RAD = Math.PI / 180, R = () => Math.random() - 0.5;

export class MultiEffects extends Particles {
  constructor(eng) {
    super(eng.root); this.e = eng; const L = eng.def.L, tip = [plugAt.p[0], plugAt.p[1] - 0.004, plugAt.p[2]];
    this.views = L.cyl.map((c) => {
      const g = new THREE.Group(); g.position.z = c.z; g.rotation.z = -L.lean[c.b] * RAD; eng.core.add(g);
      return new Gas(eng, { rb: SPEC.bore / 2 - 0.0006, dome: SPEC.dome, roof: DECK + SPEC.gasket - Math.sqrt(SPEC.dome ** 2 - (SPEC.bore / 2) ** 2), y1: D + 0.0132, crown: CROWN, plug: tip, spark: [tip[0], tip[1] + 0.001, tip[2]], pin: pinHeight, arc: !L.diesel }, g);
    });
    this.gas = this.views[0].mesh; this.tails = L.diesel ? [null] : L.lean.map((_, k) => tail(L, k));
  }
  get inside() { const e = this.e, cut = e.cut; return e.gasOn && (cut.on || cut.xray) && !cut.moving && e.explodeNow < 0.002; }
  frame(dt) {
    const e = this.e, s = e.sim, on = s.turning && !e.paused, t = dt * (on || s.starter ? e.rate : e.paused && s.turning ? 0 : 1), phi = e.shownPhi ?? s.phi, see = this.inside;
    s.cyl.forEach((c, i) => this.views[i].update(see && s.sealed(c), s.at(c, phi), c, s.odo, s.turning)); this.flow(on, t, dt); return this.stepParticles(dt, t);
  }
  // Exhaust colour: faint haze when healthy, blue with oil in it, black with too much fuel, white with coolant or unburnt fuel
  smoke(at, v, s, t, key, big = 1) {
    const blue = s.oilBurn, black = s.soot, white = clamp(s.hw.w.gasket ** 2 * 1.3 + (s.Tx < 340 ? 0.10 : 0) + (this.e.def.L.diesel ? (s.raw || 0) * 0.8 : 0), 0, 1), amt = 0.045 + blue * 0.55 + black * 0.6 + white * 0.4, sum = blue + black + white + 0.05;
    const c = [(0.15 * blue + 0.01 * black + 0.85 * white + 0.04) / sum, (0.21 * blue + 0.01 * black + 0.87 * white + 0.04) / sum, (0.36 * blue + 0.01 * black + 0.9 * white + 0.04) / sum];
    this.every(key, 16 + s.rpm / 90, t, () => this.emit({ p: V(at[0] + R() * 0.01, at[1], at[2] + R() * 0.01), v: V(...v).add(V(R() * 0.12, R() * 0.1, R() * 0.12)), life: 2.0, s0: 0.050 * big, s1: 0.32 * big, c, a: Math.min(0.62, 0.02 + (amt - 0.045) * 2.2), drag: 1.3 }));
  }
  drip(key, rate, p, c, dt) { this.every(key, rate, dt, () => this.emit({ p: V(...p), v: V(R() * 0.02, -0.05, R() * 0.02), life: 0.7, s0: 0.0075, s1: 0.0075, c, a: 0.95, g: 9.8, floor: this.e.table + 0.016 })); }
  flow(on, t, dt) {
    const e = this.e, s = e.sim, cut = e.cut, L = e.def.L, id = e.id, oil = [0.20, 0.10, 0.02], up = [0, 0.75 + s.rpm / 5000, 0];
    if (on && s.rpm > 60) this.tails.forEach((at, k) => { if (!s.bankHw[k].head) return; if (s.bankHw[k].exhaust) this.smoke(at || e.tailAt(), up, s, t, 'smoke' + k); else for (const c of L.of(k)) this.smoke([...lean(L.lean[k], [L.side(k) * 0.085, D + 0.034, 0]).slice(0, 2), c.z], [L.side(k), 0.1, 0], s, t / L.m, 'open' + c.i); });
    if (s.steam > 0) { const r = e.steamAt || (({ x, z }) => [x - 0.06, 0.215, z])(radiator(L)); this.every('steam', clamp(s.steam * 4000, 4, 40), t, () => this.emit({ p: V(r[0] + R() * 0.02, r[1], r[2]), v: V(R() * 0.2, 0.6, R() * 0.2), life: 1.5, s0: 0.03, s1: 0.26, c: [0.9, 0.92, 0.94], a: 0.35, drag: 1.2 })); }
    if (s.oil > 0.01) {
      if (e.on(id('sump')) && !e.on(id('drain'))) this.drip('oil', 60, [0.108, -0.121, 0.022], oil, dt); else if (s.hw.sump && s.hw.drain < 0.7) this.drip('oil', 6, [0.104, -0.126, 0.022], oil, dt); if (s.hw.sump && s.hw.c.sump < 0.7) this.drip('oil2', 4, [0.07, -0.056, L.zf + 0.002], oil, dt);
      if (on && (!e.on(id('timing')) || L.lean.some((_, k) => !e.on(id('rocker' + e.bk(k)))))) this.drip('oil3', 10, [0.02 + R() * 0.08, e.on(id('timing')) ? D + 0.08 : 0.02, L.F + 0.092], oil, dt);
    }
    if (s.coolant > 0.01 && (!s.hw.hoses || !s.hw.waterPump || !s.hw.head)) this.drip('water', 50, [L.pump.x - 0.05, L.pump.y - 0.03, L.F + 0.07], [0.35, 0.62, 0.45], dt);
    // Fuel spray: petrol behind the open intake valve
    if (cut.on && !cut.moving && on && !L.diesel && s.fuel > 0 && e.explodeNow < 0.01) for (const c of s.cyl) { const ph = s.at(c); if (!c.hw.injector || ph < 380 || ph > 470) continue; const k = L.side(c.bank), a = L.lean[c.bank]; this.every('fuel' + c.i, 200 / Math.max(0.05, e.rate) * Math.min(1, e.rate * 4), t, () => this.emit({ p: V(...lean(a, [k * (INJ.p[0] + 0.004), INJ.p[1] - 0.012, L.cyl[c.i].z])), v: V(...lean(a, [k * (1.5 + R() * 0.5), -0.55 + R() * 0.5, R() * 0.4])), life: 0.030, s0: 0.0022, s1: 0.0045, c: [0.85, 0.8, 0.55], a: 0.8 })); }
  }
}
