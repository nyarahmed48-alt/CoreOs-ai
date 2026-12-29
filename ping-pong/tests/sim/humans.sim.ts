import { expect, it } from 'vitest';
import { LEVEL_ORDER } from '../../src/ai/levels';
import { humanMatch, type Skill } from '../bots';

const pct = (a: number, b: number) => ((100 * a) / Math.max(1, b)).toFixed(0).padStart(3) + '%';

for (const id of LEVEL_ORDER) it(`human-like bots vs ${id}`, () => {
  for (const skill of ['beginner', 'casual', 'skilled'] as Skill[]) {
    let you = 0, n = 0, hits = 0, stuck = 0, miss = 0, yourErr = 0;
    for (let g = 0; n < 150; g++) {
      const { sim, bot } = humanMatch(id, skill, 31 * g + 5);
      sim.deadTime = 0.3; sim.start();
      for (let i = 0; i < 480 * 1200 && sim.phase !== 'over'; i++) {
        bot.frame(sim); sim.step();
        for (const e of sim.events) { bot.onEvent(sim, e); if (e.type === 'point') { n++; if (e.winner === 1) you++; else if (e.reason === 'missed' || e.reason === 'doubleBounce') miss++; else yourErr++; } }
        sim.events.length = 0;
      }
      hits += sim.stats.hits; stuck += sim.stats.stuck;
    }
    console.log(`${id.padEnd(7)} ${skill.padEnd(9)} wins ${pct(you, n)} of points  avg rally ${(hits / n).toFixed(1)}  you missed ${pct(miss, n)}  you hit out ${pct(yourErr, n)}  stuck ${stuck}`);
    expect(stuck).toBe(0);
  }
});

