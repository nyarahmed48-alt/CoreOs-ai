import { BALL_R } from './constants';
import type { Ball } from './ball';
import type { V3 } from './vec';

export interface Surface {
  /** Restitution at low speed. */
  e: number;
  /** Restitution lost per m/s of normal impact speed. */
  eDrop: number;
  /** Coulomb friction. */
  mu: number;
  /** 1 = the contact point stops dead (rolls); above 1 = grippy rubber throws the ball back sideways. */
  grip: number;
}

/** e = 0.93 at drop-test speed gives the ITTF 24-26 cm rebound from 30 cm once drag is counted. */
export const TABLE: Surface = { e: 0.945, eDrop: 0.008, mu: 0.26, grip: 1 };
export const FLOOR: Surface = { e: 0.78, eDrop: 0.012, mu: 0.4, grip: 1 };
export const NET: Surface = { e: 0.12, eDrop: 0, mu: 0.45, grip: 1 };
export const NET_CORD: Surface = { e: 0.38, eDrop: 0.01, mu: 0.3, grip: 1 };
export const STEEL: Surface = { e: 0.6, eDrop: 0.01, mu: 0.3, grip: 1 };
export const BARRIER: Surface = { e: 0.35, eDrop: 0.01, mu: 0.5, grip: 1 };
export const RUBBER: Surface = { e: 0.82, eDrop: 0.008, mu: 1.1, grip: 1.45 };

/**
 * Impulse between the ball (thin hollow sphere, I = 2/3 m r^2) and a surface.
 * `n` points from the surface to the ball. The friction impulse couples spin and
 * speed: it acts on the slip velocity at the contact point, so topspin is turned
 * into forward speed, backspin eats it, and brushing rubber creates spin.
 * Returns the normal impact speed.
 */
export function resolveContact(b: Ball, n: V3, sv: V3, s: Surface): number {
  const v = b.vel, w = b.spin;
  const rx = v.x - sv.x, ry = v.y - sv.y, rz = v.z - sv.z;
  const vn = rx * n.x + ry * n.y + rz * n.z;
  if (vn >= 0) return 0;
  const impact = -vn;
  const e = Math.max(0.05, s.e - s.eDrop * impact);
  const jn = (1 + e) * impact;
  // slip velocity at the contact point: rel_t + w x (-R n)
  const px = -BALL_R * n.x, py = -BALL_R * n.y, pz = -BALL_R * n.z;
  const ux = rx - vn * n.x + (w.y * pz - w.z * py);
  const uy = ry - vn * n.y + (w.z * px - w.x * pz);
  const uz = rz - vn * n.z + (w.x * py - w.y * px);
  const u = Math.hypot(ux, uy, uz);
  let fx = 0, fy = 0, fz = 0;
  if (u > 1e-6) {
    // 0.4 = 1 / (1 + m r^2 / I): impulse per unit mass that stops the slip
    const jt = Math.min(s.mu * jn, s.grip * 0.4 * u);
    fx = (-ux / u) * jt; fy = (-uy / u) * jt; fz = (-uz / u) * jt;
  }
  v.x += n.x * jn + fx; v.y += n.y * jn + fy; v.z += n.z * jn + fz;
  const k = 1 / ((2 / 3) * BALL_R * BALL_R);
  w.x += (py * fz - pz * fy) * k;
  w.y += (pz * fx - px * fz) * k;
  w.z += (px * fy - py * fx) * k;
  return impact;
}
