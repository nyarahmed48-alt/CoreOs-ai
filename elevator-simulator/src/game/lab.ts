import type { Game } from './game';

export interface Experiment { id: string; name: string; text: string; run: (g: Game, car: number) => void; }
const ready = (g: Game, i: number, floor: number, load = 0) => { const c = g.sim.cars[i]; c.setMode('auto'); g.placeCar(i, floor); c.extraLoad = load; c.loadCell = load; c.hoist.settle(load); };
export const EXPERIMENTS: Experiment[] = [
  { id: 'cut1', name: 'Cut one rope', text: 'The others stretch a little more and carry on. One 10 mm rope alone can hold a full car.', run: (g, i) => g.cutRopes(i, 1) },
  { id: 'cutAll', name: 'Cut every rope', text: 'Free fall. The governor trips at 2.875 m/s and the safety gear bites the rails.', run: (g, i) => { ready(g, i, 9, 300); g.cutRopes(i, 99); g.slowMo(); } },
  { id: 'brake', name: 'Fail the brake', text: 'With the drive off and an empty car, the counterweight wins and the car runs away upward. The rope brake has to catch it.', run: (g, i) => { ready(g, i, 1); const c = g.sim.cars[i]; c.brake.failed = true; c.mainBreaker = false; g.sim.log('lab', i, `Lab: brake of car ${i + 1} failed, drive isolated`, true); } },
  { id: 'over', name: 'Overspeed down', text: 'The drive is told to exceed its limit going down, as in a yearly inspection.', run: (g, i) => { ready(g, i, 11, 500); const c = g.sim.cars[i]; c.dir = -1; c.carCalls[0] = true; c.overspeedTest = true; g.sim.log('lab', i, `Lab: overspeed test on car ${i + 1}`); } },
  { id: 'pit', name: 'No governor, no ropes', text: 'Governor disabled and all ropes cut. Only the oil buffer in the pit is left.', run: (g, i) => { ready(g, i, 5, 300); g.sim.cars[i].safety.governorEnabled = false; g.cutRopes(i, 99); g.slowMo(); } },
  { id: 'power', name: 'Cut power at speed', text: 'The brake is held open by electricity, so losing power clamps it.', run: (g) => { g.sim.power.atsAuto = false; g.sim.power.setGrid('outage'); } },
];
export function resetLab(g: Game, i: number) {
  const c = g.sim.cars[i]; for (const p of ['brake', 'ropes', 'motor', 'doors', 'sensors', 'fuse'] as const) g.sim.service(p, i); c.safety.governorEnabled = c.safety.gearEnabled = c.safety.ropeBrakeEnabled = true; c.overspeedTest = false; c.mainBreaker = true; c.extraLoad = 0; c.brake.temp = 24; c.driveFault = ''; c.safety.reset(); c.safety.eStop = c.safety.pitStop = false; c.hoist.peakBufferSpeed = 0; g.placeCar(i, 0); if (g.sim.power.grid === 'outage') g.sim.power.setGrid('ok'); g.sim.power.atsAuto = true; g.timeScale = 1;
}
