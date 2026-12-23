// Fixed-timestep simulation, separate from rendering. Bodies keep their previous
// state so the renderer can interpolate between steps.
export const STEP = 1 / 120;
const G = 9.81;

// Drives x toward a target with limited speed and acceleration, like a geared motor.
export class Drive {
  constructor(x, vmax, amax, min = -Infinity, max = Infinity) {
    Object.assign(this, { x, p: x, v: 0, target: x, vmax, amax, min, max });
  }
  set(t) { this.target = Math.max(this.min, Math.min(this.max, t)); }
  jump(t) { this.set(t); this.x = this.p = this.target; this.v = 0; }
  step(dt) {
    this.p = this.x;
    const e = this.target - this.x;
    if (Math.abs(e) < 1e-5 && Math.abs(this.v) < this.amax * dt * 1.5) { this.x = this.target; this.v = 0; return; }
    // Fastest speed from which it can still brake to a stop at the target.
    const want = Math.sign(e) * Math.min(this.vmax, Math.sqrt(2 * this.amax * 0.9 * Math.abs(e)));
    const dv = Math.max(-this.amax * dt, Math.min(this.amax * dt, want - this.v));
    this.v += dv;
    let nx = this.x + this.v * dt;
    if ((this.target - nx) * e < 0 && Math.abs(this.v) < this.amax * dt * 3) { nx = this.target; this.v = 0; }
    this.x = nx;
  }
  at(a) { return this.p + (this.x - this.p) * a; }
  get moving() { return this.x !== this.p || this.v !== 0 || this.x !== this.target; }
}

// Hook on a chain under a travelling trolley: a pendulum with a moving pivot and
// changing length.  L*th'' = -g sin(th) - a cos(th) - 2 L' th' - drag
export class Hoist {
  constructor() {
    this.trolley = new Drive(-1.6, 0.45, 0.7, -3.6, 1.9);
    this.chain = new Drive(1.05, 0.28, 0.9, 0.45, 2.85);
    this.th = this.pth = 0; this.w = 0;
  }
  step(dt) {
    const v0 = this.trolley.v;
    this.trolley.step(dt); this.chain.step(dt);
    const a = (this.trolley.v - v0) / dt, L = this.chain.x + 0.12;
    this.pth = this.th;
    const acc = (-G * Math.sin(this.th) - a * Math.cos(this.th) - 2 * this.chain.v * this.w) / L - 0.35 * this.w;
    this.w += acc * dt;
    this.th += this.w * dt;
    if (!this.trolley.moving && Math.abs(this.th) < 4e-4 && Math.abs(this.w) < 1.2e-3) { this.th = this.w = 0; }
  }
  angle(a) { return this.pth + (this.th - this.pth) * a; }
  get moving() { return this.trolley.moving || this.chain.moving || this.th !== 0 || this.pth !== 0; }
}

// Soldering iron: electrical heater, heat capacity and loss to air.
export class Iron {
  constructor() { this.on = false; this.set = 350; this.T = 21; this.power = 0; }
  step(dt) {
    const e = this.set - this.T;
    this.power = this.on ? Math.max(0, Math.min(70, e * 4 + (this.set - 21) * 0.045)) : 0;
    // 70 W element, 5.2 J/K tip and element, 0.045 W/K loss.
    this.T += ((this.power - (this.T - 21) * 0.045) / 5.2) * dt;
  }
  get moving() { return this.on ? Math.abs(this.set - this.T) > 0.6 : this.T > 21.6; }
}
