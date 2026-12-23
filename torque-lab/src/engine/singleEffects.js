// What comes out of the test engine: exhaust, steam, leaks and the injector's spray.
import { V } from '../core/geo.js';
import { Effects } from './effects.js';
import { CROWN, D, DECK, PLUG, TAIL, INJ } from './singleParts.js';
import { SPEC } from './physics.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class SingleEffects extends Effects {
  constructor(eng) { super(eng, { rb: SPEC.bore / 2 - 0.0006, dome: SPEC.dome, roof: DECK + SPEC.gasket - Math.sqrt(SPEC.dome ** 2 - (SPEC.bore / 2) ** 2), y1: D + 0.0132, crown: CROWN, plug: [PLUG.p[0], PLUG.p[1] - 0.004, PLUG.p[2]], spark: [PLUG.p[0], PLUG.p[1] - 0.0030, PLUG.p[2] + 0.005] }); }
  flow(on, t, dt) {
    const e = this.e, s = e.sim, cut = e.cut, R = () => Math.random() - 0.5;
    // Exhaust: faint haze when healthy, blue when burning oil, black when rich, white with coolant in it
    if (on && s.hw.head && s.rpm > 60) {
      const blue = s.oilBurn, black = s.soot, white = clamp(s.hw.w.gasket ** 2 * 1.3 + (s.Tx < 340 ? 0.10 : 0), 0, 1), amt = 0.045 + blue * 0.55 + black * 0.6 + white * 0.4, sum = blue + black + white + 0.05;
      const c = [(0.15 * blue + 0.01 * black + 0.85 * white + 0.04) / sum, (0.21 * blue + 0.01 * black + 0.87 * white + 0.04) / sum, (0.36 * blue + 0.01 * black + 0.9 * white + 0.04) / sum], pipe = s.hw.exhaust, at = pipe ? TAIL : [0.085, D + 0.034, 0];
      this.every('smoke', 16 + s.rpm / 90, t, () => this.emit({ p: V(at[0] + R() * 0.01, at[1], at[2] + R() * 0.01), v: pipe ? V(R() * 0.10, 0.7 + s.rpm / 5000 + Math.random() * 0.3, R() * 0.10) : V(1.0, 0.1 + R() * 0.2, R() * 0.3), life: 2.0, s0: 0.050, s1: 0.32, c, a: Math.min(0.62, 0.02 + (amt - 0.045) * 2.2), drag: 1.3 }));
    }
    if (s.steam > 0) this.every('steam', clamp(s.steam * 4000, 4, 40), t, () => this.emit({ p: V(-0.36 + R() * 0.02, 0.215, -0.345), v: V(R() * 0.2, 0.6, R() * 0.2), life: 1.5, s0: 0.03, s1: 0.26, c: [0.9, 0.92, 0.94], a: 0.35, drag: 1.2 }));
    const drip = (key, rate, p, c) => this.every(key, rate, dt, () => this.emit({ p: V(...p), v: V(R() * 0.02, -0.05, R() * 0.02), life: 0.6, s0: 0.0075, s1: 0.0075, c, a: 0.95, g: 9.8, floor: e.table + 0.016 }));
    const oil = [0.20, 0.10, 0.02];
    if (s.oil > 0.01) { if (e.on('e-sump') && !e.on('e-drain')) drip('oil', 60, [0.108, -0.121, 0.022], oil); else if (s.hw.sump && s.hw.drain < 0.7) drip('oil', 6, [0.104, -0.126, 0.022], oil); if (s.hw.sump && s.hw.c.sump < 0.7) drip('oil2', 4, [0.07, -0.056, 0.071], oil); if (on && (!e.on('e-timing') || !e.on('e-rocker'))) drip('oil3', 10, [0.02 + R() * 0.08, e.on('e-timing') ? D + 0.08 : 0.02, 0.092], oil); }
    if (s.coolant > 0.01 && (!s.hw.hoses || !s.hw.waterPump || !s.hw.head)) drip('water', 50, !e.on('e-hoseB') || !s.hw.waterPump ? [-0.385, -0.066, -0.29] : [-0.088, D + 0.02, -0.05], [0.35, 0.62, 0.45]);
    // Fuel spray while the intake valve is open
    if (cut.on && !cut.moving && on && s.hw.injector && s.fuel > 0 && s.phi > 380 && s.phi < 470 && e.explodeNow < 0.01) this.every('fuel', 260 / Math.max(0.05, e.rate) * Math.min(1, e.rate * 4), t, () => this.emit({ p: V(INJ.p[0] + 0.004, INJ.p[1] - 0.012, 0), v: V(1.5 + R() * 0.5, -0.55 + R() * 0.5, R() * 0.4), life: 0.030, s0: 0.0022, s1: 0.0045, c: [0.85, 0.8, 0.55], a: 0.8 }));
  }
}
