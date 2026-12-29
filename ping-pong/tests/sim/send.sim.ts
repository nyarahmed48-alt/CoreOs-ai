import { expect, it } from 'vitest';
import { LEVELS, LEVEL_ORDER } from '../../src/ai/levels';
import { driveFor } from '../../src/game/drama';
import { wildLevel } from '../../src/game/send';
import { ASSIST } from '../../src/input/playerController';
import { PADDLE_R } from '../../src/physics/constants';
import { humanMatch, type Skill } from '../bots';

/** Whole Full Send matches: must stay playable, never get stuck and never leave the table's rules. */
for (const id of LEVEL_ORDER) it(`full send vs ${id}`, () => {
  for (const skill of ['beginner', 'casual', 'skilled', 'flat out'] as (Skill | 'flat out')[]) {
    const max = skill === 'flat out';
    const N = 10; let won = 0, mine = 0, theirs = 0, stuck = 0, fast = 0, bend = 0, hits = 0, out = 0, errs = 0, foeOver = 0;
    for (let g = 0; g < N; g++) {
      const { sim, bot, ai, p } = humanMatch(id, max ? 'skilled' : skill, 91 * g + 5, 'match', wildLevel(LEVELS[id])); sim.deadTime = 0.3; sim.full = true; p.assist = ASSIST.easy; sim.paddles[1].radius = PADDLE_R * 1.3;
      const flick = p.effort.bind(p); p.effort = () => {
        if (max) return { p: 1, c: sim.rng.range(-1, 1), down: false };
        const e = flick(); return e.p > 0.3 ? { ...e, c: sim.rng.range(-1, 1) } : e; };
      sim.start();
      for (let i = 0; i < 480 * 900 && sim.phase !== 'over'; i++) {
        const x = sim.paddles[1].pos.x;
        bot.frame(sim); sim.step();
        if (Math.abs(sim.paddles[1].pos.x - x) * 480 > ai.maxSpeed * 1.02) foeOver++;
        for (const e of sim.events) {
          bot.onEvent(sim, e);
          if (e.type === 'point') { ai.setDrive(driveFor(sim.score)); if (e.winner === -1 && (e.reason === 'out' || e.reason === 'net')) out++; if (e.winner === 1 && (e.reason === 'out' || e.reason === 'net')) errs++; }
        }
        sim.events.length = 0;
      }
      if (sim.score.player > sim.score.opponent) won++; mine += sim.score.player; theirs += sim.score.opponent; stuck += sim.stats.stuck; hits += sim.stats.hits; fast = Math.max(fast, sim.stats.you.fastest); bend = Math.max(bend, sim.stats.you.bend);
    }
    console.log(`send ${id.padEnd(7)} ${skill.padEnd(9)} wins ${won}/${N}  average ${(mine / N).toFixed(1)} : ${(theirs / N).toFixed(1)}  hits a point ${(hits / (mine + theirs)).toFixed(1)}  your hits missing the table ${out}  theirs ${errs}  fastest ${fast.toFixed(0)} km/h  curve ${bend.toFixed(0)} cm  stuck ${stuck}`);
    expect(stuck).toBe(0); expect(foeOver).toBe(0);
  }
});
