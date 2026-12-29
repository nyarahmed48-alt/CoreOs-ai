import { AiController } from '../src/ai/aiController';
import { LEVELS, type Level, type LevelId } from '../src/ai/levels';
import { ASSIST, PlayerController } from '../src/input/playerController';
import { MatchSim, type Format, type GameEvent } from '../src/game/matchSim';
import { Rng } from '../src/game/rng';
import { clamp } from '../src/physics/vec';

export type Skill = 'beginner' | 'casual' | 'skilled';
/** reaction s, hand speed m/s, aim error m, chance of adding a flick, flick speed m/s */
const SKILL: Record<Skill, { react: number; speed: number; err: number; flick: number; power: number }> = {
  beginner: { react: 0.38, speed: 1.6, err: 0.16, flick: 0.12, power: 2.5 },
  casual: { react: 0.28, speed: 2.6, err: 0.09, flick: 0.5, power: 4 },
  skilled: { react: 0.2, speed: 4, err: 0.045, flick: 0.85, power: 6 },
};

/** Drives the real PlayerController the way a person with a mouse would, at 60 Hz. */
export class HumanBot {
  private h = { x: 0.1, y: 1 };
  private goal = { x: 0, y: 1 };
  private reactAt = 0; private aimed = 0; private lastT = 0; private flick = { x: 0, y: 0 }; private pressAt = 0;
  constructor(private p: PlayerController, private rng: Rng, private skill: Skill) {}
  onEvent(sim: MatchSim, e: GameEvent): void {
    const s = SKILL[this.skill];
    if ((e.type === 'stroke' && e.side === -1) || e.type === 'feed') { this.reactAt = sim.time + s.react * this.rng.range(0.85, 1.3); this.aimed = 0; }
    if (e.type === 'stroke' && e.side === 1) { this.goal = { x: this.rng.range(-0.1, 0.1), y: 1 }; this.flick = { x: 0, y: 0 }; }
    if (e.type === 'serveReady' && e.side === 1) this.pressAt = sim.time + 0.6;
  }
  frame(sim: MatchSim): void {
    const dt = 1 / 60; if (sim.time - this.lastT < dt) return; this.lastT = sim.time;
    const s = SKILL[this.skill], r = this.rng;
    if (this.pressAt && sim.time > this.pressAt) {
      if (sim.phase === 'serve') this.p.press();
      if (sim.phase === 'toss' && sim.phaseTime > 0.3) { this.p.flick(r.range(-2, 2), r.range(2, 5)); this.p.release(); this.pressAt = 0; }
    }
    if (sim.live && sim.receiver === 1 && sim.arc && sim.time > this.reactAt && sim.time > this.aimed) {
      const a = sim.arc.arc.filter((q) => q.pos.z > 1.2 && q.pos.y > 0.85);
      const best = a.sort((p, q) => Math.abs(p.pos.z - 1.6) - Math.abs(q.pos.z - 1.6))[0];
      if (best) this.goal = { x: best.pos.x + r.gauss() * s.err, y: clamp(best.pos.y + r.gauss() * s.err, 0.8, 1.4) };
      this.aimed = sim.time + 0.25;
    }
    const plan = this.p.plan;
    if (plan && !this.flick.y && plan.t - sim.time < 0.1 && r.chance(s.flick * 0.25)) {
      const up = r.chance(0.75) ? 1 : -1; this.flick = { x: r.gauss() * 1.2, y: up * s.power * r.range(0.7, 1.2) };
    }
    const dx = this.goal.x - this.h.x, dy = this.goal.y - this.h.y, d = Math.hypot(dx, dy) || 1, m = Math.min(1, (s.speed * dt) / d);
    this.h.x += dx * m + this.flick.x * dt; this.h.y += dy * m + this.flick.y * dt;
    if (this.flick.y && !plan) { this.flick = { x: 0, y: 0 }; }
    this.p.point(this.h.x, this.h.y);
  }
}

export function humanMatch(level: LevelId, skill: Skill, seed: number, format: Format = 'match', aiLevel: Level = LEVELS[level]) {
  const rng = new Rng(seed);
  const p = new PlayerController(ASSIST[level]);
  const ai = new AiController(-1, aiLevel, rng);
  const sim = new MatchSim(format, [p, ai], rng, seed % 2 ? 1 : -1);
  return { sim, p, ai, bot: new HumanBot(p, rng, skill) };
}
