import { describe, expect, it } from 'vitest';
import { dropPoints, landPoints } from '../src/game/arcade';
import { FAULTS, PARTS } from '../src/sim/faults';
import { Simulation } from '../src/sim/simulation';

/** Cut every rope at `height` metres, clamp the safety gear once the car is below `at`, and report where it stops. */
function fall(height: number, at: number) {
  const s = new Simulation(), c = s.cars[0]; c.safety.governorEnabled = false; c.hoist.teleport(height, 0); c.rebaseEncoder(); c.relatch(); c.hoist.ropesIntact = 0;
  for (let i = 0; i < 240 * 12; i++) { s.step(); if (c.hoist.x < at) c.safety.gearEngaged = true; if (c.hoist.bufferCar > 0) return 'crash'; if (c.safety.gearEngaged && c.hoist.v > -0.02) break; } return c.hoist.x + 0.5;
}
describe('sandbox games', () => {
  it('last-second brake: a third of the fall is the limit from any height', () => {
    for (const h of [24.5, 31.5, 38.5]) { const total = h + 0.5; const ok = fall(h, h - total * 0.31); expect(ok).not.toBe('crash'); expect(ok as number).toBeLessThan(5); expect(fall(h, h - total * 0.4)).toBe('crash'); }
  });
  it('scores later braking and closer landings higher', () => { expect(dropPoints(0)).toBe(1000); expect(dropPoints(2)).toBeGreaterThan(dropPoints(8)); expect(landPoints(5)).toBe(150); expect(landPoints(50)).toBe(75); expect(landPoints(300)).toBe(0); });
  it('manual dispatch leaves every call to the player', () => { const s = new Simulation(); s.dispatch.manual = true; s.dispatch.press(5, 1); for (let i = 0; i < 240 * 5; i++) s.step(); expect(s.cars.every((c) => !c.hallUp[5] && c.floor === 0)).toBe(true); });
  it('every fault in Fix it fast has a part to pick', () => { for (const f of FAULTS) expect(PARTS.some((p) => p.id === f.part)).toBe(true); });
});
