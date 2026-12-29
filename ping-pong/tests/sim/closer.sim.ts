import { expect, it } from 'vitest';
import { LEVEL_ORDER } from '../../src/ai/levels';
import { driveFor } from '../../src/game/drama';
import { PowerMeter } from '../../src/game/power';
import { PADDLE_R } from '../../src/physics/constants';
import { humanMatch, type Skill } from '../bots';

/** Whole matches with the opponent adapting to the score, in normal and Arcade rules. */
declare const process: { env: Record<string, string | undefined> };
const ONLY = process.env.RULES;
for (const arcade of [false, true].filter((a) => !ONLY || a === (ONLY === 'arcade'))) for (const id of LEVEL_ORDER.filter((l) => !process.env.LEVEL || l === process.env.LEVEL)) it(`${arcade ? 'arcade' : 'normal'} matches vs ${id}`, () => {
  for (const skill of ['beginner', 'casual', 'skilled'] as Skill[]) {
    const N = 8; let won = 0, mine = 0, theirs = 0, stuck = 0, specials = 0, spMade = 0;
    for (let g = 0; g < N; g++) {
      const { sim, bot, ai } = humanMatch(id, skill, 57 * g + 3); sim.deadTime = 0.3;
      if (arcade) { sim.power = new PowerMeter(); sim.paddles[1].radius = PADDLE_R * 1.3; }
      sim.start();
      for (let i = 0; i < 480 * 900 && sim.phase !== 'over'; i++) {
        bot.frame(sim); sim.step();
        for (const e of sim.events) { bot.onEvent(sim, e); if (e.type === 'point') ai.setDrive(driveFor(sim.score)); if (e.type === 'stroke' && e.power) { specials++; if (e.side === 1) spMade++; } }
        sim.events.length = 0;
      }
      if (sim.score.player > sim.score.opponent) won++; mine += sim.score.player; theirs += sim.score.opponent; stuck += sim.stats.stuck;
    }
    console.log(`${arcade ? 'arcade' : 'normal'} ${id.padEnd(7)} ${skill.padEnd(9)} wins ${won}/${N}  average ${(mine / N).toFixed(1)} : ${(theirs / N).toFixed(1)}  specials ${(specials / N).toFixed(1)} a match (${(spMade / N).toFixed(1)} yours)  stuck ${stuck}`);
    expect(stuck).toBe(0);
  }
});
