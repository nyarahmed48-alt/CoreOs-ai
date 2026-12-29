import { describe, expect, it } from 'vitest';
import { Combo } from '../src/game/combo';
import { MatchSim } from '../src/game/matchSim';
import { PRACTICE_DEFAULT, TargetGame, practiceFeed, type PracticeSetup } from '../src/game/modes';
import { Replay } from '../src/game/replay';
import { Rng } from '../src/game/rng';
import { ASSIST, PlayerController } from '../src/input/playerController';
import { AiController } from '../src/ai/aiController';
import { LEVELS } from '../src/ai/levels';
import { HALF_L, HALF_W } from '../src/physics/constants';
import { v3 } from '../src/physics/vec';

/** Feed one ball, hold the hand `dx` off the ball and flick. Returns where the shot first landed on the far half. */
function shoot(dx: number, fx: number, fy: number, setup: PracticeSetup = PRACTICE_DEFAULT, seed = 3) {
  const rng = new Rng(seed), p = new PlayerController(ASSIST.easy);
  const sim = new MatchSim('practice', [p, new AiController(-1, LEVELS.easy, rng)], rng, 1);
  sim.feed = () => practiceFeed(setup, rng); sim.start();
  let struck = false;
  for (let i = 0; i < 480 * 4; i++) {
    if (p.plan) { p.point(p.plan.pos.x + dx, p.plan.pos.y); if ((fx || fy) && p.plan.t - sim.time < 0.08) p.flick(fx, fy); }
    sim.step();
    for (const e of sim.events.splice(0)) {
      if (e.type === 'stroke' && e.side === 1) struck = true;
      if (struck && e.type === 'contact' && e.hit.kind === 'table') return { struck, x: e.hit.pos.x, z: e.hit.pos.z };
      if (e.type === 'point') return { struck, x: NaN, z: NaN };
    }
  }
  return { struck, x: NaN, z: NaN };
}

describe('practice machine', () => {
  for (const spin of ['none', 'top', 'back', 'left', 'right'] as const) for (const speed of ['slow', 'medium', 'fast'] as const)
    it(`${spin} at ${speed} speed can be returned from every placement`, () => {
      for (const place of ['left', 'centre', 'right'] as const) {
        const s = shoot(0, 0, 0, { spin, speed, place });
        expect(s.struck, place).toBe(true); expect(s.z, place).toBeLessThan(0);
      }
    });
});

describe('target practice', () => {
  it('every ring position can be reached by moving the paddle and flicking', () => {
    const spots: { x: number; z: number }[] = [];
    for (let dx = -0.42; dx <= 0.421; dx += 0.06) for (const fx of [0, -3.5, 3.5]) for (const fy of [0, 5, -2, -3.5, -5]) { const s = shoot(dx, fx, fy); if (s.z < 0) spots.push(s); }
    let total = 0, ok = 0;
    for (let i = 0; i < 100; i++) for (const t of new TargetGame(new Rng(i)).targets) { total++; if (spots.some((s) => Math.hypot(s.x - t.x, s.z - t.z) < t.r + 0.02)) ok++; }
    console.log(`rings reachable ${ok}/${total}`);
    expect(ok / total).toBeGreaterThan(0.97);
  });
  it('lands close to the aim dot when hit without a flick', () => {
    for (const dx of [-0.36, -0.18, 0, 0.18, 0.36]) { const s = shoot(dx, 0, 0); expect(Math.abs(s.x + dx * 0.9)).toBeLessThan(0.14); }
  });
  it('scores rings, keeps the streak and replaces used rings', () => {
    const g = new TargetGame(new Rng(1)), t = g.targets[2];
    expect(g.land(v3(t.x, 0, t.z))).toBeGreaterThanOrEqual(3); expect(g.streak).toBe(1);
    expect(g.land(v3(t.x, 0, t.z))).toBeLessThan(3); // already popped
    for (let i = 0; i < 60; i++) g.update(1 / 60);
    expect(g.targets.every((r) => r.pop === 0)).toBe(true); expect(g.left).toBeCloseTo(59, 1);
    for (const r of g.targets) { expect(Math.abs(r.x) + r.r).toBeLessThanOrEqual(HALF_W); expect(-r.z + r.r).toBeLessThanOrEqual(HALF_L); }
    g.miss(); expect(g.streak).toBe(0);
  });
});

describe('flicks', () => {
  const kind = (fx: number, fy: number) => {
    const rng = new Rng(5), p = new PlayerController(ASSIST.easy), sim = new MatchSim('practice', [p, new AiController(-1, LEVELS.easy, rng)], rng, 1);
    sim.feed = () => practiceFeed(PRACTICE_DEFAULT, rng); sim.start();
    for (let i = 0; i < 2000; i++) { if (p.plan) { p.point(p.plan.pos.x, p.plan.pos.y); if (p.plan.t - sim.time < 0.08) p.flick(fx, fy); } sim.step(); for (const e of sim.events.splice(0)) if (e.type === 'stroke') return e.smash ? 'smash' : e.spin; }
    return 'none';
  };
  it('up is topspin, down is backspin, sideways is sidespin', () => {
    expect(kind(0, 4)).toBe('topspin'); expect(kind(0, -3.5)).toBe('backspin'); expect(kind(4.5, 0)).toBe('sidespin'); expect(kind(-4.5, 0)).toBe('sidespin');
  });
});

describe('replay and combo', () => {
  it('replays only the last exchange, in slow motion, and ends', () => {
    const r = new Replay(), n = v3(0, 0, 1);
    for (let i = 0; i < 1200; i++) r.record({ ball: v3(0, 1, i / 240), spin: n, you: n, youN: n, them: n, themN: n }, i / 240);
    r.mark(2); r.mark(3); expect(r.start()).toBe(true);
    let f = r.advance(1 / 60), first = f!.t, frames = 0, last = first; while (f) { last = f.t; frames++; f = r.advance(1 / 60); }
    expect(first).toBeGreaterThan(1.7); expect(last).toBeLessThan(3.75); expect(frames / 60).toBeGreaterThan(3); expect(frames / 60).toBeLessThan(7);
  });
  it('mixing shots raises the combo and an error resets it', () => {
    const c = new Combo(); for (let i = 0; i < 12; i++) c.shot((['topspin', 'backspin', 'sidespin'] as const)[i % 3], false);
    expect(c.mult).toBeGreaterThan(1); c.break(); expect(c.mult).toBe(1);
  });
});
