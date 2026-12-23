// What comes out of the generator: exhaust, drips, sparks from a short circuit, smoke from overheated windings.
import { V } from '../core/geo.js';
import { Effects } from '../engine/effects.js';
import { GEN } from './genset.js';
import { CROWN, D, PLUG, TAIL, AIR } from './portableParts.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), RB = GEN.bore / 2, DOME = GEN.dome - Math.sqrt(GEN.dome ** 2 - RB ** 2);

export class PortableEffects extends Effects {
  constructor(eng) { super(eng, { rb: RB - 0.0006, dome: GEN.dome, roof: D + DOME - GEN.dome, y1: D + DOME, crown: CROWN, plug: [PLUG.p[0], PLUG.p[1] - 0.003, PLUG.p[2]], spark: [PLUG.p[0] - 0.002, PLUG.p[1] - 0.0045, PLUG.p[2] - 0.002] }); }
  flow(on, t, dt) {
    const e = this.e, s = e.sim, g = e.gen, R = () => Math.random() - 0.5, B = e.board;
    if (on && s.hw.head && s.rpm > 60) {
      const blue = s.oilBurn, black = s.soot, white = clamp(s.Tx < 340 ? 0.10 : 0, 0, 1), amt = 0.045 + blue * 0.55 + black * 0.6 + white * 0.4, sum = blue + black + white + 0.05, pipe = s.hw.exhaust, at = pipe ? TAIL : [0.060, D + 0.016, 0];
      const c = [(0.15 * blue + 0.01 * black + 0.85 * white + 0.04) / sum, (0.21 * blue + 0.01 * black + 0.87 * white + 0.04) / sum, (0.36 * blue + 0.01 * black + 0.9 * white + 0.04) / sum];
      this.every('smoke', 12 + s.rpm / 110, t, () => this.emit({ p: V(at[0] + R() * 0.008, at[1] + R() * 0.008, at[2]), v: pipe ? V(R() * 0.12, 0.05 + R() * 0.1, -0.9 - s.rpm / 5000) : V(0.9, 0.2 + R() * 0.2, R() * 0.3), life: 1.7, s0: 0.034, s1: 0.28, c, a: Math.min(0.6, 0.02 + (amt - 0.045) * 2.2), drag: 1.5 }));
    }
    const drip = (key, rate, p, c) => this.every(key, rate, dt, () => this.emit({ p: V(...p), v: V(R() * 0.02, -0.05, R() * 0.02), life: 0.6, s0: 0.0065, s1: 0.0065, c, a: 0.95, g: 9.8, floor: e.table + 0.012 })), oil = [0.20, 0.10, 0.02];
    if (s.oil > 0.01) { if (e.on('g-cover2') && !e.on('g-drain')) drip('oil', 60, [0.004, -0.066, 0.078], oil); else if (s.hw.sump && s.hw.drain < 0.7) drip('oil', 6, [0.004, -0.070, 0.080], oil); if (s.hw.sump && s.hw.c.sump < 0.7) drip('oil2', 4, [0.060, -0.084, 0.02], oil); if (on && !e.on('g-cover')) drip('oil3', 10, [0.02 + R() * 0.04, D + 0.024, 0.02], oil); }
    if (g.tap && g.tank > 0.01 && e.on('g-tank') && !e.on('g-hose')) drip('fuel', 45, [-0.048, 0.240, 0.072], [0.62, 0.50, 0.16]);
    // Petrol mist drawn through the carburettor on the intake stroke, seen in the cutaway
    if (e.cut.on && !e.cut.moving && on && s.hw.intake && s.fuel > 0 && s.phi > 375 && s.phi < 545 && e.explodeNow < 0.01) this.every('mist', 200 / Math.max(0.05, e.rate) * Math.min(1, e.rate * 4), t, () => this.emit({ p: V(AIR.x + R() * 0.004, D + 0.0145, 0.068), v: V(R() * 0.3, 0.05 + R() * 0.3, -1.7), life: 0.034, s0: 0.0016, s1: 0.0038, c: [0.85, 0.8, 0.55], a: 0.8 }));
    // Short circuit: molten metal thrown off where the current jumps, for as long as it is really flowing
    if (g.arc > 0) for (let i = 0; i < 5; i++) this.sparkFrom(B.shortAt);
    if (g.fuse.blown && !this.fused) for (let i = 0; i < 26; i++) this.sparkFrom(B.clipAt); this.fused = g.fuse.blown;
    if (g.Tw > 392) this.every('burn', clamp((g.Tw - 392) * 0.8, 1, 26), t, () => this.emit({ p: V(0.215 + R() * 0.05, 0.05 + R() * 0.05, R() * 0.12), v: V(0.05 + R() * 0.1, 0.35 + R() * 0.1, R() * 0.1), life: 2.0, s0: 0.03, s1: 0.22, c: [0.42, 0.43, 0.44], a: 0.4, drag: 0.9 }));
  }
  sparkFrom(p) { const R = () => Math.random() - 0.5; this.emit({ p: V(p.x, p.y, p.z), v: V(R() * 2.2, 0.5 + Math.random() * 1.4, 0.3 + Math.random() * 1.5), life: 0.25 + Math.random() * 0.45, s0: 0.0060, s1: 0.0020, c: Math.random() < 0.4 ? [6, 5, 3.2] : [5, 2.4, 0.5], a: 1, g: 9.8, floor: this.e.table + 0.004 }); }
}
