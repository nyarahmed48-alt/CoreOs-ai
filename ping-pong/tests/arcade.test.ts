import { describe, expect, it } from 'vitest';
import { AiController } from '../src/ai/aiController';
import { LEVELS, LEVEL_ORDER, tuned } from '../src/ai/levels';
import { PERSONAS } from '../src/ai/personas';
import { Lines, driveFor } from '../src/game/drama';
import { PowerMeter, specialShot, type PowerKind } from '../src/game/power';
import { Rng } from '../src/game/rng';
import { ASSIST, PlayerController } from '../src/input/playerController';
import { makeBall } from '../src/physics/ball';
import { predict } from '../src/physics/predict';
import { stroke } from '../src/physics/stroke';
import { clone, v3 } from '../src/physics/vec';
import { playable } from '../src/game/controller';

const KINDS: PowerKind[] = ['fire', 'curve', 'ghost'];

describe('power shots', () => {
  for (const kind of KINDS) for (const side of [1, -1] as const)
    it(`${kind} from ${side === 1 ? 'you' : 'them'} always lands and can always be reached`, () => {
      const rng = new Rng(9); let n = 0, good = 0, reach = 0;
      for (const x of [-0.6, -0.25, 0, 0.3, 0.6]) for (const y of [0.88, 1, 1.15]) for (const z of [1.45, 1.65, 1.9]) for (const ss of [-300, 300]) {
        const b = makeBall(v3(x, y, side * z), v3(0, 0.3, side * 4));
        const s = specialShot(kind, { tx: x > 0 ? -0.4 : 0.4, tz: -side * 0.9, speed: 6, top: 0, sideSpin: ss, clearance: 0.08, swing: v3(), assist: 1, serve: false }, side, rng);
        const r = stroke(b, side, s.it, s.lift); b.vel = clone(r.vel); b.spin = clone(r.spin); b.lift = s.lift;
        const p = predict(b, side === 1 ? -1 : 1); n++;
        if (p.bounce) good++;
        if (p.arc.some((a) => playable(a, side === 1 ? -1 : 1) && Math.abs(a.pos.x) < 1.2)) reach++;
      }
      expect(good / n).toBeGreaterThan(0.97); expect(reach / n).toBeGreaterThan(0.95);
    });
  it('the curve bends far more than a real sidespin ball', () => {
    const bend = (lift: number) => {
      const b = makeBall(v3(0, 1, 1.6), v3(0, 0, 3)), s = specialShot('curve', { tx: 0, tz: -0.9, speed: 6, top: 0, sideSpin: 300, clearance: 0.08, swing: v3(), assist: 1, serve: false }, 1, new Rng(1));
      const r = stroke(b, 1, s.it, lift); return Math.abs(Math.atan2(r.vel.x, -r.vel.z) - Math.atan2(s.it.tx, 2.4));
    };
    expect(bend(2.3)).toBeGreaterThan(bend(1) * 1.8);
  });
  it('fills with good shots, spends on use and helps whoever lost the point', () => {
    const m = new PowerMeter(); let n = 0; while (!m.ready(1)) { m.charge(1, 'topspin', false); n++; }
    expect(n).toBeGreaterThan(3); expect(n).toBeLessThan(11); expect(m.ready(-1)).toBe(false);
    m.spend(1); expect(m.level(1)).toBe(0); m.consolation(-1); expect(m.level(-1)).toBeGreaterThan(0.1);
  });
  it('the flick picks the special', () => {
    const p = new PlayerController(ASSIST.easy);
    p.lastFlick = { x: 4, y: 1 }; expect(p.power()).toBe('curve'); p.lastFlick = { x: 0, y: -4 }; expect(p.power()).toBe('ghost'); p.lastFlick = { x: 0, y: 5 }; expect(p.power()).toBe('fire'); p.lastFlick = { x: 0, y: 0 }; expect(p.power()).toBe('fire');
  });
});

describe('closer matches', () => {
  it('pushes back when you lead and eases off when you trail', () => {
    expect(driveFor({ player: 0, opponent: 0 })).toBeCloseTo(0); expect(driveFor({ player: 6, opponent: 1 })).toBe(1);
    expect(driveFor({ player: 1, opponent: 7 })).toBe(-1); expect(driveFor({ player: 4, opponent: 5 })).toBeCloseTo(0);
  });
  it('stays inside human limits at full effort', () => {
    for (const id of LEVEL_ORDER) { const t = tuned(LEVELS[id], 1); expect(t.reaction).toBeGreaterThan(0.11); expect(t.maxSpeed).toBeLessThan(8.5); expect(t.strokeNoise).toBeGreaterThan(0); }
    const a = new AiController(-1, LEVELS.easy, new Rng(1)); a.setDrive(1); expect(a.maxSpeed).toBeGreaterThan(LEVELS.easy.maxSpeed); a.setDrive(0); expect(a.level).toEqual(LEVELS.easy);
  });
  it('opponents have something to say and do not repeat themselves', () => {
    const l = new Lines(() => 0);
    for (const id of LEVEL_ORDER) { const p = PERSONAS[id]; for (const k of ['win', 'lose', 'power', 'burned', 'push', 'ahead', 'gamePoint'] as const) { expect(p[k].length).toBeGreaterThan(1); expect(l.pick(id + k, p[k])).not.toBe(l.pick(id + k, p[k])); } }
  });
});
