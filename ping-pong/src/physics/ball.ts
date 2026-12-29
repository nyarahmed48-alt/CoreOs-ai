import { BALL_R, DRAG_K, G, LIFT_K, SPIN_TAU } from './constants';
import { clone, copy, v3, type V3 } from './vec';

export interface Ball {
  pos: V3; vel: V3; spin: V3;
  /** Multiplies the Magnus force. 1 is a real ball; only Arcade specials change it. */
  lift: number;
}

export const makeBall = (pos = v3(), vel = v3(), spin = v3()): Ball => ({ pos, vel, spin, lift: 1 });
export const cloneBall = (b: Ball): Ball => ({ pos: clone(b.pos), vel: clone(b.vel), spin: clone(b.spin), lift: b.lift });
export const copyBall = (o: Ball, b: Ball): Ball => { copy(o.pos, b.pos); copy(o.vel, b.vel); copy(o.spin, b.spin); o.lift = b.lift; return o; };

/**
 * Gravity + quadratic drag + Magnus lift, written into `out`.
 * Lift uses Cl = 1 / (2 + v / (r*w)), the usual fit for spinning balls: it is
 * linear for light spin and saturates for heavy spin, so loops dip but never loop the loop.
 */
export function acceleration(v: V3, w: V3, out: V3, lift = 1): V3 {
  const speed = Math.hypot(v.x, v.y, v.z);
  const d = -DRAG_K * speed;
  out.x = d * v.x;
  out.y = d * v.y - G;
  out.z = d * v.z;
  // w x v : its length is |w_perp| * |v|
  const cx = w.y * v.z - w.z * v.y;
  const cy = w.z * v.x - w.x * v.z;
  const cz = w.x * v.y - w.y * v.x;
  const c = Math.hypot(cx, cy, cz);
  if (c > 1e-6 && speed > 1e-3) {
    const wPerp = c / speed;
    const cl = 1 / (2 + speed / (BALL_R * wPerp));
    const k = (lift * LIFT_K * cl * speed * speed) / c;
    out.x += k * cx;
    out.y += k * cy;
    out.z += k * cz;
  }
  return out;
}

const a0 = v3();
const a1 = v3();
const mid = v3();

/** Midpoint velocity update. Returns the average velocity of the step in `avg`; position is left to the caller. */
export function integrateVelocity(b: Ball, dt: number, avg: V3): void {
  const v = b.vel;
  acceleration(v, b.spin, a0, b.lift);
  mid.x = v.x + a0.x * dt * 0.5;
  mid.y = v.y + a0.y * dt * 0.5;
  mid.z = v.z + a0.z * dt * 0.5;
  acceleration(mid, b.spin, a1, b.lift);
  avg.x = mid.x; avg.y = mid.y; avg.z = mid.z;
  v.x += a1.x * dt; v.y += a1.y * dt; v.z += a1.z * dt;
  const s = 1 - dt / SPIN_TAU;
  b.spin.x *= s; b.spin.y *= s; b.spin.z *= s;
}

const avgV = v3();
/** Free flight with no collisions, used by the aim solver. */
export function flightStep(b: Ball, dt: number): void {
  integrateVelocity(b, dt, avgV);
  b.pos.x += avgV.x * dt; b.pos.y += avgV.y * dt; b.pos.z += avgV.z * dt;
}
