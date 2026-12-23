import { ROPE } from '../config';

/** Combined stiffness of n ropes of free length L (k = E·A/L, in series with the hitch springs). */
export function ropeStiffness(n: number, L: number): number {
  if (n <= 0) return 0;
  return n / (L / (ROPE.E * ROPE.area) + 1 / ROPE.termination);
}
export function ropeDamping(k: number): number {
  return 2 * ROPE.zeta * Math.sqrt(k * ROPE.refMass);
}
