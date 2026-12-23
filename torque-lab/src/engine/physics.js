// Single-cylinder four-stroke petrol engine, solved from the gas up.
// Nothing here is an animation: crank speed is whatever the gas pressure, friction,
// inertia, starter and brake add up to. No three.js, so it can be tested on its own.
//
// Crank angle phi runs 0 to 720 degrees. 0 is top dead centre at the start of the power
// stroke: 0-180 power, 180-360 exhaust, 360-540 intake, 540-720 compression.
const { PI, sin, cos, sqrt, abs, min, max, exp, pow, tanh, ceil } = Math;
const RAD = PI / 180, R = 287, PATM = 101325, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const SPEC = {
  bore: 0.084, stroke: 0.090, rod: 0.150,
  gasket: 0.0012, squish: 0.0015, dome: 0.0726, // chamber roof is a spherical cap of this radius
  valve: { tilt: 16 * RAD, x: 0.020, rI: 0.0175, rE: 0.0150, lift: 0.009 },
  cam: { base: 0.021, H: 1.09, t2: 0.786, a2: 0.021, a1: 0.0543, I: 468, E: 252 },
  recip: 0.62, inertia: 0.012, flywheel: 0.125, // kg, kg m2, kg m2
  idle: 950, limit: 6200, tank: 1.0, oil: 1.1, coolant: 1.6,
};
const CR = SPEC.stroke / 2, L = SPEC.rod, AP = (PI * SPEC.bore ** 2) / 4;
const CAPH = SPEC.dome - sqrt(SPEC.dome ** 2 - (SPEC.bore / 2) ** 2);
export const VD = AP * SPEC.stroke;
export const VC = (PI * CAPH ** 2 * (3 * SPEC.dome - CAPH)) / 3 + AP * (SPEC.gasket + SPEC.squish);
export const RATIO = 1 + VD / VC;

// Height of the gudgeon pin above the crank centre, from the crank angle, throw and rod length.
export const pinHeight = (a) => CR * cos(a) + sqrt(L * L - (CR * sin(a)) ** 2);
export const rodAngle = (a) => Math.asin((CR * sin(a)) / L);
export const drop = (a) => CR + L - pinHeight(a);         // distance below top dead centre
export const dDrop = (a) => CR * sin(a) + (CR * CR * sin(a) * cos(a)) / sqrt(L * L - (CR * sin(a)) ** 2);
const ddDrop = (a) => { const h = 1e-4; return (dDrop(a + h) - dDrop(a - h)) / (2 * h); };
export const volume = (a) => VC + AP * drop(a);

// Cam lift as a function of cam angle from the nose (radians). Constant-acceleration flanks, chosen so
// the lobe is convex everywhere and a flat bucket follows it exactly.
export function camLift(u) {
  const c = SPEC.cam; u = abs(u);
  if (u < c.t2) return SPEC.valve.lift - 0.5 * c.a2 * u * u;
  return u < c.H ? 0.5 * c.a1 * (c.H - u) ** 2 : 0;
}
export function camSlope(u) {
  const c = SPEC.cam, s = Math.sign(u); u = abs(u);
  return u < c.t2 ? -c.a2 * u * s : u < c.H ? -c.a1 * (c.H - u) * s : 0;
}
const wrap720 = (d) => ((d % 720) + 720) % 720;
export const liftAt = (phi, centre) => { let d = wrap720(phi - centre); if (d > 360) d -= 720; return camLift((d / 2) * RAD); };
// Vertical gap between a closed valve and the piston crown at top dead centre.
const VGAP = 0.0083;

// Compressible flow through an orifice (kg/s) from pressure pu, temperature Tu to pd.
const G = 1.35, PCR = pow(2 / (G + 1), G / (G - 1)), CHOKE = sqrt(G) * pow(2 / (G + 1), (G + 1) / (2 * (G - 1)));
function orifice(A, pu, Tu, pd) {
  if (A <= 0 || pu <= pd) return 0;
  const pr = pd / pu, k = (A * pu) / sqrt(R * Tu);
  if (pr <= PCR) return k * CHOKE;
  const a = pow(pr, 1 / G);
  return k * sqrt(((2 * G) / (G - 1)) * a * (a - pr));
}
const BORE02 = pow(SPEC.bore, -0.2);
const cv = (T) => 700 + 0.11 * T;
const visc = (T) => clamp(0.0125 * exp(-(T - 90) / 30), 0.0025, 0.4); // engine oil, Pa s

// What the assembly reports about the hardware. Every entry has a physical effect below.
export const sound = () => ({
  crank: 1, piston: 1, flywheel: 1, starter: 1, head: 1, chain: 1, camI: 1, camE: 1, springI: 1, springE: 1, valveI: 1, valveE: 1, bucketI: 1, bucketE: 1,
  plug: 1, coil: 1, injector: 1, intake: 1, exhaust: 1, filter: 1, gasket: 1, liner: 1, rings: [1, 1, 1], oilPump: 1, sump: 1, drain: 1, waterPump: 1, belt: 1, hoses: 1,
  shells: 1, tensioner: 1,
  // wear and dirt, 0 good to 1 finished
  w: { rings: 0, liner: 0, seats: 0, gasket: 0, plug: 0, filter: 0, injector: 0, bearings: 0, oilPump: 0, waterPump: 0, piston: 0, cams: 0, exhaust: 0 },
  // clamping force of each bolted joint, 0 loose to 1 at specified torque
  c: { head: 1, rod: 1, sump: 1, water: 1, hoses: 1, intake: 1, ladder: 1, exhaust: 1, oilPump: 1, pulley: 1, main: 1, flywheel: 1 },
});

export class EngineSim {
  constructor() {
    this.hw = sound();
    this.onEvent = () => {};
    this.damage = () => {};       // (what, amount): tells the assembly a part has worn or broken
    this.ign = false; this.starter = false; this.throttle = 0; this.brake = 0; this.heatRate = 1; this.ambient = 293;
    this.p720 = new Float32Array(720).fill(PATM); this.last720 = new Float32Array(720).fill(PATM);
    this.reset();
  }
  reset() {
    this.phi = 0; this.w = 0; this.cam = 0;             // crank angle (deg), crank speed (rad/s), cam phase error (crank deg)
    this.camPhi = 0;
    this.seized = null; this.bent = { I: false, E: false };
    this.fuel = SPEC.tank; this.oil = SPEC.oil; this.coolant = SPEC.coolant;
    this.Tw = this.Tc = this.To = this.Tb = this.ambient; this.Tx = this.ambient;
    this.film = 1; this.loose = 0; this.odo = 0;
    this.fillCylinder(); this.pim = PATM; this.idleA = 1.1e-5; this.idleI = 0;
    this.burn = null; this.p = PATM; this.mfb = 0;
    this.y = this.vy = this.roll = this.vroll = 0;
    this.rpm = 0; this.oilP = 0; this.flow = 0; this.fuelRate = 0; this.oilBurn = 0; this.steam = 0; this.soot = 0;
    this.cyc = this.blank(); this.out = { torque: 0, power: 0, imep: 0, peak: 0, friction: 0, ve: 0, fuel: 0, eff: 0, lambda: 0, fired: false };
    this.misfires = 0; this.cycles = 0; this.seed = 7; this.quiet = 0; this.sparkAt = -99;
  }
  blank() { return { Wi: 0, Wf: 0, peak: 0, fuel: 0, air: 0, ang: 0, t: 0, fired: false, lit: false, Qw: 0 }; }
  fillCylinder() { const V = volume(this.phi * RAD); this.T = 300; this.ma = (PATM * V) / (R * 300); this.mf = 0; this.mb = 0; }
  rand() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  get running() { return this.w > 40 && this.out.fired; }
  get turning() { return abs(this.w) > 1e-3; }
  get inertia() { return SPEC.inertia + (this.hw.flywheel ? SPEC.flywheel : 0); }
  get canTurn() { return !!this.hw.crank && !this.seized; }
  lifts() {
    const h = this.hw, c = this.camPhi, k = 0.35 + 0.65 * h.c.ladder;
    const one = (s) => {
      if (!h['valve' + s]) return SPEC.valve.lift;          // no valve at all: the port is simply open
      if (!h['spring' + s]) return 0.006;                   // nothing to pull it shut, so it hangs open
      const l = h['cam' + s] && h['bucket' + s] ? liftAt(c, SPEC.cam[s]) * k * (1 - 0.25 * h.w.cams) : 0;
      return this.bent[s] ? max(l, 0.0022) : l;
    };
    return h.head ? { I: one('I'), E: one('E') } : { I: 0, E: 0 };
  }
  // Leak paths out of the cylinder, as an equivalent hole (m2).
  leaks() {
    const h = this.hw, w = h.w; let a = 6e-8;
    a += (h.rings[0] ? 0 : 5e-6) + (h.rings[1] ? 0 : 3e-6) + (h.rings[0] || h.rings[1] ? 0 : 1.2e-5);
    a += 2.9e-6 * w.rings ** 2 + 2.1e-6 * w.liner ** 2 + 2e-6 * w.seats ** 2 + 1.5e-6 * w.piston ** 2;
    if (!h.plug) a += 1.1e-4;
    if (!h.gasket) a += 1.6e-5;
    a += 7e-6 * w.gasket ** 2 + 4e-5 * max(0, 0.8 - h.c.head);
    if (!h.head || !h.piston || !h.liner) a = 0.004;
    return a;
  }

  // Advance real time dt (seconds). Split so that no slice covers more than two degrees or 0.1 ms.
  step(dt) {
    if (dt <= 0) return;
    const n = max(1, ceil((abs(this.w) * dt) / (2 * RAD)), ceil(dt / 1e-4));
    if (!this.turning && !this.starter && !this.pushing) { this.settle(dt); return; }
    const h = dt / n;
    for (let i = 0; i < n; i++) this.slice(h);
    this.slow(dt);
  }

  slice(dt) {
    const a = this.phi * RAD, h = this.hw, lift = this.lifts();
    this.gas(dt, a, lift);
    // --- forces on the crank ---
    const xd = dDrop(a), xdd = ddDrop(a), linked = h.piston;
    const Fgas = linked ? (this.p - PATM) * AP : 0, mr = linked ? SPEC.recip : 0;
    const acc = xd * 0 + xdd * this.w * this.w, Fin = -mr * acc;
    const Frod = Fgas + Fin, side = abs(Frod * Math.tan(rodAngle(a)));
    // Oil film: full film slides on liquid, no film drags metal on metal.
    const mu = 0.0035 * this.film + 0.13 * (1 - this.film), muR = 0.055 + 0.22 * (1 - this.film) + 0.1 * clamp((this.Tw - 480) / 60, 0, 3);
    const nr = h.rings.reduce((s, r) => s + (r ? 1 : 0), 0);
    const Fr = linked ? muR * (nr * 150 + 2.6e-4 * max(0, this.p - PATM)) + (0.02 + 0.2 * (1 - this.film)) * side : 0;
    const ring = Fr * abs(xd);
    const load = abs(Frod) + 60, bearing = mu * load * 0.026 + 0.21 * visc(this.To - 273) * abs(this.w) * (0.4 + 0.6 * this.film) * (1 - 0.4 * h.w.bearings);
    const train = (h.chain ? 0.55 : 0) + (h.oilPump ? 3.2e-7 * this.oilP : 0) + (h.waterPump && h.belt ? 5e-6 * this.w * this.w : 0) + 0.25;
    let Tf = ring + bearing + train;
    if (this.jam) Tf += this.jam;
    const J = this.inertia + mr * xd * xd;
    const Ti = Frod === 0 ? 0 : Fgas * xd, Tin = mr * xd * xdd * this.w * this.w;
    let Ts = 0;
    if (this.starter && h.starter && h.flywheel) Ts = this.w < 34 ? 190 * (1 - this.w / 34) : 0;
    const Tb = h.flywheel ? this.brake * tanh(this.w / 6) : 0, drive = Ti - Tin + Ts + (this.pushing || 0) - Tb;
    // Friction can stop the crank but never drive it.
    let w = this.w + (drive / J) * dt; const df = (Tf / J) * dt;
    w = abs(w) <= df ? 0 : w - Math.sign(w) * df;
    // Bearings hot enough to drag the crank to a stop have picked up on it: once still, they weld
    if (w === 0 && this.w !== 0 && this.jam > 5) this.seize('bearings', 'Seized. With no oil film the bearings ran dry, dragged the crank to a stop and welded themselves to it.');
    if (this.seized) w = 0;
    this.accel = (w - this.w) / dt;
    const dphi = (((this.w + w) / 2) * dt) / RAD; this.w = w;
    // --- bookkeeping ---
    const c = this.cyc; c.Wi += Ti * dphi * RAD; c.Wf += Tf * abs(dphi) * RAD; c.peak = max(c.peak, this.p); c.ang += dphi; c.t += dt;
    this.Qf = (this.Qf || 0) + Tf * abs(w) * dt; this.Qb = (this.Qb || 0) + (mu > 0.02 ? mu * load * 0.026 * abs(w) * dt : 0);
    this.advance(dphi, lift);
    // Engine on rubber mounts, shaken by the unbalanced piston and the torque reaction.
    const M = 34, Fy = -mr * xdd * w * w * 0.55, ks = 9.5e4;
    this.vy += ((Fy - ks * this.y - 420 * this.vy) / M) * dt; this.y += this.vy * dt;
    this.vroll += (((-Ti + Tb) - 900 * this.roll - 5 * this.vroll) / 0.55) * dt; this.roll += this.vroll * dt;
  }

  // Moves the crank by dphi degrees and handles everything tied to position.
  advance(dphi, lift) {
    const h = this.hw, was = this.phi; let phi = was + dphi;
    const ign = 720 - this.advanceAngle();
    if (was < ign && phi >= ign) this.spark();
    if (phi >= 720) { phi -= 720; this.finish(); }
    if (phi < 0) phi += 720;
    this.phi = phi;
    if (h.chain) this.camPhi = wrap720(phi + this.cam);
    this.p720[min(719, phi | 0)] = this.p;
    this.odo += abs(dphi) / 360;
    // A valve still open when the piston arrives gets bent.
    if (h.head && h.piston && lift) {
      const gap = VGAP + drop(phi * RAD);
      for (const s of ['I', 'E']) if (!this.bent[s] && h['valve' + s] && h['spring' + s] && lift[s] * 0.961 > gap && abs(this.w) > 2) {
        this.bent[s] = true; this.w *= 0.4; this.damage('valve' + s, 1);
        this.onEvent(`The piston hit the ${s === 'I' ? 'intake' : 'exhaust'} valve and bent it. The valve timing is out.`);
      }
    }
  }
  advanceAngle() { return clamp(9 + (this.rpm - 900) * 0.0075, 6, 28); }
  spark() {
    const h = this.hw, lam = this.mf > 0 ? this.ma / this.mf / 14.7 : 99;
    this.cyc.lit = false; this.lambda = lam;
    const live = this.ign && h.coil && h.plug && this.rpm < SPEC.limit;
    if (!live) return;
    if (this.rand() < max(0, h.w.plug - 0.35) * 1.5) return;     // worn or fouled plug: the spark sometimes fails to jump
    this.sparkAt = this.odo;
    if (!(lam > 0.55 && lam < 1.65) || this.mb > (this.ma + this.mf) * 0.75) return;
    const dil = this.mb / (this.ma + this.mf + this.mb);
    this.burn = { from: this.phi, k: 0, dur: 46 + 50 * dil + 40 * max(0, lam - 1.05), mf: min(this.mf, this.ma / 14.7) * (lam < 1 ? 0.97 : 0.985) };
    this.cyc.lit = true;
  }
  // Fraction of the charge burned, from the Wiebe function.
  wiebe(d) { return d <= 0 ? 0 : 1 - exp(-5 * pow(min(1.15, d), 3)); }

  gas(dt, a, lift) {
    const h = this.hw, V = volume(a), Vn = volume(a + this.w * dt);
    let m = this.ma + this.mf + this.mb, T = this.T;
    let p = (m * R * T) / V;
    if (!h.head || !h.piston || !h.liner) { this.p = PATM; this.T = 300; this.ma = (PATM * V) / (R * 300); this.mf = this.mb = 0; this.burn = null; this.pim += (PATM - this.pim) * 0.1; return; }
    let dU = -p * (Vn - V), dma = 0, dmf = 0, dmb = 0;
    const fa = this.ma / m, ff = this.mf / m, fb = this.mb / m, cp = cv(T) + R;
    const leave = (dm) => { dma -= dm * fa; dmf -= dm * ff; dmb -= dm * fb; dU -= dm * cp * T; };
    // Mass that would level the two pressures; a slice never moves more than that.
    const cap = (dp) => (abs(dp) * V) / (R * T * 1.4);
    // Intake valve
    const v = SPEC.valve, AI = min(2 * PI * v.rI * 0.92 * lift.I, 4.6e-4) * 0.70, AE = min(2 * PI * v.rE * 0.92 * lift.E, 3.7e-4) * 0.66;
    if (AI > 0) {
      const Tin = 303 + 0.12 * (this.Tw - 293);
      if (this.pim > p) {
        const dm = min(orifice(AI, this.pim, Tin, p) * dt, cap(this.pim - p));
        const rich = h.injector && h.intake && this.fuel > 0 && !(this.throttle < 0.02 && this.rpm > 1700) ? (1 - 0.45 * h.w.injector) * (1 + 0.45 * h.w.filter * (this.throttle > 0.3 ? 1 : 0.3)) / 14.2 : 0;
        const air = dm / (1 + rich * this.airShare()); const f = dm - air;
        dma += air; dmf += f; dU += dm * (cv(Tin) + R) * Tin; this.cyc.air += air; this.cyc.fuel += f;
        this.fuel = max(0, this.fuel - f / 0.745); // litres; the density of petrol is 0.745 kg/l
        this.pim -= (dm * R * Tin) / 7e-4;
      } else { const dm = min(orifice(AI, p, T, this.pim) * dt, cap(p - this.pim)); leave(dm); this.pim += (dm * R * 320) / 7e-4; }
    }
    // Exhaust valve
    if (AE > 0) {
      const pb = PATM + (h.exhaust ? 2.2 * this.w * this.w * 0.06 * (1 + h.w.exhaust) : 0);
      if (p > pb) { const dm = min(orifice(AE, p, T, pb) * dt, cap(p - pb)); leave(dm); this.Qx = (this.Qx || 0) + dm * 1100 * max(0, T - this.Tx); this.puff = (this.puff || 0) + dm; }
      else { const dm = min(orifice(AE, pb, 700, p) * dt, cap(pb - p)); dmb += dm; dU += dm * (cv(700) + R) * 700; }
    }
    // Leaks past rings, seats, gasket or an empty plug hole
    const Al = this.leaks();
    if (p > PATM) { const dm = min(orifice(Al, p, T, PATM) * dt, cap(p - PATM)); leave(dm); }
    else { const dm = min(orifice(Al, PATM, 310, p) * dt, cap(PATM - p)); dma += dm; dU += dm * (cv(310) + R) * 310; }
    // Combustion
    if (this.burn) {
      const b = this.burn; let d = this.phi - b.from; if (d < -360) d += 720;
      const k = this.wiebe(d / b.dur), f = min((k - b.k) * b.mf, this.mf);
      if (f > 0) { dU += f * 43.4e6 * 0.94; dmf -= f; dma -= f * 14.7; dmb += f * 15.7; }
      b.k = k; this.mfb = k; if (d > b.dur * 1.1) { this.burn = null; this.cyc.fired = true; }
    } else if (AE > 0) this.mfb = 0;
    // Heat lost to the walls (Woschni)
    const Sp = (SPEC.stroke * abs(this.w)) / PI, pm = 95 * pow((VD + VC) / V, 1.33), pk = p / 1000;
    const gasSpeed = 2.28 * Sp + (this.burn || this.phi < 130 ? 0.0104 * max(0, pk - pm) : 0) + 0.4;
    const hc = 3.26 * BORE02 * pow(pk * gasSpeed, 0.8) * pow(max(250, T), -0.55);
    const area = 2.2 * AP + PI * SPEC.bore * drop(a), q = hc * area * (T - this.Tw - 40) * dt;
    dU -= q; this.Qw = (this.Qw || 0) + q;
    // New state
    const mn = max(1e-7, m + dma + dmf + dmb), c = cv(T);
    T = clamp(T + (dU - c * T * (mn - m)) / (mn * c), 180, 3400);
    this.ma = max(0, this.ma + dma); this.mf = max(0, this.mf + dmf); this.mb = max(0, this.mb + dmb);
    m = this.ma + this.mf + this.mb; if (m < 2e-7) this.ma += 2e-7;
    this.T = T; this.p = ((this.ma + this.mf + this.mb) * R * T) / Vn;
    // Throttle and intake pipe
    const ang = this.throttle * 86 * RAD, At = (9.6e-4 * (1 - cos(ang)) + this.idleA) * 0.8;
    const up = PATM * (h.filter ? 1 - 0.0000006 * this.w * this.w * (0.3 + 3.2 * h.w.filter) * this.throttle : 1), open = h.intake ? At + 2.5e-5 * max(0, 0.8 - h.c.intake) : 1.2e-3;
    const filterA = h.filter ? 9e-4 * (1 - 0.72 * h.w.filter) : 1.1e-3, Aeff = 1 / sqrt(1 / open ** 2 + 1 / filterA ** 2);
    if (this.pim < up) this.pim += min((orifice(Aeff, up, 300, this.pim) * dt * R * 303) / 7e-4, (up - this.pim) * 0.8);
    else this.pim -= min((orifice(Aeff, this.pim, 310, PATM) * dt * R * 310) / 7e-4, (this.pim - up) * 0.8);
  }
  // Air that sneaks in past a loose manifold joint never met the injector.
  airShare() { const x = max(0, 0.8 - this.hw.c.intake) * 2.5e-5, A = 9.6e-4 * (1 - cos(this.throttle * 86 * RAD)) + this.idleA; return A / (A + x); }

  // End of a 720 degree cycle: publish averages.
  finish() {
    const c = this.cyc, o = this.out;
    if (c.ang > 700 && c.ang < 740) {
      const Wb = c.Wi - c.Wf, mean = c.ang * RAD / c.t; // rad/s over the cycle
      o.torque = Wb / (4 * PI); o.friction = c.Wf / (4 * PI); o.imep = c.Wi / VD; o.peak = c.peak; o.rpm = (mean * 30) / PI;
      o.power = (o.torque * o.rpm) / 9549;
      o.ve = c.air / ((PATM * VD) / (R * 298)); o.fuel = c.fuel / c.t; o.eff = c.fuel > 1e-9 ? clamp(Wb / (c.fuel * 43.4e6), -1, 1) : 0;
      o.lambda = c.fuel > 1e-9 ? c.air / c.fuel / 14.7 : 0; o.fired = c.fired;
      this.soot = c.fuel > 0 && !c.lit ? 0.3 : clamp((0.9 - o.lambda) * 3, 0, 1) * (c.fuel > 0 ? 1 : 0);
      if (this.ign && this.rpm > 500) this.misfires += ((c.lit ? 0 : 1) - this.misfires) * 0.1;
      this.cycles++;
    }
    this.last720.set(this.p720); this.cyc = this.blank();
    this.loosen();
  }
  // Rod bolts that were never tightened work loose, and then the big end lets go.
  loosen() {
    const h = this.hw; if (!h.piston) return;
    if (h.c.rod < 0.5) { this.loose += (0.5 - h.c.rod) * (this.rpm / 2500) ** 2; if (this.loose > 150) this.seize('rod', 'A connecting-rod bolt worked loose and the big end jammed. The rod is bent.'); }
    else this.loose = 0;
  }
  seize(why, text) { if (this.seized) return; this.seized = why; this.w = 0; this.burn = null; this.damage(why, 1); this.onEvent(text); }

  // Slower things: speed reading, oil pressure, temperatures, wear, idle control.
  slow(dt) {
    const h = this.hw, now = (this.w * 30) / PI, k = 1 - exp(-dt / 0.12);
    this.rpm += (now - this.rpm) * k; if (!this.turning) this.rpm = 0;
    // Idle air valve: proportional and integral on speed
    if (this.ign && this.out.fired && this.rpm > 300 && this.throttle < 0.02) {
      const e = (SPEC.idle - this.rpm) / 1000; this.idleI = clamp(this.idleI + e * dt * 1.1e-5, -1.0e-5, 4.0e-5); this.idleA = clamp(1.5e-5 + this.idleI + e * 1.6e-5, 1e-6, 9e-5);
    } else if (this.throttle >= 0.02) this.idleA += (1.5e-5 + max(0, this.idleI) - this.idleA) * k; else this.idleA = 2.8e-5;
    // Oil pump: flow against bearing clearance, capped by the relief valve
    const pick = h.sump && this.oil > 0.25 ? clamp((this.oil - 0.25) / 0.2, 0, 1) : 0, gap = 1 + 2.6 * h.w.bearings + (h.shells ? 0 : 6);
    const want = h.oilPump ? min(4.4e5, (165 * max(0, this.rpm) * pow(visc(this.To - 273) / 0.0125, 0.45) * pick * (1 - 0.75 * h.w.oilPump) * (0.3 + 0.7 * h.c.oilPump)) / gap) : 0;
    this.oilP += (want - this.oilP) * (1 - exp(-dt / 0.35));
    const fed = this.oilP > 3e4 || abs(this.w) < 1;
    this.film = clamp(this.film + (fed ? dt / 0.8 : -dt / (abs(this.w) > 60 ? 9 : 30)), 0, 1);
    this.heat(dt, dt);
    if (this.jam && this.Tb < 440 && this.Tw < 500) this.jam = 0;
    this.wearDown(dt);
  }
  settle(dt) {
    this.w = 0; this.rpm *= exp(-dt / 0.1); if (this.rpm < 1) this.rpm = 0; this.oilP *= exp(-dt / 0.6); if (this.oilP < 100) this.oilP = 0;
    const V = volume(this.phi * RAD), m0 = (PATM * V) / (R * this.T);   // trapped pressure bleeds away past the rings
    const k = 1 - exp(-dt / 0.5), m = this.ma + this.mf + this.mb, f = 1 + ((m0 - m) / m) * k; this.ma *= f; this.mf *= f; this.mb *= f;
    this.T += (this.Tw - this.T) * k; this.p = ((this.ma + this.mf + this.mb) * R * this.T) / V; this.pim += (PATM - this.pim) * k;
    this.y *= exp(-dt * 8); this.roll *= exp(-dt * 8); this.vy = this.vroll = 0; this.burn = null; this.mfb = 0;
    if (this.out.torque || this.out.rpm) Object.assign(this.out, { torque: 0, power: 0, friction: 0, fuel: 0, eff: 0, imep: 0, peak: 0, ve: 0, fired: false });
    this.cyc = this.blank(); this.idleI = 0; this.misfires = 0; this.soot = 0;
    this.heat(dt, dt);
  }
  heat(dt) {
    const h = this.hw, H = dt * this.heatRate, scale = this.heatRate, amb = this.ambient;
    const Qw = (this.Qw || 0) * scale, Qf = (this.Qf || 0) * scale, Qx = (this.Qx || 0) * scale, Qb = (this.Qb || 0) * scale; this.Qw = this.Qf = this.Qx = this.Qb = 0;
    // Coolant loop
    const lvl = clamp(this.coolant / SPEC.coolant, 0, 1), pump = h.waterPump && h.belt ? clamp(this.rpm / 2200, 0, 1.6) * (1 - 0.85 * h.w.waterPump) * (0.2 + 0.8 * h.c.pulley) : 0;
    this.flow = h.hoses ? pump * clamp(lvl * 1.6 - 0.4, 0, 1) : 0;
    const wet = clamp(lvl * 1.4, 0, 1), hA = wet * (90 + 420 * min(1.2, this.flow)), stat = clamp((this.Tc - 353) / 10, 0, 1);
    const Cw = 3900, Cc = 300 + 5900 * lvl, Co = 200 + 1500 * clamp(this.oil / SPEC.oil, 0, 1);
    const n = max(1, ceil(H / 0.5)), s = H / n;
    for (let i = 0; i < n; i++) {
      const toC = hA * (this.Tw - this.Tc), toO = 28 * (this.Tw - this.To);
      this.Tw += (Qw / n + (Qf * 0.35) / n - (toC + toO + 5 * (this.Tw - amb)) * s) / Cw;
      this.Tc += ((toC - (3 + 300 * this.flow * stat) * (this.Tc - amb)) * s) / Cc;
      this.To += ((Qf * 0.65) / n + (toO + (1 + 13 * this.film) * (this.Tb - this.To) - 9 * (this.To - amb)) * s) / Co;
      this.Tb += (Qb / n + (3 + 23 * this.film) * (this.To - this.Tb) * s) / 190;
      this.Tx += (Qx * 0.3 / n - (1.6 * (this.Tx - amb) + 2.0e-9 * (this.Tx ** 4 - amb ** 4)) * s) / 480;
    }
    // Boiling carries water away as steam
    this.steam = 0;
    if (lvl > 0.01 && this.Tc > 381) { const over = (this.Tc - 381) * Cc, dm = min(over / 2.26e6, this.coolant); this.coolant -= dm; this.Tc = 381; this.steam = dm / max(dt, 1e-6); }
    if (lvl <= 0.01) this.Tc += (this.Tw - this.Tc) * min(1, H * 0.02);
    const drip = (c, r) => max(0, 0.7 - c) * r * dt;
    if (!h.hoses || !h.waterPump || !h.head || !h.liner || !h.gasket) this.coolant = max(0, this.coolant - 0.35 * dt); else this.coolant = max(0, this.coolant - drip(h.c.hoses, 0.03) - drip(h.c.water, 0.02) - 2e-4 * h.w.gasket ** 2 * (this.turning ? 1 : 0) * H);
    if (!h.sump || !h.drain) this.oil = max(0, this.oil - 0.22 * dt); else this.oil = max(0, this.oil - drip(h.c.sump, 0.006) - drip(h.drain, 0.02));
    const burnt = this.turning ? (h.w.rings ** 2 * 1.2 + h.w.liner ** 2 + (h.rings[2] ? 0 : 3) + (h.rings[0] || h.rings[1] ? 0 : 2)) * this.rpm * 2.4e-9 : 0;
    this.oil = max(0, this.oil - burnt * H); this.oilBurn = clamp(burnt * 1.2e5, 0, 1);
  }
  wearDown(dt) {
    const h = this.hw, H = dt * this.heatRate, dry = 1 - this.film, n = this.rpm / 3000;
    if (!h.crank) return;
    if (dry > 0.05) { this.damage('bearings', dry * n * H * 0.02); this.damage('rings', dry * n * H * 0.008); }
    if (!h.filter && this.rpm > 300) this.damage('rings', n * H * 2e-4);
    if (this.Tw > 470) { this.damage('gasket', ((this.Tw - 470) / 60) * H * 0.03); if (h.w.gasket < 0.5 && !this.warned) { this.warned = true; this.onEvent('Overheating. The cylinder head is past 200 °C and the head gasket is starting to fail.'); } } else if (this.Tw < 440) this.warned = false;
    if (this.Tb > 455) this.jam = (this.Tb - 455) * 1.2;
    if (this.Tb > 530) this.seize('bearings', 'Seized. With no oil film, the bearings got hot enough to weld themselves to the crankshaft.');
    if (this.Tw > 555) this.seize('piston', 'Seized. The piston expanded until it jammed in the cylinder.');
  }

  // Turn the crank by hand, by an exact angle. Only when stopped. The gas still compresses and leaks.
  nudge(deg) {
    if (!this.canTurn || this.turning) return false;
    const n = ceil(abs(deg) * 2), d = deg / n, w = Math.sign(deg) * 1.6;
    for (let i = 0; i < n; i++) { const lift = this.lifts(); this.w = w; this.gas(abs(d * RAD / w), this.phi * RAD, lift); this.burn = null; this.advanceQuiet(d); }
    this.w = 0; this.cyc = this.blank(); return true;
  }
  advanceQuiet(d) {
    let next = this.phi + d; const h = this.hw;
    if (h.head && h.piston) { const l = this.liftsAt(wrap720(next)); const gap = VGAP + drop(next * RAD); if (max(h.valveI ? l.I : 0, h.valveE ? l.E : 0) * 0.961 > gap) { this.blocked = true; return; } }
    this.blocked = false; next = wrap720(next); this.phi = next; if (h.chain) this.camPhi = wrap720(next + this.cam);
    this.p720[min(719, next | 0)] = this.p;
  }
  liftsAt(phi) { const was = this.camPhi; if (this.hw.chain) this.camPhi = wrap720(phi + this.cam); const l = this.lifts(); this.camPhi = was; return l; }
  // While paused in mid-run, move on by an exact crank angle at the speed the engine already has.
  stepAngle(deg) {
    if (!this.turning) return this.nudge(deg);
    if (deg < 0) return false;
    let left = deg, guard = 0;
    while (left > 1e-6 && this.turning && guard++ < 20000) { const dt = min(1e-4, (min(1, left) * RAD) / max(1, abs(this.w))), was = this.phi; this.slice(dt); this.slow(dt); let d = this.phi - was; if (d < -360) d += 720; left -= max(d, 1e-5); }
    return true;
  }
  get stroke() { return ['Power', 'Exhaust', 'Intake', 'Compression'][min(3, (this.phi / 180) | 0)]; }
}
