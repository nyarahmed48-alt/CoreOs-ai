import { BALL_R, type Side } from './constants';
import { cloneBall, type Ball } from './ball';
import { RUBBER, resolveContact } from './contact';
import { solveLaunch, solveServe } from './aim';
import { add, clamp, dot, len, lerpV, norm, scale, sub, v3, type V3 } from './vec';

export interface StrokeIntent {
  tx: number;
  tz: number;
  speed: number;
  /** Wanted spin in rad/s: + top / - back. */
  top: number;
  /** Wanted sidespin in rad/s: + = paddle brushed towards +x. */
  sideSpin: number;
  clearance: number;
  /** Extra paddle velocity from the player's real swing, m/s. */
  swing: V3;
  /** 1 = perfectly aimed, 0 = whatever the paddle physically does. */
  assist: number;
  serve: boolean;
  /** Random launch error applied by the AI (fraction of speed; radians up; radians sideways). */
  error?: { speed: number; up: number; side: number };
}

/** Topspin is about -x for a ball travelling to -z, so it depends on the hitter's end. */
export const spinVector = (side: Side, top: number, sideSpin: number): V3 => v3(-side * top, side * sideSpin, 0);
/** Signed topspin of a ball relative to its own direction of travel. */
export const topspinOf = (b: Ball): number => (b.vel.z < 0 ? -b.spin.x : b.spin.x);

export interface StrokeResult { vel: V3; spin: V3; ideal: V3; face: V3 }

/**
 * Turns a paddle contact into a launch.
 *  1. Solve the launch that would land on the intended target with the intended spin.
 *  2. Work out the paddle face and drive that physically produce it from a neutral ball.
 *  3. Re-run the real rubber contact with the actual incoming spin and the player's actual swing.
 *  4. Blend: the difference between 2 and 3 is what aim assist removes.
 */
export function stroke(ball: Ball, side: Side, it: StrokeIntent, lift = 1, cap = 34): StrokeResult {
  const wantSpin = spinVector(side, it.top, it.sideSpin);
  const ideal = it.serve
    ? solveServe(ball.pos, wantSpin, it.tx, it.tz, it.speed, side)
    : solveLaunch({ from: ball.pos, spin: wantSpin, tx: it.tx, tz: it.tz, speed: it.speed, clearance: it.clearance, side, lift }).v;

  const face = norm(sub(ideal, ball.vel));
  const inN = dot(ball.vel, face);
  const outN = dot(ideal, face);
  const impactGuess = Math.max(0.5, (outN - inN) / (1 + RUBBER.e));
  const e = Math.max(0.05, RUBBER.e - RUBBER.eDrop * impactGuess);
  const drive = scale(face, (outN + e * inN) / (1 + e));

  const neutral = cloneBall(ball);
  neutral.spin = v3();
  resolveContact(neutral, face, drive, RUBBER);
  const real = cloneBall(ball);
  resolveContact(real, face, add(drive, it.swing), RUBBER);
  const realVel = add(ideal, sub(real.vel, neutral.vel));

  let vel = lerpV(realVel, ideal, it.assist);
  let spin = lerpV(real.spin, wantSpin, clamp(it.assist, 0.5, 1));
  if (it.error) {
    const s = len(vel) * (1 + it.error.speed);
    const yaw = Math.atan2(vel.x, vel.z) + it.error.side;
    const pitch = Math.asin(clamp(vel.y / (len(vel) || 1), -1, 1)) + it.error.up;
    vel = v3(Math.sin(yaw) * Math.cos(pitch) * s, Math.sin(pitch) * s, Math.cos(yaw) * Math.cos(pitch) * s);
  }
  const sp = len(vel);
  if (sp > cap) vel = scale(vel, cap / sp);
  const w = len(spin);
  const wMax = 10 / BALL_R; // ~80 rev/s
  if (w > wMax) spin = scale(spin, wMax / w);
  return { vel, spin, ideal, face };
}
