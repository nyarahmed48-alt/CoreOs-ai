declare const process: { env: Record<string, string | undefined> };
import { expect, it } from 'vitest';
import { AiController } from '../../src/ai/aiController';
import { LEVELS, LEVEL_ORDER } from '../../src/ai/levels';
import { MatchSim } from '../../src/game/matchSim';
import { Rng } from '../../src/game/rng';
import { isFiniteV, len } from '../../src/physics/vec';

const POINTS = Number(process.env.POINTS ?? 200);
const pct = (a: number, b: number) => ((100 * a) / Math.max(1, b)).toFixed(0).padStart(3) + '%';

for (const id of LEVEL_ORDER) it(`${id}: ${POINTS} AI vs AI points`, () => {
  const reasons: Record<string, number> = {};
  let pts = 0, a = 0, hits = 0, stuck = 0, lets = 0, longest = 0, max = 0, seed = 1, secs = 0, volley = 0, impossible = 0;
  while (pts < POINTS) {
    const rng = new Rng(seed++ * 977);
    if (seed > 200) throw new Error('games are not progressing');
    const c = [new AiController(1, LEVELS[id], rng), new AiController(-1, LEVELS[id], rng)] as const;
    const sim = new MatchSim('match', [c[0], c[1]], rng, seed % 2 ? 1 : -1);
    sim.deadTime = 0.3; sim.start();
    for (let i = 0; i < 480 * 900 && sim.phase !== 'over' && pts < POINTS; i++) {
      sim.step();
      if (!isFiniteV(sim.ball.pos)) throw new Error('NaN');
      const v = len(sim.ball.vel); if (v > 34.5) impossible++;
      for (const p of sim.paddles) if (len(p.vel) > LEVELS[id].maxSpeed * 1.02 + 0.01 && sim.phase !== 'toss') throw new Error(`paddle too fast ${len(p.vel)} ${sim.phase}`);
      for (const e of sim.events) if (e.type === 'point') { pts++; if (e.winner === 1) a++; reasons[e.reason] = (reasons[e.reason] ?? 0) + 1; if (e.reason === 'volley') volley++; }
        else if (e.type === 'stroke') max = Math.max(max, e.kmh);
      sim.events.length = 0;
    }
    hits += sim.stats.hits; stuck += sim.stats.stuck; lets += sim.stats.lets; longest = Math.max(longest, sim.stats.longest); secs += sim.stats.seconds;
  }
  console.log(`${id.padEnd(7)} near side wins ${pct(a, pts)}  avg rally ${(hits / pts).toFixed(1)}  longest ${longest}  fastest ${max.toFixed(0)} km/h  lets ${lets}  stuck ${stuck}  ${JSON.stringify(reasons)}`);
  expect(stuck).toBe(0); expect(impossible).toBe(0); expect(volley).toBe(0);
  expect(a / pts).toBeGreaterThan(0.38); expect(a / pts).toBeLessThan(0.62);
});

