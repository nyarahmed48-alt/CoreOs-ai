import { DT, HALF_L, type Side } from './constants';
import { cloneBall, type Ball } from './ball';
import { World, type HitEvent } from './world';
import { clone, type V3 } from './vec';

export interface Sample { t: number; pos: V3; vel: V3 }
export interface Prediction {
  /** Samples of the hittable arc: after the first bounce on `side`, before the second. */
  arc: Sample[];
  bounce: V3 | null;
  bounceT: number;
  events: HitEvent[];
}

const world = new World();

/** Runs the real physics forward, with no paddles, to see where the ball will be playable for `side`. */
export function predict(ball: Ball, side: Side, maxT = 2.2, dt = DT): Prediction {
  const b = cloneBall(ball);
  const out: Prediction = { arc: [], bounce: null, bounceT: 0, events: [] };
  const evs: HitEvent[] = [];
  const steps = Math.ceil(maxT / dt);
  for (let i = 1; i <= steps; i++) {
    evs.length = 0;
    world.step(b, dt, evs);
    for (const e of evs) {
      out.events.push(e);
      if (e.kind === 'table' && e.side === side) {
        if (out.bounce) return out;
        out.bounce = clone(e.pos); out.bounceT = i * dt;
      } else if (e.kind === 'floor' || e.kind === 'barrier' || e.kind === 'tableSide') return out;
    }
    if (out.bounce && i % 2 === 0) {
      out.arc.push({ t: i * dt, pos: clone(b.pos), vel: clone(b.vel) });
      if (b.pos.z * side > HALF_L + 1.6) return out;
    }
  }
  return out;
}
