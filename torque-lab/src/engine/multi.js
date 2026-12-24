// Engines with several cylinders on one crankshaft, petrol or diesel. Every cylinder has its own gas, its own
// valves and its own spark or injector, and its own faults. They share a crank, an intake manifold, oil and
// coolant. Temperatures, oil pressure, wear and seizing come from the single-cylinder engine, scaled up.
import { EngineSim, SPEC, geometry, orifice, cv, visc, wrap720 } from './physics.js';
const { PI, cos, sqrt, abs, min, max, exp, pow, tanh, ceil, tan } = Math, RAD = PI / 180, R = 287, PATM = 101325, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Firing offsets are crank degrees after cylinder 1, in cylinder order. lean is how far each bank tilts from
// upright, clockwise from the front. A crankpin has to sit at lean - offset, so the firing order shapes the crank.
export const car = (o) => {
  const n = o.off.length;
  return { ...SPEC, n, size: n * 0.8, throat: 5.6e-4 * n, plenum: 8e-4 * n, idleA: 1.6e-5 * (0.27 * n + 0.2), recip: 0.62, inertia: 0.012 * n, flywheel: 0.125, crankT: 150 + 22 * n, tank: 5,
    ports: { I: 6.6e-4, E: 4.9e-4 }, runA: 9.5e-4, runL: 0.36, runV: 2.6e-4, cd: 0.88, backK: 0.02, pull: 3e-7, idleK: 0.27 * n + 0.2,
    drag: { ring: 110, pin: 0.026, oil: 0.13 * (n + 1), train: 0.3 * n, chain: 0.35 * o.lean.length }, mount: { m: 40 + 18 * n, k: (40 + 18 * n) * 2800, c: (40 + 18 * n) * 12, J: 1 + 0.35 * n, kr: 1500 + 500 * n, cr: 9 + 3 * n }, idle: 850, limit: 6500, ...o };
};
export const CARS = {
  i4: car({ key: 'i4', brakeMax: 200, name: 'Inline-4', off: [0, 540, 180, 360], bank: [0, 0, 0, 0], lean: [0], oil: 4.2, coolant: 6 }),
  v6: car({ key: 'v6', brakeMax: 280, name: 'V6', off: [0, 120, 240, 360, 480, 600], bank: [0, 1, 0, 1, 0, 1], lean: [-30, 30], oil: 5.5, coolant: 8 }),
  v8: car({ key: 'v8', brakeMax: 370, name: 'V8', off: [0, 630, 270, 180, 450, 360, 540, 90], bank: [0, 1, 0, 1, 0, 1, 0, 1], lean: [45, -45], oil: 6.5, coolant: 10 }),
};
// The generator's diesel: the car engine's proportions at 1.2 times the size, a flat roofed chamber, a bowl in the piston and a turbocharger.
export const big = (S, k) => ({ ...S, bore: S.bore * k, stroke: S.stroke * k, rod: S.rod * k, gasket: S.gasket * k, squish: S.squish * k, dome: S.dome * k, gap: S.gap * k, valve: { ...S.valve, x: S.valve.x * k, rI: S.valve.rI * k, rE: S.valve.rE * k, lift: S.valve.lift * k }, cam: { ...S.cam, base: S.cam.base * k, a2: S.cam.a2 * k, a1: S.cam.a1 * k }, area: k * k });
export const DSCALE = 1.2;
export const DIESEL = { ...big(car({ key: 'diesel', name: 'Diesel generator', off: [0, 540, 180, 360], bank: [0, 0, 0, 0], lean: [0] }), DSCALE), diesel: true, ratio: 17.2, inject: 9, spray: 20, shot: 9.6e-5, size: 6.5, idleK: 1, throat: 3.2e-3, plenum: 5e-3, ports: { I: 9.5e-4, E: 7.1e-4 }, runA: 1.4e-3, runL: 0.20, runV: 3.2e-4, recip: 1.35, inertia: 0.10, flywheel: 1.15, crankT: 420, tank: 60, oil: 9, coolant: 14, idle: 850, limit: 2000, governed: true,
  drag: { ring: 260, pin: 0.034, oil: 1.1, train: 2.2, chain: 0.8 }, mount: { m: 520, k: 2.2e6, c: 9000, J: 24, kr: 60000, cr: 420 }, turbo: { choke: 0.12, lift: 6.5e-9, gate: 0.85e5, drag: 4.2e-12, J: 4.5e-5 } };
export const order = (S) => S.off.map((o, i) => [o, i + 1]).sort((a, b) => a[0] - b[0]).map((q) => q[1]);

export const cylSound = () => ({ piston: 1, plug: 1, coil: 1, injector: 1, rings: 1, valveI: 1, valveE: 1, springI: 1, springE: 1, bucketI: 1, bucketE: 1, cap: 1, w: { rings: 0, piston: 0, plug: 0, injector: 0, seats: 0 } });

const KNOCK = 2.5; // the bulk gas here is a little hotter than real end gas, which this makes up for

export class MultiSim extends EngineSim {
  constructor(S) { super(S); if (S.diesel || S.turbo) { this.hw.turbo = this.hw.pump = 1; this.hw.w.turbo = this.hw.w.pump = 0; this.reset(); } }
  reset() {
    const S = this.S, G = this.G;
    if (!this.cyl) {
      if (S.ratio) { G.VC = G.VD / (S.ratio - 1); G.RATIO = S.ratio; }
      this.cyl = S.off.map((off, i) => ({ i, off, bank: S.bank[i], hw: cylSound(), bent: { I: false, E: false }, out: { imep: 0, peak: 0, fired: false } }));
      const N = 721, tab = (f) => Float64Array.from({ length: N }, (_, d) => f(d * RAD)); this.tb = { x: tab(G.drop), v: tab(G.dDrop), a: tab(G.ddDrop), s: tab((a) => tan(G.rodAngle(a))) }; // piston position, speed, acceleration
      this.cams = S.lean.map(() => 0); this.camAt = S.lean.map(() => 0); this.watch = 0; this.bankHw = S.lean.map(() => ({ chain: 1, camI: 1, camE: 1, head: 1, gasket: 1, ladder: 1, clamp: 1, exhaust: 1 }));
    }
    for (const c of this.cyl) Object.assign(c, { burn: null, mfb: 0, p: PATM, sparkAt: -99, miss: 0, Wi: 0, peak: 0, lit: false, did: false, air: 0, fuel: 0, shot: 0, dose: 0, need: 0, delay: 0, pr: PATM, q: 0 });
    this.cams.fill(0); this.camAt.fill(0); this.boost = PATM; this.retard = 0; this.knocking = 0; this.Nt = 0; this.mdot = 0; this.Te = 300; this.rack = 0;
    super.reset();
  }
  fillCylinder() { for (const c of this.cyl) { const V = this.vol(this.at(c)); c.T = 300; c.ma = (PATM * V) / (R * 300); c.mf = c.mb = 0; } }
  at(c, phi = this.phi) { return wrap720(phi - c.off); }
  look(t, ph) { const i = ph | 0, f = ph - i; return t[i] + (t[i + 1] - t[i]) * f; }
  vol(ph) { return this.G.VC + this.G.AP * this.look(this.tb.x, ph); }
  // Cam position of a bank. With its chain off, the cams stay where they were left.
  camOf(b, phi = this.phi) { return this.bankHw[b].chain ? wrap720(phi + this.cams[b]) : this.camAt[b]; }
  liftsOf(c, phi = this.phi, camPhi) {
    const S = this.S, B = this.bankHw[c.bank], h = c.hw, k = 0.35 + 0.65 * B.ladder, cam = (camPhi ?? this.camOf(c.bank, phi)) - c.off, L = this._l || (this._l = { I: 0, E: 0 });
    for (const s of ['I', 'E']) { let l; if (!h['valve' + s]) l = S.valve.lift; else if (!h['spring' + s]) l = 0.006; else { l = B['cam' + s] && h['bucket' + s] ? this.G.liftAt(cam, S.cam[s]) * k * (1 - 0.25 * this.hw.w.cams) : 0; if (c.bent[s] && l < 0.0022) l = 0.0022; } L[s] = B.head ? l : 0; }
    return L;
  }
  sealed(c) { return this.bankHw[c.bank].head && c.hw.piston; }
  leakOf(c) {
    const B = this.bankHw[c.bank], h = c.hw, w = h.w, g = this.hw.w.gasket; let a = 6e-8 * (this.S.area || 1);
    a += (h.rings ? 0 : 2e-5) + 2.9e-6 * w.rings ** 2 + 2e-6 * w.seats ** 2 + 1.5e-6 * w.piston ** 2 + (h.plug ? 0 : 1.1e-4) + (B.gasket ? 0 : 1.6e-5) + 7e-6 * g * g + 4e-5 * max(0, 0.8 - B.clamp); return a;
  }

  step(dt) {
    if (dt <= 0) return; if (!this.turning && !this.starter && !this.pushing) { this.settle(dt); return; }
    const n = max(1, ceil((abs(this.w) * dt) / (3 * RAD)), ceil(dt / 4e-4)), h = dt / n; for (let i = 0; i < n; i++) this.slice(h); this.slow(dt);
  }
  slice(dt) {
    const S = this.S, G = this.G, h = this.hw, w = this.w, mu = 0.0035 * this.film + 0.13 * (1 - this.film), muR = 0.055 + 0.22 * (1 - this.film) + 0.1 * clamp((this.Tw - 480) / 60, 0, 3), slip = 0.02 + 0.2 * (1 - this.film);
    let Ti = 0, Tin = 0, J = this.inertia, ring = 0, load = 0, Fy = 0; const wd = (w * dt) / RAD;
    for (const c of this.cyl) {
      const ph = this.at(c); this.gasOf(c, dt, ph, wd); if (!c.hw.piston) continue;
      const v = this.look(this.tb.v, ph), acc = this.look(this.tb.a, ph), F = this.sealed(c) ? (c.p - PATM) * G.AP : 0, Fr = F - S.recip * acc * w * w;
      Ti += F * v; Tin += S.recip * v * acc * w * w; J += S.recip * v * v; load += abs(Fr); c.Wi += F * v * wd * RAD; if (c.p > c.peak) c.peak = c.p;
      ring += (muR * ((c.hw.rings ? 3 : 0) * S.drag.ring + 2.6e-4 * max(0, c.p - PATM)) + slip * abs(Fr * this.look(this.tb.s, ph))) * abs(v); Fy -= S.recip * acc * w * w * 0.55 * cos(S.lean[c.bank] * RAD);
    }
    const bearing = mu * (load + 60 * S.n) * S.drag.pin + S.drag.oil * visc(this.To - 273) * abs(w) * (0.4 + 0.6 * this.film) * (1 - 0.4 * h.w.bearings), chains = this.bankHw.reduce((q, b) => q + (b.chain ? 1 : 0), 0);
    let Tf = ring + bearing + (S.drag.chain * chains) / S.lean.length + (h.oilPump ? 3.2e-7 * S.n * 0.6 * this.oilP : 0) + (h.waterPump && h.belt ? 8e-6 * w * w : 0) + S.drag.train + (this.jam ? this.jam * S.n * 0.5 : 0); if (this.rub !== undefined) Tf *= this.rub; // rub: friction turned up or down in the sandbox
    const Ts = this.starter && h.starter && h.flywheel && w < 32 ? S.crankT * (this.crankK ?? 1) * (1 - w / 32) : 0, Tb = (h.flywheel ? this.brake * tanh(w / 6) : 0) + (this.load ? this.load(w, dt) : 0), df = (Tf / J) * dt;
    let q = w + ((Ti - Tin + Ts - Tb) / J) * dt; q = abs(q) <= df ? 0 : q - Math.sign(q) * df;
    if (q === 0 && w !== 0 && this.jam > 5) this.seize('bearings', this.film < 0.5 ? 'Seized. With no oil film the bearings ran dry, dragged the crank to a stop and welded themselves to it.' : 'Seized. The oil got so hot that it thinned to nothing, and the bearings dragged the crank to a stop and welded themselves to it.');
    if (this.seized) q = 0; const dphi = (((w + q) / 2) * dt) / RAD; this.w = q;
    const c = this.cyc; c.Wi += Ti * dphi * RAD; c.Wf += Tf * abs(dphi) * RAD; c.ang += dphi; c.t += dt; this.Qf = (this.Qf || 0) + Tf * abs(q) * dt; this.Qb = (this.Qb || 0) + (mu > 0.02 ? mu * load * S.drag.pin * abs(q) * dt : 0);
    this.advance(dphi);
    const M = S.mount; this.vy += ((Fy - M.k * this.y - M.c * this.vy) / M.m) * dt; this.y += this.vy * dt; this.vroll += ((Tb - Ti - M.kr * this.roll - M.cr * this.vroll) / M.J) * dt; this.roll += this.vroll * dt;
  }
  advance(dphi) {
    const S = this.S, was = this.phi, ign = 720 - (S.diesel ? S.inject : this.advanceAngle()); let phi = was + dphi; this.odo += abs(dphi) / 360;
    if (phi >= 720) { phi -= 720; this.finish(); } if (phi < 0) phi += 720; this.phi = phi; for (let b = 0; b < this.cams.length; b++) this.camAt[b] = this.camOf(b); this.camPhi = this.camAt[0];
    for (const c of this.cyl) {
      const a = this.at(c, was), z = a + dphi; if (a < ign && z >= ign) this.light(c); if (z >= 720) this.turnOver(c);
      if (dphi > 0 && !this.tough && c.hw.piston && this.bankHw[c.bank].head) { const ph = this.at(c), top = this.look(this.tb.x, ph); if (top < S.valve.lift) { const L = this.liftsOf(c); for (const s of ['I', 'E']) if (!c.bent[s] && c.hw['valve' + s] && c.hw['spring' + s] && L[s] * S.meet > S.gap + top && abs(this.w) > 2) { c.bent[s] = true; this.w *= 0.5; this.damage(`valve${s}`, 1, c.i); this.onEvent(`The piston in cylinder ${c.i + 1} hit the ${s === 'I' ? 'intake' : 'exhaust'} valve and bent it. The valve timing is out.`); } } }
    }
    const v = this.cyl[this.watch], ph = this.at(v); this.p720[min(719, ph | 0)] = v.p; this.p = v.p; this.T = v.T; this.sparkAt = this.cyl[0].sparkAt;
  }
  // The moment a cylinder's spark jumps, or its injector opens
  light(c) {
    const h = c.hw; c.lit = false;
    if (this.S.diesel) { let q = this.ign && this.fuel > 0 && h.injector && this.hw.pump !== 0 ? this.rack * this.S.shot * (1 - 0.5 * h.w.injector) : 0; if (this.S.build) q = min(q, c.ma / 14.5 / 1.18); c.shot = c.dose = c.need = q; c.delay = 0; return; }
    const st = this.S.st || 14.7, lam = c.mf > 0 ? c.ma / c.mf / st : 99; if (c.i === this.watch) this.lambda = lam;
    if (!(this.ign && h.coil && h.plug && this.rpm < this.S.limit) || this.rand() < max(0, h.w.plug - 0.35) * 1.5) return;
    c.sparkAt = this.odo; if (!(lam > 0.55 && lam < 1.65) || c.mb > (c.ma + c.mf) * 0.75) return;
    const dil = c.mb / (c.ma + c.mf + c.mb); c.burn = { from: this.at(c), k: 0, dur: 46 + 50 * dil + 40 * max(0, lam - 1.05), mf: min(c.mf, c.ma / st) * (lam < 1 ? 0.97 : 0.985) }; c.lit = true;
  }
  // End of one cylinder's own cycle
  turnOver(c) {
    const o = c.out; o.imep = c.Wi / this.G.VD; o.peak = c.peak; o.fired = c.did; o.lambda = c.fuel > 1e-9 ? c.air / c.fuel / (this.S.diesel ? 14.5 : this.S.st || 14.7) : 0; if (this.S.knock) this.listen(c); this.cyc.air += c.air; this.cyc.fuel += c.fuel; this.cyc.fires = (this.cyc.fires || 0) + (c.did ? 1 : 0);
    if (this.ign && this.rpm > 400) c.miss += ((c.lit ? 0 : 1) - c.miss) * 0.15; c.unlit = c.fuel > 0 && !c.lit; c.Wi = 0; c.peak = 0; c.did = false; c.air = c.fuel = 0; if (c.i === this.watch) this.last720.set(this.p720);
  }
  finish() {
    const c = this.cyc, o = this.out, n = this.S.n, st = this.S.diesel ? 14.5 : this.S.st || 14.7;
    if (c.ang > 690 && c.ang < 750) {
      const Wb = c.Wi - c.Wf, mean = (c.ang * RAD) / c.t; o.torque = Wb / (4 * PI); o.friction = c.Wf / (4 * PI); o.imep = c.Wi / (this.G.VD * n); o.peak = max(...this.cyl.map((q) => q.out.peak)); o.rpm = (mean * 30) / PI; o.power = (o.torque * o.rpm) / 9549;
      o.ve = c.air / ((PATM * this.G.VD * n) / (R * 298)); o.fuel = c.fuel / c.t; o.eff = c.fuel > 1e-9 ? clamp(Wb / (c.fuel * (this.S.lhv || 43e6)), -1, 1) : 0; o.lambda = c.fuel > 1e-9 ? c.air / c.fuel / st : 0; o.fires = c.fires || 0; o.fired = o.fires > n * 0.3;
      const raw = this.cyl.filter((q) => q.unlit).length / n; this.soot = this.S.diesel ? clamp((1.45 - o.lambda) * 1.6, 0, 1) * (c.fuel > 1e-9 ? 1 : 0) : clamp(raw * 0.4 + clamp((0.9 - o.lambda) * 3, 0, 1) * (c.fuel > 0 ? 1 : 0), 0, 1); this.raw = raw;
      if (this.ign && this.rpm > 400) this.misfires = this.cyl.reduce((q, x) => q + x.miss, 0) / n; this.cycles++;
    }
    this.cyc = this.blank(); this.loosen();
  }

  gasOf(c, dt, ph, wd) {
    const S = this.S, { VD, VC, AP } = this.G, h = this.hw, g = c.hw; let nx = ph + wd; if (nx >= 720) nx -= 720; else if (nx < 0) nx += 720; const V = this.vol(ph), Vn = this.vol(nx);
    if (!this.sealed(c)) { c.p = PATM; c.T = 300; c.ma = (PATM * V) / (R * 300); c.mf = c.mb = 0; c.burn = null; this.pim += (PATM - this.pim) * 0.02; return; }
    const m = c.ma + c.mf + c.mb, T = c.T, p = (m * R * T) / V, fa = c.ma / m, ff = c.mf / m, fb = c.mb / m; let dU = -p * (Vn - V), da = 0, df = 0, db = 0; const cT = cv(T), cp = cT + R, cap = V / (R * T * 1.4);
    const L = this.liftsOf(c), v = S.valve, k = S.area || 1, AI = L.I > 0 ? min(2 * PI * v.rI * 0.92 * L.I, S.ports.I) * (S.cd || 0.70) : 0, AE = L.E > 0 ? min(2 * PI * v.rE * 0.92 * L.E, S.ports.E) * (S.cd || 0.66) : 0, vp = S.plenum; let out = 0;
    if (AI > 0) {
      const Tin = (this.Tin || 303) + 0.12 * (this.Tw - 293);
      if (c.pr > p) {
        const dm = min(orifice(AI, c.pr, Tin, p) * dt, (c.pr - p) * cap, (c.pr * S.runV) / (R * Tin) * 0.5), rich = !S.diesel && g.injector && h.intake && this.fuel > 0 && !(this.throttle < 0.02 && this.rpm > 1700) ? (((1 - 0.45 * g.w.injector) * (1 + 0.45 * h.w.filter * (this.throttle > 0.3 ? 1 : 0.3))) / (14.2 / 14.7 * (S.st || 14.7))) * this.mix : 0;
        const air = dm / (1 + rich * this.airShare()), f = dm - air; da += air; df += f; dU += dm * (cv(Tin) + R) * Tin; c.air += air; c.fuel += f; this.fuel = max(0, this.fuel - f / (S.rho || 0.745)); out = dm;
      } else { const dm = min(orifice(AI, p, T, c.pr) * dt, (p - c.pr) * cap); da -= dm * fa; df -= dm * ff; db -= dm * fb; dU -= dm * cp * T; out = -dm; }
    }
    if (AE > 0) {
      const pb = PATM + (this.back ?? (h.exhaust ? (S.backK || 0.085) * this.w * this.w * (1 + h.w.exhaust) : 0));
      if (p > pb) { const dm = min(orifice(AE, p, T, pb) * dt, (p - pb) * cap); da -= dm * fa; df -= dm * ff; db -= dm * fb; dU -= dm * cp * T; this.Qx = (this.Qx || 0) + dm * 1100 * max(0, T - this.Tx); this.mx = (this.mx || 0) + dm; this.hx = (this.hx || 0) + dm * T; }
      else { const dm = min(orifice(AE, pb, 700, p) * dt, (pb - p) * cap); db += dm; dU += dm * (cv(700) + R) * 700; }
    }
    // The runner: a pipe of air that takes time to get moving and time to stop, which is why an engine breathes best at one speed
    { const Tr = this.Tin || 303, n = max(1, ceil(dt / 1.2e-4)), h1 = dt / n, k1 = (R * Tr) / S.runV, k2 = (R * Tr) / vp; for (let i = 0; i < n; i++) { const pm = this.pim, rho = pm / (R * Tr); c.q += ((S.runA / S.runL) * (pm - c.pr) - (1.1 * c.q * abs(c.q)) / (rho * S.runA * S.runL * 2)) * h1; c.pr += (c.q * h1 - out / n) * k1; this.pim -= c.q * h1 * k2; } c.pr = clamp(c.pr, 5e3, 6e5); }
    const Al = this.leakOf(c); if (p > PATM) { const dm = min(orifice(Al, p, T, PATM) * dt, (p - PATM) * cap); da -= dm * fa; df -= dm * ff; db -= dm * fb; dU -= dm * cp * T; } else { const dm = min(orifice(Al, PATM, 310, p) * dt, (PATM - p) * cap); da += dm; dU += dm * (cv(310) + R) * 310; }
    // Diesel: the spray waits until the hot air sets light to it. How long that takes depends on pressure and temperature.
    if (S.diesel && c.shot > 0) {
      const f = min(c.shot, (c.dose * abs(wd)) / S.spray); c.shot = max(0, c.shot - f); if (c.shot < c.dose * 1e-6) c.shot = 0; df += f; c.fuel += f; this.fuel = max(0, this.fuel - f / 0.84);
    }
    if (S.diesel && c.need > 0 && !c.burn) { c.delay += ((dt * 1000 * pow(p / 1e5, 1.02)) / (3.45 * exp(2100 / T))) * (S.build && T < 720 ? exp((T - 720) / 25) : 1); if (c.delay >= 1) { c.burn = { from: ph, k: 0, dur: 38 + 34 * (c.need / S.shot), mf: c.need }; c.need = 0; c.lit = true; c.sparkAt = this.odo; } else if (ph > 60 && ph < 200) c.need = 0; }
    if (c.burn) {
      const b = c.burn; let d = ph + wd - b.from; if (d < -360) d += 720; const x = d / b.dur, q = d <= 0 ? 0 : 1 - exp(-5 * pow(min(1.15, x), S.diesel ? 1.9 : 3)), st = S.diesel ? 14.5 : S.st || 14.7, f = min(b.bang ? b.mf * 0.3 : (q - b.k) * b.mf, c.mf + df, (c.ma / st) * 0.93);
      if (f > 0) { dU += f * (S.lhv || (S.diesel ? 42.5e6 : 43.4e6)) * (this.energy ?? 1) * 0.94; df -= f; da -= f * st; db += f * (st + 1); } b.k = q; c.mfb = q; if (d > b.dur * 1.1) { c.burn = null; c.did = true; }
    } else if (AE > 0) c.mfb = 0;
    const Sp = (S.stroke * abs(this.w)) / PI, pm = 95 * pow((VD + VC) / V, 1.33), pk = p / 1000, gs = 2.28 * Sp + (c.burn || ph < 130 ? 0.0104 * max(0, pk - pm) : 0) + 0.4;
    const qw = 3.26 * this.B02 * pow(pk * gs, 0.8) * pow(max(250, T), -0.55) * (2.2 * AP + PI * S.bore * this.look(this.tb.x, ph)) * (T - this.Tw - 40) * dt; dU -= qw; this.Qw = (this.Qw || 0) + qw;
    const mn = max(1e-7, m + da + df + db), Tn = clamp(T + (dU - cT * T * (mn - m)) / (mn * cT), 180, 3400); c.ma = max(0, c.ma + da); c.mf = max(0, c.mf + df); c.mb = max(0, c.mb + db); let mm = c.ma + c.mf + c.mb; if (mm < 2e-7 * k) { c.ma += 2e-7 * k; mm = c.ma + c.mf + c.mb; } c.T = Tn; c.p = (mm * R * Tn) / Vn; if (S.knock && !S.diesel) this.endGas(c, ph, dt);
    if (c.i === 0) this.breathe(dt);
  }
  // Knock. The mixture the flame has not reached yet is squeezed and heated until it lights by itself. How long it
  // can stand that depends on its octane number, pressure and temperature (Douaud and Eyzat).
  endGas(c, ph, dt) {
    if (ph > 100 && ph < 540) return; if (!c.burn) { if (ph < 540) return; c.T0 = c.T; c.p0 = c.p; }
    const Tu = c.burn ? c.T0 * pow(c.p / c.p0, 0.26) : c.T; c.ripe = (c.ripe || 0) + (dt * 1000 * pow(c.p / PATM, 1.7)) / (KNOCK * 17.68 * pow((this.octane || 95) / 100, 3.402) * exp(3800 / Tu));
    if (c.ripe < 1 || c.banged) return; if (c.burn) { c.banged = 1 - c.mfb; if (c.mfb < 0.9) c.burn.bang = true; } else if (c.mf > 0 && this.ign && ph > 600) { c.banged = 1; c.lit = true; c.burn = { from: ph, k: 0, dur: 20, mf: min(c.mf, c.ma / (this.S.st || 14.7)) * 0.95 }; }
  }
  // A microphone on the block hears knock, and the ignition comes later until it stops
  listen(c) { const k = c.banged > 0.1 ? c.banged : 0; this.knocking += (k - this.knocking) * 0.12; this.retard = clamp(this.retard + (k ? 0.6 + 3 * k : -0.05), 0, 22); c.ripe = 0; c.banged = 0; }
  advanceAngle() { return this.S.knock ? clamp(9 + (this.rpm - 900) * 0.0014 - 9 * max(0, this.boost / PATM - 1) - this.retard, 2, 30) : super.advanceAngle(); }
  // Air into the shared manifold, once a slice
  breathe(dt) {
    const S = this.S, h = this.hw, vp = S.plenum, ang = this.throttle * 86 * RAD, up = this.boost * (h.filter ? 1 - (S.pull || 6e-7) * this.w * this.w * (0.3 + 3.2 * h.w.filter) * (S.diesel ? 1 : this.throttle) : 1);
    const open = h.intake ? (S.diesel ? S.throat : (S.throat * (1 - cos(ang)) + this.idleA) * 0.8 + 4e-5 * max(0, 0.8 - h.c.intake)) : 1.2e-3 * S.n, filterA = S.throat * (h.filter ? 0.94 * (1 - 0.72 * h.w.filter) : 1.15), A = 1 / sqrt(1 / open ** 2 + 1 / filterA ** 2);
    if (this.pim < up) this.pim += min((orifice(A, up, 300, this.pim) * dt * R * 303) / vp, (up - this.pim) * 0.8); else this.pim -= min((orifice(A, this.pim, 310, up) * dt * R * 310) / vp, (this.pim - up) * 0.8);
  }
  // The turbocharger: exhaust gas spins a turbine, the turbine spins a compressor, and the rotor takes time to speed up.
  turbo(dt) {
    const S = this.S, h = this.hw; if (!S.turbo) return; const f = min(1, dt / 0.08); this.mdot += ((this.mx || 0) / dt - this.mdot) * f; if (this.mx > 0) this.Te += (this.hx / this.mx - this.Te) * f; this.mx = this.hx = 0;
    if (!h.turbo) { this.Nt *= exp(-dt); this.boost += (PATM - this.boost) * f; this.back = 0; this.Tin = this.airT || 303; return; }
    const t = S.turbo, x = this.mdot * sqrt(max(300, this.Te)), pr = 1 + t.choke * x * x, Pt = 0.68 * this.mdot * 1150 * this.Te * (1 - pow(pr, -0.25)) * (1 - 0.6 * h.w.turbo) * (1 - 0.92 * clamp((this.boost - PATM - t.gate) / 0.2e5, 0, 1)), prc = 1 + t.lift * this.Nt * this.Nt, Pc = (this.mdot * 1005 * 300 * (pow(prc, 0.286) - 1)) / 0.70 + t.drag * this.Nt ** 3;
    this.Nt = sqrt(max(0, this.Nt ** 2 + ((Pt - Pc) * dt * 2) / t.J)); this.boost = PATM * min(prc, 5); this.back = (pr - 1) * PATM; this.Tin = (this.airT || 303) + (300 * (pow(prc, 0.286) - 1) * 0.35) / 0.70;
  }
  slow(dt) { super.slow(dt); this.turbo(dt); }
  settle(dt) {
    this.w = 0; this.rpm *= exp(-dt / 0.1); if (this.rpm < 1) this.rpm = 0; this.oilP *= exp(-dt / 0.6); if (this.oilP < 100) this.oilP = 0; const k = 1 - exp(-dt / 0.5), o = this.out;
    for (const c of this.cyl) { const V = this.vol(this.at(c)), m = c.ma + c.mf + c.mb, f = 1 + (((PATM * V) / (R * c.T) - m) / m) * k; c.ma *= f; c.mf *= f; c.mb *= f; c.T += (this.Tw - c.T) * k; c.pr += (PATM - c.pr) * k; c.q = 0; c.p = ((c.ma + c.mf + c.mb) * R * c.T) / V; c.burn = null; c.mfb = c.miss = c.need = c.shot = 0; c.out.imep = c.out.peak = 0; c.out.fired = false; }
    this.p = this.cyl[this.watch].p; this.pim += (PATM - this.pim) * k; this.boost += (PATM - this.boost) * k; this.Nt *= exp(-dt / 1.5); this.back = 0; this.mdot = this.mx = this.hx = 0; this.y *= exp(-dt * 8); this.roll *= exp(-dt * 8); this.vy = this.vroll = 0;
    if (o.torque || o.rpm) Object.assign(o, { torque: 0, power: 0, friction: 0, fuel: 0, eff: 0, imep: 0, peak: 0, ve: 0, fires: 0, fired: false }); this.cyc = this.blank(); this.idleI = 0; this.misfires = 0; this.soot = this.raw = 0; this.heat(dt);
  }
  nudge(deg) {
    if (!this.canTurn || this.turning) return false; const n = ceil(abs(deg)), d = deg / n, w = Math.sign(deg) * 1.6, dt = abs((d * RAD) / w); this.blocked = false;
    for (let i = 0; i < n && !this.blocked; i++) {
      const next = wrap720(this.phi + d);
      for (const c of this.cyl) if (c.hw.piston && this.bankHw[c.bank].head) { const L = this.liftsOf(c, next, this.bankHw[c.bank].chain ? wrap720(next + this.cams[c.bank]) : this.camAt[c.bank]); if (max(c.hw.valveI ? L.I : 0, c.hw.valveE ? L.E : 0) * this.S.meet > this.S.gap + this.look(this.tb.x, this.at(c, next))) this.blocked = true; }
      if (this.blocked) break; for (const c of this.cyl) { this.w = w; this.gasOf(c, dt, this.at(c), d); c.burn = null; c.need = c.shot = 0; c.Wi = 0; }
      this.phi = next; for (let b = 0; b < this.cams.length; b++) this.camAt[b] = this.camOf(b); this.camPhi = this.camAt[0];
    }
    this.w = 0; this.cyc = this.blank(); return true;
  }
}
