import { expect, it } from 'vitest';
import { restore, serialize } from '../src/game/save';
import { Simulation } from '../src/sim/simulation';

it('a saved simulation continues exactly like the original', () => {
  const a = new Simulation(), b = new Simulation();
  a.settings.spawnPerMinute = 12; a.cars[0].carCalls[8] = true; a.power.setGrid('outage', 30);
  for (let i = 0; i < 90; i++) a.advance(0.1);
  restore(b, JSON.parse(JSON.stringify(serialize(a))));
  for (let i = 0; i < 300; i++) { a.advance(0.1); b.advance(0.1); }
  expect(b.time).toBeCloseTo(a.time, 9);
  for (const i of [0, 1]) { expect(b.cars[i].hoist.x).toBeCloseTo(a.cars[i].hoist.x, 6); expect(b.cars[i].hoist.v).toBeCloseTo(a.cars[i].hoist.v, 6); }
  expect(b.power.gen.omega).toBeCloseTo(a.power.gen.omega, 6);
  expect(b.people.delivered).toBe(a.people.delivered);
});
