import { describe, expect, it } from 'vitest';
import { playable } from '../src/game/controller';
import { SEND_CAP, bendOf, effortFromFlick, fullShot, wildLevel, type Effort } from '../src/game/send';
import { LEVELS, LEVEL_ORDER, tuned } from '../src/ai/levels';
import { makeBall } from '../src/physics/ball';
import { predict } from '../src/physics/predict';
import { stroke, type StrokeIntent } from '../src/physics/stroke';
import { clone, len, v3 } from '../src/physics/vec';

const plain: StrokeIntent = { tx: 0, tz: -1, speed: 6, top: 0, sideSpin: 0, clearance: 0.08, swing: v3(), assist: 1, serve: false };
function play(e: Effort, side: 1 | -1, x = 0, y = 1, z = 1.6, tx = 0) {
  const b = makeBall(v3(x, y, side * z), v3(0, 0.3, side * 5)), s = fullShot(e, { ...plain, tx }, b, side), r = stroke(b, side, s.it, s.lift, SEND_CAP);
  b.vel = clone(r.vel); b.spin = clone(r.spin); b.lift = s.lift; return { b, p: predict(b, side === 1 ? -1 : 1) };
}

describe('full send', () => {
  for (const side of [1, -1] as const) it(`every effort lands from everywhere, ${side === 1 ? 'yours' : 'theirs'}`, () => {
    let n = 0, land = 0, reach = 0, worst = '';
    for (const p of [0, 0.3, 0.6, 0.85, 1]) for (const c of [-1, -0.5, 0, 0.5, 1]) for (const down of [false, true]) for (const x of [-0.8, 0, 0.8]) for (const y of [0.85, 1, 1.2]) for (const z of [1.4, 1.7, 2.1]) {
      const r = play({ p, c, down }, side, x, y, z, -x * 0.5); n++; if (r.p.bounce) land++; else worst = [p, c, down, x, y, z].join();
      if (r.p.arc.some((a) => playable(a, side === 1 ? -1 : 1) && Math.abs(a.pos.x) < 1.25)) reach++;
    }
    console.log(`full send side ${side}: lands ${land}/${n}, reachable ${reach}/${n} ${worst}`);
    expect(land / n).toBeGreaterThan(0.985); expect(reach / n).toBeGreaterThan(0.95);
  });
  it('a harder swing is faster and a wider one bends more', () => {
    const v = [0, 0.5, 1].map((p) => len(play({ p, c: 0, down: false }, 1).b.vel) * 3.6), c = [0, 0.5, 1].map((q) => bendOf(play({ p: 1, c: q, down: false }, 1).b) * 100);
    console.log('km/h', v.map(Math.round), 'curve cm', c.map(Math.round));
    expect(v[1]).toBeGreaterThan(v[0] + 15); expect(v[2]).toBeGreaterThan(130); expect(c[1]).toBeGreaterThan(c[0] + 10); expect(c[2]).toBeGreaterThan(45);
  });
  it('reads flicks: gentle, flat out, diagonal and down', () => {
    expect(effortFromFlick(0, 0).p).toBe(0); expect(effortFromFlick(0, 9)).toMatchObject({ p: 1, c: 0, down: false });
    const d = effortFromFlick(7, 7); expect(d.p).toBe(1); expect(d.c).toBeGreaterThan(0.9); expect(effortFromFlick(-7, 3).c).toBeLessThan(-0.9); expect(effortFromFlick(0, -6).down).toBe(true);
  });
  it('opponents keep limits even when chasing the match', () => {
    for (const id of LEVEL_ORDER) { const w = tuned(wildLevel(LEVELS[id]), 1); expect(w.reaction).toBeGreaterThan(0.09); expect(w.maxSpeed).toBeLessThan(9); }
  });
});
