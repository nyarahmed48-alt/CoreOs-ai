import type { Side } from '../physics/constants';
import type { StrokeIntent } from '../physics/stroke';
import { v3 } from '../physics/vec';
import type { SpinKind } from './matchSim';
import type { Rng } from './rng';

/** Arcade special shots. They bend the rules of taste, not the rules of the table: every one still has to land. */
export type PowerKind = 'fire' | 'curve' | 'ghost';
export const POWER_NAME: Record<PowerKind, string> = { fire: 'Fireball', curve: 'Banana curve', ghost: 'Ghost ball' };

/** One meter per player. Good shots fill it; when it is full the next return is a special. */
export class PowerMeter {
  private v = { near: 0, far: 0 };
  /** Shot in flight right now, if it is a special. */
  active: PowerKind | null = null;
  level(side: Side): number { return side === 1 ? this.v.near : this.v.far; }
  ready(side: Side): boolean { return this.level(side) >= 1; }
  add(side: Side, x: number): void { const k = side === 1 ? 'near' : 'far'; this.v[k] = Math.min(1, this.v[k] + x); }
  spend(side: Side): void { this.v[side === 1 ? 'near' : 'far'] = 0; }
  charge(side: Side, spin: SpinKind, smash: boolean): void { this.add(side, smash ? 0.17 : spin === 'flat' ? 0.06 : 0.12); }
  /** The loser of a point gets a head start on the next one. */
  consolation(loser: Side): void { this.add(loser, 0.15); }
}

/** Rewrites a planned stroke into a special. `lift` multiplies the Magnus force on the ball while it is in flight. */
export function specialShot(kind: PowerKind, it: StrokeIntent, side: Side, rng: Rng): { it: StrokeIntent; lift: number } {
  const d = -side, err = it.error && { speed: it.error.speed * 0.4, up: it.error.up * 0.4, side: it.error.side * 0.5 };
  const base = { ...it, swing: v3(), assist: 1, error: err };
  if (kind === 'fire') return { it: { ...base, tz: d * 0.98, speed: side === 1 ? 20 : 13.5, top: 300, sideSpin: 0, clearance: 0.02 }, lift: 1.9 };
  if (kind === 'ghost') return { it: { ...base, tz: d * 0.95, speed: 7.6, top: 130, sideSpin: 0, clearance: 0.07 }, lift: 1 };
  const s = Math.abs(it.sideSpin) > 40 ? Math.sign(it.sideSpin) : rng.sign();
  return { it: { ...base, tx: s * 0.28, tz: d * 0.8, speed: 7.8, top: 40, sideSpin: s * 400, clearance: 0.07 }, lift: 2.3 };
}
