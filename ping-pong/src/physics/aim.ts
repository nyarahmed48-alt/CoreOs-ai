import { BALL_R, HALF_L, HALF_W, LAND_Y, NET_HALF_W, NET_TOP, type Side } from './constants';
import { copyBall, flightStep, makeBall, type Ball } from './ball';
import { World, type HitEvent } from './world';
import { clamp, clone, v3, type V3 } from './vec';

const SOLVE_DT = 1 / 240;
const tmp = makeBall();

interface Flight { end: V3; netY: number; netX: number; edgeY: number; edgeX: number }

function fly(p0: V3, v0: V3, w: V3, T: number, side: Side, lift: number): Flight {
  const b = tmp;
  b.pos.x = p0.x; b.pos.y = p0.y; b.pos.z = p0.z;
  b.vel.x = v0.x; b.vel.y = v0.y; b.vel.z = v0.z;
  b.spin.x = w.x; b.spin.y = w.y; b.spin.z = w.z; b.lift = lift;
  const n = Math.max(4, Math.round(T / SOLVE_DT));
  const dt = T / n;
  let netY = Infinity, netX = 0, edgeY = Infinity, edgeX = 0;
  for (let i = 0; i < n; i++) {
    const z = b.pos.z * side, y = b.pos.y, x = b.pos.x;
    flightStep(b, dt);
    const z2 = b.pos.z * side;
    if (z > 0 && z2 <= 0) { const f = z / (z - z2); netY = y + (b.pos.y - y) * f; netX = x + (b.pos.x - x) * f; }
    if (z > HALF_L && z2 <= HALF_L) { const f = (z - HALF_L) / (z - z2); edgeY = y + (b.pos.y - y) * f; edgeX = x + (b.pos.x - x) * f; }
  }
  return { end: clone(b.pos), netY, netX, edgeY, edgeX };
}

/** Shooting method: velocity that carries the ball from p0 to `target` in exactly T seconds, with drag and spin. */
export function velocityFor(p0: V3, w: V3, target: V3, T: number, side: Side, lift = 1): { v: V3; f: Flight } {
  const v = v3((target.x - p0.x) / T, (target.y - p0.y) / T + 4.9 * T, (target.z - p0.z) / T);
  let f = fly(p0, v, w, T, side, lift);
  // Balls that bend hard (lift > 3) overshoot with full corrections, so take smaller steps and more of them.
  const wild = lift > 3, step = wild ? 0.55 : 1;
  for (let i = 0; i < (wild ? 26 : 7); i++) {
    const ex = target.x - f.end.x, ey = target.y - f.end.y, ez = target.z - f.end.z;
    const err = Math.abs(ex) + Math.abs(ey) + Math.abs(ez);
    if (err < 0.004 || (wild && i > 5 && err > 1.2)) break; // there, or never going to get there
    v.x += (step * ex) / T; v.y += (step * ey) / T; v.z += (step * ez) / T;
    f = fly(p0, v, w, T, side, lift);
  }
  return { v, f };
}

export interface LaunchRequest {
  from: V3;
  spin: V3;
  /** Landing point on the far side (y is ignored). */
  tx: number;
  tz: number;
  /** Wanted average speed. The solver slows the shot down until it is physically possible. */
  speed: number;
  clearance?: number;
  /** The hitter's end. */
  side: Side;
  lift?: number;
}

/** Fastest launch, up to the wanted speed, that clears the net and lands on the target. */
export function solveLaunch(r: LaunchRequest): { v: V3; T: number; miss: number } {
  const target = v3(r.tx, LAND_Y, r.tz);
  const dist = Math.hypot(r.tx - r.from.x, r.tz - r.from.z);
  const need = NET_TOP + BALL_R + (r.clearance ?? 0.05);
  let T = Math.max(0.09, dist / Math.max(r.speed, 1));
  let best = velocityFor(r.from, r.spin, target, T, r.side, r.lift);
  for (let i = 0; i < 40; i++) {
    const f = best.f;
    const netOk = f.netY > need || Math.abs(f.netX) > NET_HALF_W + 0.05;
    const edgeOk = f.edgeY > LAND_Y + 0.02 || Math.abs(f.edgeX) > HALF_W + 0.04;
    if ((netOk && edgeOk) || T > 1.3) break;
    // Slower only bends it further: if a wild ball already misses its mark, the caller must ask for less.
    if ((r.lift ?? 1) > 3 && Math.hypot(f.end.x - target.x, f.end.z - target.z) > 0.3) break;
    T *= 1.06;
    best = velocityFor(r.from, r.spin, target, T, r.side, r.lift);
  }
  const e = best.f.end;
  return { v: best.v, T, miss: Math.hypot(e.x - target.x, e.y - target.y, e.z - target.z) };
}

const serveWorld = new World();

/** Runs a serve and reports its bounces. Good = own side, over the net untouched, far side. */
export function checkServe(p0: V3, v: V3, w: V3, side: Side): { good: boolean; land: V3 | null; clear: number } {
  const b: Ball = copyBall(makeBall(), { pos: p0, vel: v, spin: w, lift: 1 });
  const evs: HitEvent[] = [];
  let own = false, clear = 1;
  for (let i = 0; i < 480; i++) {
    evs.length = 0;
    const z = b.pos.z * side;
    serveWorld.step(b, 1 / 300, evs);
    if (z > 0 && b.pos.z * side <= 0) clear = b.pos.y - NET_TOP - BALL_R;
    for (const e of evs) {
      if (e.kind !== 'table') return { good: false, land: null, clear };
      if (e.side === side) { if (own) return { good: false, land: null, clear }; own = true; }
      else return { good: own, land: e.pos, clear };
    }
  }
  return { good: false, land: null, clear };
}

/** Searches first-bounce points and flight times for a legal serve that lands nearest the target. */
export function solveServe(p0: V3, w: V3, tx: number, tz: number, speed: number, side: Side): V3 {
  let best: V3 | null = null;
  let bestCost = Infinity;
  for (const z1 of [1.1, 0.95, 0.8, 0.62]) {
    const f = clamp((p0.z * side - z1) / (p0.z * side - tz * side), 0, 1);
    const x1 = clamp(p0.x + (tx - p0.x) * f, -0.7, 0.7);
    const d = Math.hypot(x1 - p0.x, z1 - p0.z * side);
    for (const k of [1.25, 1, 0.8, 0.65, 0.52, 0.42]) {
      const T = clamp(d / (speed * k), 0.05, 0.6);
      const { v } = velocityFor(p0, w, v3(x1, LAND_Y, z1 * side), T, side);
      const c = checkServe(p0, v, w, side);
      if (!c.good || !c.land) continue;
      const cost = Math.abs(c.land.z - tz) + 0.6 * Math.abs(c.land.x - tx) + (c.clear < 0.015 ? 2 : 0) + Math.max(0, c.clear - 0.04) * 2;
      if (cost < bestCost) { bestCost = cost; best = v; }
    }
  }
  // Always-legal soft fallback.
  return best ?? velocityFor(p0, w, v3(p0.x * 0.7, LAND_Y, 0.85 * side), 0.2, side).v;
}
