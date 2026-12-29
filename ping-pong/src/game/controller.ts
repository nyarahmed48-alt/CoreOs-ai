import type { Side } from '../physics/constants';
import { BALL_R, HALF_L, PADDLE_HALF_T } from '../physics/constants';
import type { Ball } from '../physics/ball';
import type { StrokeIntent } from '../physics/stroke';
import type { Paddle } from '../physics/world';
import type { Sample } from '../physics/predict';
import { clamp, type V3 } from '../physics/vec';
import type { MatchSim } from './matchSim';
import type { PowerKind } from './power';
import type { Effort } from './send';

/** Anything that can hold a paddle: a person or the AI. Controllers may only ask; the sim limits paddle speed. */
export interface Controller {
  side: Side;
  /** Fastest the paddle is allowed to travel, m/s. */
  maxSpeed: number;
  /** Where the paddle should be at the end of this step, and which way it faces. */
  update(sim: MatchSim, dt: number, pos: V3, normal: V3): void;
  /** Called at the moment the ball physically touches the paddle. */
  intent(sim: MatchSim, ball: Ball, paddle: Paddle): StrokeIntent;
  /** Arcade: which special to play when the meter is full. */
  power?(sim: MatchSim): PowerKind;
  /** Full Send: how much goes into this hit. */
  effort?(sim: MatchSim): Effort;
  onServeReady(sim: MatchSim): void;
  onStruck(sim: MatchSim, by: Side): void;
}

export const BASE_Z = HALF_L + 0.24;
export const STANDOFF = BALL_R + PADDLE_HALF_T;

/** Can a paddle reach this point of the arc without digging into the table? */
export function playable(s: Sample, side: Side): boolean {
  const z = s.pos.z * side;
  return z > 0.3 && z < HALF_L + 1.15 && s.pos.y > (z < HALF_L + 0.1 ? 0.87 : 0.62) && s.pos.y < 1.75;
}

/** Forward/back stroke profile: how far behind the contact point the paddle is, `t` seconds before contact. */
export function strokeOffset(t: number, back: number): number {
  if (t <= 0) return -back * 1.1 * (1 - Math.exp(t / 0.05)); // follow through
  const fwd = 0.13;
  if (t < fwd) return back * (t / fwd);
  return back * clamp(1 - (t - fwd) / 0.35, 0, 1);
}
