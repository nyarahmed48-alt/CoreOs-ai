import * as THREE from 'three';
import { PHYS, PITCH } from '../config/constants';
import { clamp } from '../core/math';
import { integrateBall, makeSpin, type BallEnv, type BallState } from './BallPhysics';

export interface KickResult {
  v: THREE.Vector3;
  w: THREE.Vector3;
}

const R = PHYS.BALL_RADIUS;
const SIM_DT = 1 / 90;
const s: BallState = { p: new THREE.Vector3(), v: new THREE.Vector3(), w: new THREE.Vector3() };
const calmEnv = (env: BallEnv): BallEnv => env;

/** Angular velocity for a ball rolling without slip at velocity v. */
export function rollingSpin(v: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(v.z / R, 0, -v.x / R);
}

/** Speed the ball has when it has rolled `dist` along `dir` (−1 if it stops first). */
function rollSpeedAt(from: THREE.Vector3, dirX: number, dirZ: number, v0: number, dist: number, env: BallEnv): number {
  s.p.set(from.x, R, from.z);
  s.v.set(dirX * v0, 0, dirZ * v0);
  rollingSpin(s.v, s.w);
  for (let i = 0; i < 900; i++) {
    integrateBall(s, SIM_DT, env, [], null, null);
    const tr = (s.p.x - from.x) * dirX + (s.p.z - from.z) * dirZ;
    if (tr >= dist) return Math.hypot(s.v.x, s.v.z);
    if (s.v.lengthSq() < 0.01) return -1;
  }
  return -1;
}

/** Ground pass that arrives at `to` with roughly `arriveSpeed`. */
export function solveGroundPass(from: THREE.Vector3, to: THREE.Vector3, arriveSpeed: number, env: BallEnv, maxSpeed = 30): KickResult {
  const dx = to.x - from.x, dz = to.z - from.z;
  const dist = Math.max(0.5, Math.hypot(dx, dz));
  const ux = dx / dist, uz = dz / dist;
  let lo = 2, hi = maxSpeed;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    const sp = rollSpeedAt(from, ux, uz, mid, dist, calmEnv(env));
    if (sp < 0 || sp < arriveSpeed) lo = mid;
    else hi = mid;
  }
  const v = new THREE.Vector3(ux * hi, 0.15, uz * hi);
  const w = rollingSpin(v).multiplyScalar(0.6);
  return { v, w };
}

/** Lofted ball landing (first bounce) at `to`, peaking near `apex` metres. */
export function solveLob(from: THREE.Vector3, to: THREE.Vector3, apex: number, env: BallEnv, backspin = 9, sidespin = 0): KickResult {
  const dx = to.x - from.x, dz = to.z - from.z;
  const dist = Math.max(1, Math.hypot(dx, dz));
  const ux = dx / dist, uz = dz / dist;
  const vy = Math.sqrt(2 * PHYS.GRAVITY * Math.max(0.5, apex - from.y + R));
  const w = makeSpin(ux, uz, sidespin, -backspin);
  let lo = 1, hi = 45;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    s.p.copy(from);
    s.v.set(ux * mid, vy, uz * mid);
    s.w.copy(w);
    let landed = 0;
    for (let k = 0; k < 900; k++) {
      integrateBall(s, SIM_DT, env, [], null, null);
      if (s.v.y <= 0 && s.p.y <= R + 0.02) {
        landed = (s.p.x - from.x) * ux + (s.p.z - from.z) * uz;
        break;
      }
    }
    if (landed < dist) lo = mid;
    else hi = mid;
  }
  return { v: new THREE.Vector3(ux * hi, vy, uz * hi), w };
}

export type ShotStyle = 'power' | 'finesse' | 'trivela' | 'chip' | 'knuckle' | 'driven' | 'dip' | 'curl' | 'volley' | 'header';

export interface ShotSpinSpec {
  /** rad/s, + curls left */
  side: number;
  /** rad/s, + topspin */
  top: number;
}

/** Spin profile for a shot style. `curveSign` +1 curls left. */
export function shotSpin(style: ShotStyle, curveSkill: number, curveSign: number): ShotSpinSpec {
  const c = 0.55 + curveSkill / 100;
  switch (style) {
    case 'finesse':
    case 'curl': return { side: 52 * c * curveSign, top: 12 };
    case 'trivela': return { side: -48 * c * curveSign, top: 8 };
    case 'chip': return { side: 0, top: -26 };
    case 'knuckle': return { side: 0.5, top: 0.6 };
    case 'dip': return { side: 6 * curveSign, top: 46 * c };
    case 'driven': return { side: 4 * curveSign, top: 6 };
    case 'header': return { side: 0, top: 4 };
    case 'volley': return { side: 8 * curveSign, top: 14 };
    case 'power':
    default: return { side: 5 * curveSign, top: 18 };
  }
}

/**
 * Solve launch direction so the ball (with drag, Magnus and the given spin)
 * passes through `aim` (a point on/near the goal plane). Iterative shooting
 * method using the real integrator, so curlers are aimed outside the post and
 * bend back in — exactly how a skilled player strikes them.
 */
export function solveShot(from: THREE.Vector3, aim: THREE.Vector3, speed: number, spin: ShotSpinSpec, env: BallEnv): KickResult {
  const dir = new THREE.Vector3().subVectors(aim, from);
  const flatDist = Math.hypot(dir.x, dir.z);
  const ux = dir.x / flatDist, uz = dir.z / flatDist;
  // initial guess: ballistic correction for gravity
  const tGuess = flatDist / speed;
  dir.y += 0.5 * PHYS.GRAVITY * tGuess * tGuess;
  dir.normalize();
  const v = new THREE.Vector3();
  const w = new THREE.Vector3();
  const cross = new THREE.Vector3();
  for (let it = 0; it < 7; it++) {
    v.copy(dir).multiplyScalar(speed);
    makeSpin(v.x, v.z, spin.side, spin.top, w);
    s.p.copy(from);
    s.v.copy(v);
    s.w.copy(w);
    let reached = false;
    for (let k = 0; k < 600; k++) {
      integrateBall(s, SIM_DT, env, [], null, null);
      const tr = (s.p.x - from.x) * ux + (s.p.z - from.z) * uz;
      if (tr >= flatDist) {
        cross.copy(s.p);
        reached = true;
        break;
      }
    }
    if (!reached) {
      // too weak to arrive: aim higher
      dir.y += 0.08;
      dir.normalize();
      continue;
    }
    const ex = aim.x - cross.x, ey = aim.y - cross.y, ez = aim.z - cross.z;
    if (ex * ex + ey * ey + ez * ez < 0.0025) break;
    const scale = Math.hypot(dir.x, dir.z) > 0 ? 1 / flatDist : 0;
    dir.x += ex * scale * 0.9;
    dir.z += ez * scale * 0.9;
    dir.y += ey * scale * 0.9;
    dir.y = clamp(dir.y, -0.25, 0.9);
    dir.normalize();
  }
  v.copy(dir).multiplyScalar(speed);
  makeSpin(v.x, v.z, spin.side, spin.top, w);
  return { v, w };
}

/** Chip over a keeper: lofted, backspun, landing just under the bar at `aim`. */
export function solveChip(from: THREE.Vector3, aim: THREE.Vector3, env: BallEnv): KickResult {
  const dist = Math.hypot(aim.x - from.x, aim.z - from.z);
  const apex = clamp(2.6 + dist * 0.09, 3, 7.5);
  // land slightly beyond the goal line so it drops in
  const target = aim.clone();
  const dir = new THREE.Vector3(aim.x - from.x, 0, aim.z - from.z).normalize();
  target.addScaledVector(dir, 1.2);
  return solveLob(from, target, apex, env, 22, 0);
}

/** Expected-goals model: logistic on distance + goal-mouth angle with modifiers. */
export function expectedGoals(shotX: number, shotZ: number, goalX: number, pressure: number, header: boolean, gkOut: number): number {
  const dx = Math.abs(goalX - shotX);
  const d = Math.hypot(dx, shotZ);
  const a1 = Math.atan2(PITCH.goalHalfW - shotZ, dx);
  const a2 = Math.atan2(-PITCH.goalHalfW - shotZ, dx);
  const angle = Math.abs(a1 - a2);
  let logit = -1.6 + 3.2 * angle - 0.08 * d - 0.45 * pressure + 0.6 * gkOut;
  if (header) logit -= 0.8;
  return clamp(1 / (1 + Math.exp(-logit)), 0.005, 0.97);
}
