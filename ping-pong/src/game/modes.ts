import { BALL_R, HALF_L, HALF_W } from '../physics/constants';
import type { V3 } from '../physics/vec';
import type { Rng } from './rng';

export type ModeId = 'quick' | 'arcade' | 'send' | 'tournament' | 'endless' | 'target' | 'practice' | 'tutorial';

export interface Target { x: number; z: number; r: number; points: number; pop: number }

/** Target Practice: three rings on the far half, smaller rings are worth more. */
export class TargetGame {
  static readonly SECONDS = 60;
  left = TargetGame.SECONDS; score = 0; hits = 0; shots = 0; streak = 0; bestStreak = 0;
  targets: Target[] = [];
  constructor(private rng: Rng) { for (const p of [1, 2, 3]) this.targets.push(this.place(p)); }
  private place(points: number): Target {
    const r = points === 1 ? 0.27 : points === 2 ? 0.19 : 0.13;
    let best: Target = { x: 0, z: -0.8, r, points, pop: 0 };
    for (let i = 0; i < 40; i++) {
      const t = { x: this.rng.range(-HALF_W + r, HALF_W - r) * 0.84, z: -this.rng.range(Math.max(0.52, 0.2 + r), Math.min(1.1, HALF_L - r - 0.02)), r, points, pop: 0 };
      best = t;
      if (this.targets.every((o) => o.points === points || Math.hypot(o.x - t.x, o.z - t.z) > o.r + r + 0.03)) break;
    }
    return best;
  }
  /** Ball landed on the far half. Returns points scored (before the combo multiplier). */
  land(p: V3): number {
    this.shots++;
    let got = 0;
    for (const t of this.targets) if (t.pop === 0 && Math.hypot(p.x - t.x, p.z - t.z) < t.r + BALL_R) { t.pop = 0.001; got += t.points; }
    if (got) { this.hits++; this.streak++; this.bestStreak = Math.max(this.bestStreak, this.streak); } else this.streak = 0;
    return got;
  }
  miss(): void { this.shots++; this.streak = 0; }
  update(dt: number): void {
    this.left = Math.max(0, this.left - dt);
    this.targets = this.targets.map((t) => { if (t.pop === 0) return t; t.pop += dt * 2.6; return t.pop >= 1 ? this.place(t.points) : t; });
  }
}

export interface PracticeSetup {
  spin: 'none' | 'top' | 'back' | 'left' | 'right' | 'mix';
  speed: 'slow' | 'medium' | 'fast';
  place: 'centre' | 'left' | 'right' | 'anywhere';
}
export const PRACTICE_DEFAULT: PracticeSetup = { spin: 'none', speed: 'slow', place: 'centre' };

/** Ball machine settings turned into one feed. */
export function practiceFeed(s: PracticeSetup, rng: Rng): { x: number; z: number; speed: number; top: number; side: number } {
  const spin = s.spin === 'mix' ? (['none', 'top', 'back', 'left', 'right'] as const)[Math.floor(rng.next() * 5)] : s.spin;
  const k = s.speed === 'slow' ? 0 : s.speed === 'medium' ? 1 : 2;
  const x = s.place === 'centre' ? 0 : s.place === 'left' ? -0.42 : s.place === 'right' ? 0.42 : rng.range(-0.52, 0.52);
  const curl = 230 + k * 40;
  return {
    // Aim against the curve so a hooked ball still arrives where you asked for it.
    x: x + (spin === 'left' ? 0.1 : spin === 'right' ? -0.1 : 0) + rng.range(-0.04, 0.04), z: 0.86, speed: [4.5, 6.4, 9][k],
    top: spin === 'top' ? 220 + k * 70 : spin === 'back' ? -200 - k * 40 : 30, side: spin === 'left' ? -curl : spin === 'right' ? curl : 0,
  };
}
