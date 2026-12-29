import { expect, it } from 'vitest';
import { humanMatch } from '../bots';

it('a beginner reaches a 5-shot rally on Easy within a minute', () => {
  let ok = 0; const N = 60; const times: number[] = [];
  for (let g = 0; g < N; g++) {
    const { sim, bot } = humanMatch('easy', 'beginner', 7 * g + 3);
    sim.start(); let done = 0;
    for (let i = 0; i < 480 * 60 && !done; i++) {
      bot.frame(sim); sim.step();
      for (const e of sim.events) { bot.onEvent(sim, e); if (e.type === 'stroke' && e.rally >= 5) done = sim.time; }
      sim.events.length = 0;
    }
    if (done) { ok++; times.push(done); }
  }
  times.sort((a, b) => a - b);
  console.log(`5-shot rally inside 60 s: ${ok}/${N}, median ${times[times.length >> 1]?.toFixed(0)} s`);
  expect(ok / N).toBeGreaterThan(0.9);
});
