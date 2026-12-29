import { solveLaunch } from '../physics/aim';
import { flightStep, cloneBall, type Ball } from '../physics/ball';
import { LAND_Y, type Side } from '../physics/constants';
import { spinVector, type StrokeIntent } from '../physics/stroke';
import { clamp, clone, lerp, v3 } from '../physics/vec';
import type { Level, LevelId } from '../ai/levels';
import type { PowerKind } from './power';

/** Full Send: no meter, no limiter. Every hit takes all the speed and curve you put into it. */
export interface Effort {
  /** 0..1, how hard. Opponents go past 1 when they turn your own pace against you. */
  p: number;
  /** -1..1, how much curve and which way. */
  c: number;
  /** Chopped down on it: floats and dies instead. */
  down: boolean;
}

/** Launch speed cap, m/s (a real ball tops out near 34 here). */
export const SEND_CAP = 46;

/** What a hand movement means in this mode. Diagonal flicks give speed and curve together. */
export function effortFromFlick(fx: number, fy: number): Effort {
  const lat = Math.sign(fx) * Math.max(0, Math.abs(fx) - 1.2);
  return { p: clamp((Math.hypot(fx, fy) - 0.8) / 7.2, 0, 1), c: clamp(lat / 6, -1, 1), down: fy < -1.1 && Math.abs(fy) > Math.abs(fx) };
}

/**
 * Turns effort into a stroke. `lift` is how strongly the air grabs the spin; more of it lets a faster
 * ball dip onto the table and a spun ball bend further. It backs off until the shot really lands.
 */
export function fullShot(e: Effort, it: StrokeIntent, b: Ball, side: Side): { it: StrokeIntent; lift: number } {
  const d = -side, a = Math.abs(e.c), q = clamp(e.p, 0, 1), mine = side === 1;
  // Opponents curve as hard as you do but hit slower, so there is always time to get there.
  const speed = e.down ? 6.5 + 3 * e.p : mine ? lerp(9, 38, e.p) * (1 - 0.48 * a * e.p) : 8.5 + 5 * e.p;
  const top = e.down ? -400 : lerp(130, 470, q) * (1 - 0.35 * a), sideSpin = e.c * 470;
  const s: StrokeIntent = {
    ...it, tx: clamp(it.tx * (1 - 0.5 * a) + e.c * 0.25, -0.6, 0.6), tz: d * (e.down ? 0.85 : 1), speed, top, sideSpin,
    clearance: lerp(0.07, mine ? 0.02 : 0.04, q), swing: v3(), assist: 1, error: it.error && { speed: it.error.speed * 0.35, up: it.error.up * 0.3, side: it.error.side * 0.4 },
  };
  let lift = e.down ? 1.4 : clamp(speed * (0.34 + (mine ? 0.3 : 0.1) * a), 2.4, 8 + 4 * a);
  const spin = spinVector(side, top, sideSpin);
  for (let i = 0; i < 16 && lift > 1; i++) {
    if (solveLaunch({ from: b.pos, spin, tx: s.tx, tz: s.tz, speed, clearance: s.clearance, side, lift }).miss < 0.045) break;
    lift = Math.max(1, lift * 0.93);
  }
  return { it: s, lift };
}

export const sendKind = (e: Effort): PowerKind | null => (Math.abs(e.c) > 0.4 ? 'curve' : e.p > 0.5 && !e.down ? 'fire' : null);

/** How far the ball swings off a straight line before it lands, metres. */
export function bendOf(ball: Ball): number {
  const b = cloneBall(ball), pts = [clone(b.pos)];
  for (let i = 0; i < 480 && (b.pos.y > LAND_Y || b.vel.y > 0); i++) { flightStep(b, 1 / 240); pts.push(clone(b.pos)); }
  const p = pts[0], q = pts[pts.length - 1], dx = q.x - p.x, dz = q.z - p.z, l = Math.hypot(dx, dz) || 1;
  return Math.max(...pts.map((o) => Math.abs((o.x - p.x) * dz - (o.z - p.z) * dx) / l));
}

/** Opponents need quicker hands to live with this. They still react late and move at a limited speed. */
const WILD: Record<LevelId, Partial<Level>> = {
  easy: { reaction: 0.25, maxSpeed: 3, accel: 28, seeNoise: 0.15, handNoise: 0.045, read: 0.4 },
  medium: { reaction: 0.2, maxSpeed: 4.2, accel: 45, seeNoise: 0.13, handNoise: 0.042, read: 0.6 },
  hard: { reaction: 0.17, maxSpeed: 5.4, accel: 65, seeNoise: 0.12, handNoise: 0.041, read: 0.78 },
  pro: { reaction: 0.115, maxSpeed: 8.5, accel: 135, seeNoise: 0.08, handNoise: 0.032, read: 0.92 },
};
/** Fastest a diving opponent can move the paddle, m/s. Below a fit player's hand speed, and yours is 16. */
export const DIVE = 9;
export const wildLevel = (l: Level): Level => ({ ...l, ...WILD[l.id], readSpin: 0.95, pressure: 0.03, wild: true });
