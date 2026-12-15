// Vehicle dynamics: bicycle model with load transfer, combined-slip tyres, engine torque curve and gearbox.
// Frame: three.js, +Y up. heading h: forward = (cos h, 0, -sin h), right = (sin h, 0, cos h). Steer > 0 = left.
const G = 9.81;

export class Vehicle {
  constructor(spec, geo, tune = {}) {
    this.spec = spec; this.geo = geo;            // geo: { wb, a, b, r, halfL, halfW }
    this.x = 0; this.z = 0; this.h = 0; this.vx = 0; this.vz = 0; this.r = 0;
    this.u = 0; this.w = 0; this.ax = 0; this.ay = 0;
    this.gear = 1; this.mode = 'D'; this.rpm = spec.idle || 0; this.shiftT = 0;
    this.steer = 0; this.throttle = 0; this.brake = 0; this.hand = 0;
    this.slip = 0; this.spin = 0; this.damage = 0; this.fuel = 1; this.revCut = 0; this.shifted = 0;
    this.surf = 1; this.surfRoll = 0; this.tyreT = 30; this.wear = 1; this.engT = 45; this.align = 0; this.lockF = 0; this.blip = 0; this.kick = 0;
    this.manual = false; this.aids = { tc: 1, abs: 1, esc: 1 }; this.grip = 1; this.tcA = 0; this.absA = 0; this.escA = 0; this.lastLong = 0;
    this.setTune(tune);
  }
  setTune(t) {
    const s = this.spec;
    this.power = s.kw * 1000 * (1 + (t.engine || 0));
    this.torque = s.nm * (1 + (t.engine || 0) * 0.85);
    this.mu = s.mu * (1 + (t.tyres || 0));
    this.brakeK = s.brake * (1 + (t.brakes || 0));
    this.mass = s.mass * (1 - (t.weight || 0));
    this.stiff = 1 + (t.stiff || 0);              // suspension: -0.3 soft .. +0.4 stiff
    this.bias = 0.65 + (t.bias || 0);              // front brake share
    this.finalK = 1 + (t.final || 0);              // shorter (+) or longer (-) final drive
    this.rollF = s.rollF ?? (s.drive === 'FWD' ? 0.58 : s.drive === 'RWD' ? 0.5 : 0.54);
    this.arb = (s.arb || 1) * (1 + (t.stiff || 0) * 0.8);
    const { a, b } = this.geo;
    this.I = this.mass * a * b * 1.1;
  }
  get speed() { return Math.hypot(this.vx, this.vz); }
  get ratio() { return this.mode === 'R' ? -Math.max(this.spec.gears[0], 3.2) : this.spec.gears[this.gear - 1]; }
  engineTorque(rpm) {
    const s = this.spec;
    if (s.sound === 'ev') return Math.min(this.torque, this.power / Math.max(1, rpm * Math.PI / 30));
    const x = rpm / s.redline;
    let t = this.torque * Math.max(0.35, 1 - (x - 0.55) ** 2 * 1.6);
    if (s.sound === 'diesel') t = this.torque * Math.max(0.4, 1 - (x - 0.4) ** 2 * 2.2);
    return Math.min(t, this.power / Math.max(1, rpm * Math.PI / 30));
  }
  step(dt) { const n = 4; for (let i = 0; i < n; i++) this.sub(dt / n); }
  sub(dt) {
    const s = this.spec, g = this.geo, m = this.mass;
    const ch = Math.cos(this.h), sh = Math.sin(this.h);
    const fx = ch, fz = -sh, rx = sh, rz = ch;
    let u = this.vx * fx + this.vz * fz, w = this.vx * rx + this.vz * rz;
    const spd = Math.hypot(u, w);
    // speed-sensitive steering lock
    const lock = s.lock / (1 + spd * spd / (2400 * (s.lockKeep || 1)));   // keeps more lock at speed: sharp turn-in on the motorway
    const delta = Math.max(-1, Math.min(1, this.steer * (s.steerGain || 1))) * lock;   // steerGain > 1: twitchy rack, less wheel for the same turn
    // gearbox
    const wheelRpm = Math.abs(u) / g.r * 60 / (2 * Math.PI);
    const ratio = this.ratio;
    const fin = s.final * this.finalK;
    let rpm = wheelRpm * Math.abs(ratio) * fin;
    const idle = s.idle || 0;
    const idleC = idle * (this.engT < 60 ? 1.25 - (this.engT - 45) / 60 : 1);
    if (s.sound !== 'ev' && rpm < idleC * 1.3) rpm = Math.max(rpm, idleC + this.throttle * (s.redline * 0.45) * (this.mode === 'N' ? 1.6 : 1));
    this.shiftT = Math.max(0, this.shiftT - dt);
    if (this.mode === 'D' && !this.manual && s.gears.length > 1 && this.shiftT <= 0) {
      const sh = s.shift || 0.22, lower = this.gear > 1 ? wheelRpm * s.gears[this.gear - 2] * fin : 0;
      // part-throttle shifts early, full throttle holds to the limiter; flooring it kicks down
      const up = this.throttle > 0.85 ? 0.95 : 0.55 + this.throttle * 0.4;
      if (rpm > s.redline * up && this.gear < s.gears.length && this.throttle > 0.05) { this.gear++; this.shiftT = sh; this.shifted = 1; }
      else if (this.gear > 1 && this.throttle > 0.9 && rpm < s.redline * 0.6 && lower < s.redline * 0.86) { this.gear--; this.shiftT = sh * 0.8; this.shifted = -1; this.blip = 0.3; this.kick = 1; }
      else if (this.gear > 1 && lower < s.redline * (this.throttle > 0.5 ? 0.7 : 0.45)) { this.gear--; this.shiftT = sh * 0.7; this.shifted = -1; this.blip = 0.2; }
    }
    this.blip = Math.max(0, this.blip - dt);
    if (this.blip > 0 && this.shiftT > 0) rpm = Math.max(rpm, this.rpm + (s.redline * 0.15));   // rev-matched downshift
    this.rpm += (Math.min(rpm, s.redline * 1.02) - this.rpm) * Math.min(1, dt * 18);
    // engine force
    let drive = 0;
    const fuelOk = this.fuel > 0;
    if (this.mode !== 'N' && this.shiftT <= 0 && fuelOk) {
      let thr = this.throttle;
      if (this.rpm >= s.redline) { this.revCut = 0.08; }
      if (this.revCut > 0) { this.revCut -= dt; thr *= 0.1; }
      const heat = this.engT > 112 ? Math.max(0.35, 1 - (this.engT - 112) / 25) : 1;   // limp mode when overheating
      const T = this.engineTorque(Math.max(this.rpm, idle || 300)) * thr * (1 - this.damage * 0.5) * heat;
      drive = T * ratio * fin * 0.88 / g.r;
      // launch: cap force at low speed so the drive split shows as wheelspin
    }
    // aero / rolling
    const drag = 0.5 * 1.2 * s.cda * u * Math.abs(u);
    const roll = (0.013 + this.surfRoll) * m * G * Math.tanh(u * 2);
    const down = (s.down || 0) * u * u * 0.6;
    // loads with longitudinal transfer
    const W = m * G + down;
    let Nf = W * g.b / g.wb - m * this.ax * s.cg / g.wb;
    let Nr = W * g.a / g.wb + m * this.ax * s.cg / g.wb;
    Nf = Math.max(Nf, W * 0.15); Nr = Math.max(Nr, W * 0.15);
    // longitudinal forces per axle
    const split = s.drive === 'FWD' ? 1 : s.drive === 'RWD' ? 0 : 0.4;
    let Fxf = drive * split, Fxr = drive * (1 - split);
    const bk = this.brake * this.brakeK * m * G * 1.5 * Math.tanh(u * 3);   // strong brakes; ABS keeps it at the grip limit
    Fxf -= bk * this.bias; Fxr -= bk * (1 - this.bias);
    if (this.hand > 0) Fxr -= this.hand * m * G * 0.5 * Math.tanh(u * 3);
    // tyre temperature and wear, road surface, front lift at speed
    const tT = this.tyreT, tg = tT < 65 ? 0.94 + 0.06 * Math.max(0, tT - 15) / 50 : tT > 115 ? Math.max(0.78, 1 - (tT - 115) / 90) : 1;
    const base = 1.2 * this.mu * this.grip * this.surf * tg * (0.88 + 0.12 * this.wear);   // 1.2: grippier road tyres all round
    // lateral load transfer: the axle carrying more of the roll moment loses grip (load sensitivity)
    const track = g.halfW * 1.7, dN = Math.abs(m * this.ay * s.cg / track);
    const lsF = Math.max(0.8, 1 - 0.2 * (dN * this.rollF / Math.max(Nf * 0.5, 1)) ** 2);
    const lsR = Math.max(0.8, 1 - 0.2 * (dN * (1 - this.rollF) / Math.max(Nr * 0.5, 1)) ** 2);
    const lift = s.down ? 1 : 1 - Math.min(0.07, spd * spd / 36000);
    const muF = base * lsF * lift, muR = base * lsR * (this.hand > 0 ? 0.5 : 1.3);   // rear a touch grippier: planted, not tail-happy (handbrake still slides)
    this.lsF = lsF; this.lsR = lsR;
    const capF = muF * Nf, capR = muR * Nr;
    // --- driver aids
    let tcA = 0, absA = 0, escA = 0;
    if (this.aids.esc && Math.abs(u) > 4) {
      const rk = u * Math.tan(delta) / g.wb, rmax = muR * G / Math.abs(u);
      const target = Math.max(-rmax, Math.min(rmax, rk));
      const over = Math.abs(this.r) - Math.abs(target);
      if (over > 0.12 || Math.abs(Math.atan2(w + this.r * g.b, Math.abs(u))) > 0.14) {
        escA = 1; this.r += (target - this.r) * Math.min(1, dt * 4);
        if (drive > 0) { Fxf *= 0.5; Fxr *= 0.5; }
      }
    }
    if (this.aids.tc && drive > 0) {
      const lat = 1 - 0.5 * this.slip;
      if (Fxf > capF * 0.95 * lat) { Fxf = capF * 0.95 * lat; tcA = 1; }
      if (Fxr > capR * 0.92 * lat) { Fxr = capR * 0.92 * lat; tcA = 1; }
    }
    if (this.aids.abs && this.brake > 0.05 && Math.abs(u) > 2) {
      if (-Fxf * Math.sign(u) > capF * 0.97) { Fxf = -Math.sign(u) * capF * 0.97; absA = 1; }
      if (this.hand <= 0 && -Fxr * Math.sign(u) > capR * 0.97) { Fxr = -Math.sign(u) * capR * 0.97; absA = 1; }
    }
    this.tcA = Math.max(tcA, this.tcA - dt * 3); this.absA = Math.max(absA, this.absA - dt * 3); this.escA = Math.max(escA, this.escA - dt * 3);
    let spinF = 0, spinR = 0;
    // without ABS a hard stop locks the fronts and the car ploughs straight on
    const lockedF = this.brake > 0.05 && Math.abs(u) > 1.5 && -Fxf * Math.sign(u) > capF * 1.02;
    this.lockF += ((lockedF ? 1 : 0) - this.lockF) * Math.min(1, dt * 20);
    if (Math.abs(Fxf) > capF) { spinF = Math.abs(Fxf) - capF; Fxf = Math.sign(Fxf) * capF; }
    if (Math.abs(Fxr) > capR) { spinR = Math.abs(Fxr) - capR; Fxr = Math.sign(Fxr) * capR; }
    // lateral (slip angles)
    const uu = Math.max(Math.abs(u), 2.5);
    const wf = w - this.r * g.a, wr = w + this.r * g.b;
    const af = Math.atan2(wf, uu) + (delta + this.align * this.damage) * Math.sign(u || 1);
    const ar = Math.atan2(wr, uu);
    const tyre = (alpha, N, mu, used) => {
      const left = Math.sqrt(Math.max(0.05, 1 - (used / (mu * N)) ** 2));
      return -mu * N * left * Math.sin(1.32 * Math.atan(10 * alpha));   // gentler fall-off past the peak: less snap into a slide
    };
    const Fyf = tyre(af, Nf, muF, Fxf) * (1 - 0.75 * this.lockF), Fyr = tyre(ar, Nr, muR, Fxr);
    const cd = Math.cos(delta), sd = Math.sin(delta);
    const FX = Fxr + Fxf * cd + Fyf * sd - drag - roll * (this.brake > 0 || this.throttle < 0.05 ? 1.3 : 1);
    const FYf = -Fxf * sd + Fyf * cd;
    const FY = Fyr + FYf;
    const tau = -FYf * g.a + Fyr * g.b;
    // integrate
    const axW = (fx * FX + rx * FY) / m, azW = (fz * FX + rz * FY) / m;
    this.vx += axW * dt; this.vz += azW * dt;
    this.r += tau / this.I * dt;
    // low-speed stabilisation: blend to kinematic bicycle
    u = this.vx * fx + this.vz * fz; w = this.vx * rx + this.vz * rz;
    const k = Math.max(0, 1 - Math.abs(u) / 5);
    if (k > 0) {
      const rk = u * Math.tan(delta) / g.wb;
      this.r += (rk - this.r) * k * Math.min(1, dt * 12);
      w *= 1 - k * Math.min(1, dt * 10);
      if (Math.abs(u) < 0.15 && this.throttle < 0.05 && Math.abs(drive) < 1) u *= 0.8;
      this.vx = fx * u + rx * w; this.vz = fz * u + rz * w;
    }
    this.h += this.r * dt;
    this.x += this.vx * dt; this.z += this.vz * dt;
    this.ax += (FX / m - this.ax) * Math.min(1, dt * 8);
    this.ay += (FY / m - this.ay) * Math.min(1, dt * 8);
    this.u = u; this.w = w;
    this.slip = Math.min(1, Math.max(Math.abs(ar) > 0.12 ? (Math.abs(ar) - 0.12) * 4 : 0, Math.abs(af) > 0.14 ? (Math.abs(af) - 0.14) * 3 : 0,
      (spinF + spinR) / (m * G) * 2, this.hand > 0 && Math.abs(u) > 3 ? 0.6 : 0, this.brake > 0.8 && Math.abs(u) > 8 && (Fxf + Fxr) < -0.95 * (capF + capR) ? 0.5 : 0));
    this.spin += u / g.r * dt;
    // tyre heat: slip and cornering load warm them, airflow cools them; sliding wears them
    const amb = 20 - (1 - this.grip) * 25;
    this.tyreT += dt * (this.slip * 55 + Math.abs(this.ay) * 0.9 + Math.abs(this.ax) * 0.45 + spd * 0.05 - (this.tyreT - amb) * (0.018 + spd * 0.0009));
    this.wear = Math.max(0.25, this.wear - dt * (this.slip * 0.00025 + spd * 0.0000004) * (this.surf < 0.9 ? 1.5 : 1));
    // coolant: warms to 90 °C; a damaged radiator under load overheats
    if (s.sound !== 'ev') {
      const load = 0.3 + this.throttle * this.rpm / s.redline;
      const target = this.fuel > 0 ? 90 + Math.max(0, this.damage - 0.3) * 75 * load + (spd < 1 ? 3 : 0) : 20;
      this.engT += (target - this.engT) * dt * (this.engT < target ? 0.012 + load * 0.01 : 0.02);
    } else this.engT = 40;
    // fuel
    const s2 = this.spec;
    this.fuel = Math.max(0, this.fuel - dt * (0.000012 + this.throttle * s2.kw * 0.00000045));
  }
  // Suspension: sprung body (heave, pitch, roll) on four spring/damper corners. road(x, z) -> road height.
  // Soft, lightly damped so bumps, braking and cornering are felt in the cabin.
  suspend(dt, road) {
    const s = this.sus || (this.sus = { z: 0, vz: 0, p: 0, vp: 0, r: 0, vr: 0, w: [0, 0, 0, 0], wl: null });
    const g = this.geo, m = this.mass, soft = this.spec.soft || 1;
    const om = 2 * Math.PI * 1.65 / soft * Math.sqrt(this.stiff || 1), K = m * om * om / 4, C = 2 * (this.spec.damp ?? 0.42) * Math.sqrt(K * m / 4);   // firmer, better damped: settles in one wave
    const Ip = m * g.a * g.b * 0.9, Ir = m * g.halfW * g.halfW * 0.6, hcg = this.spec.cg * 0.55;
    const fx = Math.cos(this.h), fz = -Math.sin(this.h), rx = -fz, rz = fx, yw = g.halfW * 0.82;
    const cx = [g.a, g.a, -g.b, -g.b], cy = [-yw, yw, -yw, yw];
    const rd = [0, 0, 0, 0];
    const amp = this.spec.bumpAmp || 1;   // stiff-legged cars feel the road harder
    for (let i = 0; i < 4; i++) rd[i] = amp * road(this.x + fx * cx[i] + rx * cy[i], this.z + fz * cx[i] + rz * cy[i]);
    const vr = s.wl ? rd.map((v, i) => (v - s.wl[i]) / Math.max(dt, 1e-3)) : [0, 0, 0, 0];
    s.wl = rd; s.w = rd;
    const n = 3, h = dt / n;
    for (let k = 0; k < n; k++) {
      let F = 0, Mp = m * this.ax * hcg, Mr = -m * this.ay * hcg - ((this.arb || 1) - 1) * 4 * K * yw * yw * s.r;
      for (let i = 0; i < 4; i++) {
        const zc = s.z + s.p * cx[i] - s.r * cy[i], vc = s.vz + s.vp * cx[i] - s.vr * cy[i];
        const f = Math.max(-m * 2.4, K * (rd[i] - zc) + C * (vr[i] - vc));
        F += f; Mp += f * cx[i]; Mr -= f * cy[i];
      }
      s.vz += F / m * h; s.vp += Mp / Ip * h; s.vr += Mr / Ir * h;
      s.z += s.vz * h; s.p += s.vp * h; s.r += s.vr * h;
    }
    // progressive bump stops: soft cushion near the limits instead of a hard clamp
    const tv = this.spec.travel || 1, cush = (v, lim) => { const a = Math.abs(v), k = lim * 0.75; return a <= k ? v : Math.sign(v) * (k + (lim - k) * Math.tanh((a - k) / (lim - k))); };
    s.z = cush(s.z, 0.16 * tv); s.p = cush(s.p, 0.12 * tv); s.r = cush(s.r, 0.09 * tv);
    return s;
  }
}

// Speed bumps: { x, z, fx, fz, hw } -> 12 cm hump, 0.9 m long (thick rubber cushions). Fine road texture adds a few millimetres.
export function roadHeight(bumps, x, z) {
  let h = 0.0035 * Math.sin(x * 2.9 + z * 1.3) * Math.sin(z * 3.7 - x * 0.9) + 0.002 * Math.sin(x * 11.3 + z * 7.1);
  for (const b of bumps) {
    const dx = x - b.x, dz = z - b.z, al = dx * b.fx + dz * b.fz;
    if (al > -0.45 && al < 0.45 && Math.abs(-dx * b.fz + dz * b.fx) < b.hw) h += 0.12 * Math.pow(Math.cos(al * Math.PI / 0.9), 0.6);
  }
  return h;
}
