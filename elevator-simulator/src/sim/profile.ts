/** Jerk-limited motion reference that can be re-targeted at any moment. */

/** Distance needed to stop from speed v ≥ 0 with acceleration a, within limits am and jm. */
export function stopDistance(v: number, a: number, am: number, jm: number): number {
  if (v <= 0) return 0;
  let x = 0;
  if (a > 0) {
    const t = a / jm;
    x = v * t + (a * t * t) / 2 - (jm * t ** 3) / 6;
    v += (a * a) / (2 * jm);
    a = 0;
  }
  const a0 = -a;
  const v0 = v + (a0 * a0) / (2 * jm);
  if (v < (a0 * a0) / (2 * jm)) return x; // already braking harder than required
  const t0 = a0 / jm;
  const done = v0 * t0 - (jm * t0 ** 3) / 6;
  const full = v0 >= (am * am) / jm ? (v0 / 2) * (v0 / am + am / jm) : v0 * Math.sqrt(v0 / jm);
  return x + full - done;
}

export class MotionRef {
  x = 0; v = 0; a = 0; j = 0;

  reset(x: number, v = 0, a = 0) { this.x = x; this.v = v; this.a = a; this.j = 0; }

  /** Advance toward a position target. Returns true once settled on it. */
  toPosition(target: number, vmax: number, am: number, jm: number, dt: number): boolean {
    let s = Math.sign(target - this.x) || 1;
    if (Math.abs(this.v) > 1e-3) s = Math.sign(this.v);
    const dist = (target - this.x) * s;
    const v = this.v * s, a = this.a * s;
    if (Math.abs(dist) < 0.0015 && Math.abs(v) < 0.02) { this.reset(target); return true; }
    const ok = (u: number) => {
      const a1 = Math.max(-am, Math.min(am, a + u * dt));
      const v1 = v + a1 * dt;
      if (v1 + (a1 > 0 ? (a1 * a1) / (2 * jm) : 0) > vmax) return false;
      return stopDistance(v1, a1, am, jm) <= dist - v1 * dt;
    };
    this.apply(this.pick(ok, jm), s, am, dt);
    if (this.v * s < 0) { this.v = 0; this.a = 0; }
    return false;
  }

  /** Advance toward a speed target. */
  toSpeed(target: number, am: number, jm: number, dt: number) {
    const s = Math.sign(target - this.v) || 1;
    const gap = (target - this.v) * s, a = this.a * s;
    if (gap < 0.002 && Math.abs(a) < jm * dt * 2) { this.v = target; this.a = 0; this.x += this.v * dt; return; }
    const ok = (u: number) => {
      const a1 = Math.max(-am, Math.min(am, a + u * dt));
      return a1 * dt + (a1 > 0 ? (a1 * a1) / (2 * jm) : 0) <= gap;
    };
    this.apply(this.pick(ok, jm), s, am, dt);
  }

  private pick(ok: (u: number) => boolean, jm: number) {
    if (ok(jm)) return jm;
    if (!ok(-jm)) return -jm;
    let lo = -jm, hi = jm;
    for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; }
    return lo;
  }

  private apply(u: number, s: number, am: number, dt: number) {
    const a1 = Math.max(-am, Math.min(am, this.a * s + u * dt)) * s;
    this.j = (a1 - this.a) / dt;
    this.a = a1;
    this.v += a1 * dt;
    this.x += this.v * dt;
  }
}
