import { describe, expect, it } from 'vitest';
import { POWER } from '../src/config';
import { Simulation } from '../src/sim/simulation';

describe('whole building', () => {
  it('outage: brake clamps, generator starts, service resumes, then returns to grid', () => {
    const s = new Simulation(); s.cars[0].carCalls[9] = true; for (let i = 0; i < 240 * 6; i++) s.step();
    s.power.setGrid('outage'); s.settings.autoRescue = false; for (let i = 0; i < 240 * 3; i++) s.step();
    expect(Math.abs(s.cars[0].hoist.v)).toBeLessThan(0.01); expect(s.cars[0].brake.lift).toBe(0); expect(s.power.emergencyLight).toBe(true);
    for (let i = 0; i < 240 * 30; i++) s.step(); expect(s.power.source).toBe('gen'); expect(s.power.live).toBe(true);
    s.cars[0].carCalls[2] = true; for (let i = 0; i < 240 * 40; i++) s.step(); expect(s.cars[0].floor).toBe(2);
    s.power.setGrid('ok'); for (let i = 0; i < 240 * 40; i++) s.step(); expect(s.power.source).toBe('grid');
  });
  it('rescue battery brings a trapped car to a floor in the lighter direction', () => {
    const s = new Simulation(); s.power.atsAuto = false; s.cars[0].carCalls[9] = true; for (let i = 0; i < 240 * 6; i++) s.step();
    s.power.setGrid('outage'); for (let i = 0; i < 240; i++) s.step(); const x = s.cars[0].hoist.x;
    for (let i = 0; i < 240 * 40; i++) s.step(); expect(s.cars[0].hoist.x).toBeGreaterThan(x); expect(Math.abs(s.cars[0].levelError)).toBeLessThan(0.01); expect(s.cars[0].doors.pos).toBeGreaterThan(0.9);
  });
  it('never moves with doors unlocked, except re-levelling, through a busy ten minutes', () => {
    const s = new Simulation({}, 3); s.settings.spawnPerMinute = 9; let worst = 0;
    for (let i = 0; i < 240 * 600; i++) { s.step(); for (const c of s.cars) if (!c.doors.locked) { expect(Math.abs(c.levelError)).toBeLessThan(0.03); if (!c.relevelling) worst = Math.max(worst, Math.abs(c.hoist.v)); } }
    expect(worst).toBeLessThan(0.12); expect(s.people.delivered).toBeGreaterThan(50); expect(s.cars[0].trips + s.cars[1].trips).toBe(0);
  });
  it('gives the same result at 30, 60 and 144 fps', () => {
    const out = [30, 60, 144].map((fps) => { const s = new Simulation({}, 11); s.settings.spawnPerMinute = 20; while (s.steps < 240 * 60) { s.advance(1 / fps); } const extra = s.steps; return { extra, s }; });
    const max = Math.max(...out.map((o) => o.extra)); out.forEach((o) => { while (o.s.steps < max) o.s.step(); });
    const sig = out.map((o) => JSON.stringify([o.s.cars.map((c) => [c.hoist.x, c.hoist.v, c.hoist.t1, c.motor.temp]), o.s.people.delivered, o.s.power.imported]));
    expect(sig[1]).toBe(sig[0]); expect(sig[2]).toBe(sig[0]);
  });
  it('on generator, two full cars starting together trip it, and staggered starts do not', () => {
    const go = (stagger: boolean) => { const s = new Simulation({}, 3); s.settings.stagger = stagger; s.power.setGrid('outage'); for (let i = 0; i < 240 * 20; i++) s.step(); expect(s.power.source).toBe('gen'); s.cars.forEach((c) => { c.extraLoad = 1000; c.carCalls[10] = true; }); for (let i = 0; i < 240 * 40; i++) s.step(); return s; };
    expect(go(false).power.gen.tripReason).toMatch(/Overload/);
    const ok = go(true); expect(ok.power.gen.state).toBe('running'); expect(ok.cars.map((c) => c.floor)).toEqual([10, 10]);
  });
  it('uses the supply constants it documents', () => { expect(POWER.freq).toBe(50); });
});
