import { describe, expect, it } from 'vitest';
import { DEFAULTS, ElevatorParams, SIM, TRAVEL } from '../src/config';
import { Elevator } from '../src/sim/controller';
import { Generator } from '../src/sim/generator';
import { PowerSystem } from '../src/sim/power';

const ideal: Partial<ElevatorParams> = { ropeMass: false, guideFriction: false, airDrag: false };
const near = (v: number, target: number, tol = 0.03) => expect(Math.abs(v - target), `${v.toFixed(4)} vs ${target}`).toBeLessThanOrEqual(Math.abs(target) * tol);
const env = { drive: 1, control: true, rescue: false, mayStart: true, speedCap: Infinity };

function car(load: number, extra: Partial<ElevatorParams> = {}, floor = 0) {
  const e = new Elevator({ ...DEFAULTS, ...ideal, ...extra }, 0, floor);
  e.extraLoad = load; e.loadCell = load; e.hoist.settle(load); return e;
}
function run(e: Elevator, s: number, each?: () => boolean | void) { for (let i = 0; i < s / SIM.dt; i++) { e.step(SIM.dt, env); if (each?.()) return; } }
/** Average motor values while cruising at full speed. */
function cruise(load: number, up: boolean) {
  const e = car(load, {}, up ? 0 : 11); e.carCalls[up ? 11 : 0] = true;
  let n = 0, tq = 0, mech = 0, elec = 0, rpm = 0;
  run(e, 25, () => { if (Math.abs(e.ref.v) > 2.4999) { n++; tq += e.motor.torque; mech += e.motor.mech; elec += e.motor.elec; rpm += (e.hoist.omega * 60) / (2 * Math.PI); } });
  expect(n).toBeGreaterThan(500);
  return { tq: tq / n, mech: mech / n, elec: elec / n, rpm: rpm / n };
}
function hold(load: number, extra: Partial<ElevatorParams> = {}) {
  const e = car(load, extra, 5); e.setMode('manual'); e.lever = 0.031; run(e, 0.3); e.lever = 0;
  // keep the brake open with zero speed commanded
  e.state = 'running'; (e as unknown as { target: number }).target = 5;
  let n = 0, tq = 0;
  run(e, 4, () => { e.state = 'running'; e.target = 5; e.relevelling = true; if (e.brake.lift > 0.9) { n++; if (n > 480) tq += e.motor.torque; } });
  return { e, torque: tq / (n - 480) };
}

describe('hoist physics', () => {
  it('500 kg is balanced: no torque to hold', () => { expect(Math.abs(hold(500).torque)).toBeLessThan(613 * 0.03); });
  it('1000 kg needs about 613 N·m to hold', () => { near(hold(1000).torque, 613); });
  it('1000 kg up at 2.5 m/s: 12.3 kW mechanical, 14.4 kW electrical, 191 rpm', () => {
    const c = cruise(1000, true); near(c.mech, 12300); near(c.elec, 14400); near(c.rpm, 191);
  });
  it('empty car up regenerates about 10.4 kW', () => { near(cruise(0, true).elec, -10400); });
  it('static tension ratio 1.29 against a limit of 1.87', () => {
    const { e } = hold(1000); near(e.hoist.ratio, 1.29); near(e.hoist.limit, 1.87); expect(e.hoist.slipping).toBe(false);
  });
  it('friction 0.08 drops the limit to 1.286 and the ropes slip', () => {
    const e = car(1000, { mu: 0.08 }, 6); e.levelComp = false; e.outOfService = true; run(e, 3);
    near(e.hoist.limit, 1.286); expect(e.hoist.slipping).toBe(true); expect(e.hoist.x).toBeLessThan(6 * 3.5 - 0.02);
    expect(Math.abs(e.hoist.omega)).toBeLessThan(1e-6);
  });
  it('brake failure with an empty car accelerates upward at 1.27 m/s²', () => {
    const e = car(0, {}, 2); e.brake.failed = true; const v0 = e.hoist.v;
    for (let i = 0; i < 240; i++) e.step(SIM.dt, { ...env, drive: 0 });
    near((e.hoist.v - v0) / 1, 1.27); expect(e.hoist.v).toBeGreaterThan(0);
  });
  it('all ropes cut: governor at 2.875 m/s after 0.42 m, then the gear stops the car', () => {
    const e = car(500, {}, 8), x0 = e.hoist.x; e.hoist.ropesIntact = 0; let peak = 0;
    run(e, 5, () => { if (e.safety.gearEngaged) peak = Math.max(peak, e.hoist.a / 9.81); });
    near(e.safety.tripSpeed, 2.875); near(x0 - e.safety.tripTravel, 0.42);
    expect(e.safety.gearEngaged).toBe(true); expect(Math.abs(e.hoist.v)).toBeLessThan(1e-6);
    expect(peak).toBeGreaterThan(0.2); expect(peak).toBeLessThan(1.0); expect(x0 - e.hoist.x).toBeLessThan(3);
  });
  it('safety gear decelerates every load between 0.2 g and 1.0 g', () => {
    for (const load of [0, 300, 1000]) {
      const e = car(load, {}, 9); e.hoist.ropesIntact = 0; let a = 0;
      run(e, 4, () => { if (e.safety.gearEngaged) a = Math.max(a, e.hoist.a / 9.81); });
      expect(a).toBeGreaterThan(0.2); expect(a).toBeLessThan(1.0);
    }
  });
  it('rope brake stops upward overspeed', () => {
    const e = car(0, {}, 0); e.brake.failed = true;
    for (let i = 0; i < 240 * 6; i++) e.step(SIM.dt, { ...env, drive: 0 });
    expect(e.safety.ropeBrakeOn).toBe(true); expect(Math.abs(e.hoist.v)).toBeLessThan(0.02); expect(e.hoist.x).toBeLessThan(TRAVEL);
  });
  it('buffers stop a car in the pit', () => {
    const e = car(500, {}, 1); e.safety.governorEnabled = false; e.hoist.ropesIntact = 0; run(e, 8);
    expect(Math.abs(e.hoist.v)).toBeLessThan(0.02); expect(e.hoist.x).toBeGreaterThan(-1.1); expect(e.hoist.x).toBeLessThan(-0.5);
  });
});

describe('ride quality', () => {
  it('stops within ±5 mm for every load and direction with all losses on', () => {
    for (const load of [0, 500, 1000]) for (const [a, b] of [[0, 11], [11, 0], [3, 4], [7, 5]]) {
      const e = new Elevator({ ...DEFAULTS }, 0, a); e.extraLoad = load; e.loadCell = load; e.hoist.settle(load);
      e.carCalls[b] = true; let done = -1; e.onArrive = (f) => { done = f; };
      let vmax = 0, amax = 0; run(e, 40, () => { vmax = Math.max(vmax, Math.abs(e.hoist.v)); if (e.state === 'running') amax = Math.max(amax, Math.abs(e.hoist.a)); return done >= 0; });
      expect(done).toBe(b); expect(Math.abs(e.levelError), `load ${load} ${a}->${b}`).toBeLessThan(0.005);
      expect(vmax).toBeLessThan(2.6); expect(amax).toBeLessThan(1.6);
    }
  });
  it('dips when loaded at the bottom and re-levels', () => {
    const e = new Elevator({ ...DEFAULTS }, 0, 0); run(e, 1); e.openDoor(); e.holdDoor = true; run(e, 3); const before = e.hoist.x;
    e.extraLoad = 900; run(e, 0.25); expect(before - e.hoist.x).toBeGreaterThan(0.004); run(e, 6); expect(Math.abs(e.levelError)).toBeLessThan(0.007); expect(e.doors.pos).toBeGreaterThan(0.9);
  });
  it('bounces more at the bottom than at the top', () => {
    const dip = (f: number) => { const e = car(0, {}, f); run(e, 1); const x = e.hoist.x; e.levelComp = false; e.extraLoad = 800; let m = 0; run(e, 1, () => { m = Math.max(m, x - e.hoist.x); }); return m; };
    expect(dip(0)).toBeGreaterThan(dip(11) * 2);
  });
  it('comp chain removes most of the rope weight imbalance', () => {
    const pull = (chain: boolean) => { const e = new Elevator({ ...DEFAULTS, compChain: chain }, 0, 0); e.hoist.settle(500); return Math.abs(e.hoist.t1 - e.hoist.t2); };
    expect(pull(false)).toBeGreaterThan(pull(true) * 4);
  });
});

describe('energy', () => {
  it('balances over a full trip', () => {
    for (const [load, a, b] of [[1000, 0, 11], [0, 0, 11], [700, 11, 2]]) {
      const e = car(load, { guideFriction: true, airDrag: true }, a); run(e, 0.5);
      const e0 = e.hoist.mechanicalEnergy(load), L = { ...e.hoist.energy }; e.carCalls[b] = true; let done = false; e.onArrive = () => { done = true; };
      let elec = 0, loss = 0; run(e, 40, () => { elec += e.motor.elec * SIM.dt; loss += e.motor.loss * SIM.dt; return done; });
      const E = e.hoist.energy, out = E.friction - L.friction + E.brake - L.brake + E.slip - L.slip + E.rope - L.rope, dE = e.hoist.mechanicalEnergy(load) - e0;
      const scale = Math.max(Math.abs(dE), Math.abs(elec));
      expect(Math.abs(elec - loss - out - dE), `load ${load}: in ${elec - loss}, stored ${dE}, lost ${out}`).toBeLessThan(scale * 0.03);
    }
  });
});

describe('power', () => {
  it('generator makes 50 Hz at 1500 rpm after a real start', () => {
    const g = new Generator(); g.choke = true; g.start(); let t = 0;
    while (!g.ready && t < 40) { g.step(SIM.dt, 0, false); t += SIM.dt; }
    for (let i = 0; i < 1200; i++) g.step(SIM.dt, 0, false);
    expect(t).toBeGreaterThan(4); expect(t).toBeLessThan(25); near(g.rpm, 1500); near(g.freq, 50); near(g.volts, 400);
    expect(g.freq).toBeCloseTo((4 * g.rpm) / 120, 6);
  });
  it('a block load bogs the engine down and it recovers', () => {
    const g = new Generator(); g.choke = true; g.start(); for (let i = 0; i < 240 * 20; i++) g.step(SIM.dt, 0, false);
    let min = 60; for (let i = 0; i < 240 * 10; i++) { g.step(SIM.dt, 33000, true); min = Math.min(min, g.freq); }
    expect(min).toBeLessThan(49); expect(min).toBeGreaterThan(44); near(g.freq, 50, 0.01); expect(g.state).toBe('running');
  });
  it('both cars full, accelerating up at 2.5 m/s: about 57 kW, which trips the generator', () => {
    const cars = [0, 1].map(() => car(1000, { jerk: 1000 })); let peak = 0;
    cars.forEach((c) => (c.carCalls[11] = true));
    for (let i = 0; i < 240 * 4; i++) { cars.forEach((c) => c.step(SIM.dt, env)); peak = Math.max(peak, cars[0].pElec + cars[1].pElec); }
    near(peak, 57000, 0.05);
    const F = 500 * 9.81 + cars[0].hoist.equivalentMass(1000); near((2 * F * 2.5) / 0.85, 57000);
    const g = new Generator(); g.choke = true; g.start(); for (let i = 0; i < 240 * 20; i++) g.step(SIM.dt, 0, false);
    for (let i = 0; i < 240 * 2; i++) g.step(SIM.dt, 57000, true);
    expect(g.state).toBe('tripped'); expect(g.tripReason).toMatch(/Overload/);
  });
  it('regeneration: exported on grid, burned in the resistor on generator, trips the drive with neither', () => {
    const grid = new PowerSystem(); for (let i = 0; i < 480; i++) grid.step(SIM.dt, [-30000, 0], 0);
    expect(grid.exported).toBeGreaterThan(0);
    const mk = () => { const p = new PowerSystem(); p.shed = { lights: true, fans: true, pumps: true }; p.atsAuto = false; p.gridBreaker = false; p.gen.choke = true; p.gen.start(); for (let i = 0; i < 240 * 20; i++) p.step(SIM.dt, [0, 0], 0); p.closeGenBreaker(); p.transfer('gen'); for (let i = 0; i < 240 * 4; i++) p.step(SIM.dt, [0, 0], 0); return p; };
    const a = mk(); expect(a.source).toBe('gen'); let trip: unknown = null;
    for (let i = 0; i < 480; i++) trip = a.step(SIM.dt, [-10400, 0], 0)[0] ?? trip;
    expect(trip).toBeNull(); expect(a.resistorTemp).toBeGreaterThan(40); expect(a.gen.state).toBe('running');
    const b = mk(); b.resistorOn = false; for (let i = 0; i < 480 && !trip; i++) trip = b.step(SIM.dt, [-10400, 0], 0)[0];
    expect(trip).toBe('high');
  });
});
