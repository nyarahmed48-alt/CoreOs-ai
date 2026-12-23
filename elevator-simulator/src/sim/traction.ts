/** Euler–Eytelwein limit: ropes grip while T1/T2 ≤ e^(μα). */
export const tractionLimit = (mu: number, wrapDeg: number) => Math.exp((mu * wrapDeg * Math.PI) / 180);

export interface TractionResult { slipping: boolean; ropeSpeed: number; s1: number; s2: number; }

/**
 * Find the rope speed on the sheave. The rope is treated as massless where it wraps the sheave, so
 * while slipping its speed is whatever keeps the tensions exactly at the friction limit.
 * Tensions are linear in rope speed: S1 = a1 + c1·u, S2 = a2 − c2·u.
 * `clamp` is the rope brake force, which adds to what the sheave can hold.
 */
export function solveTraction(
  a1: number, c1: number, a2: number, c2: number, sheaveSpeed: number, limit: number, clamp: number,
): TractionResult {
  const S1 = (u: number) => Math.max(0, a1 + c1 * u);
  const S2 = (u: number) => Math.max(0, a2 - c2 * u);
  let s1 = S1(sheaveSpeed), s2 = S2(sheaveSpeed);
  if (s1 <= limit * s2 + clamp && s2 <= limit * s1 + clamp) return { slipping: false, ropeSpeed: sheaveSpeed, s1, s2 };
  let u: number;
  if (s1 > limit * s2 + clamp) {
    u = (limit * a2 + clamp - a1) / (c1 + limit * c2);
    if (a2 - c2 * u < 0) u = (clamp - a1) / c1;
    u = Math.min(u, sheaveSpeed);
  } else {
    u = (a2 - limit * a1 - clamp) / (c2 + limit * c1);
    if (a1 + c1 * u < 0) u = (a2 - clamp) / c2;
    u = Math.max(u, sheaveSpeed);
  }
  s1 = S1(u); s2 = S2(u);
  return { slipping: true, ropeSpeed: u, s1, s2 };
}
