import { ECONOMY, GEN } from '../config';
import { FAULTS } from '../sim/faults';
import type { Game } from './game';

export interface Upgrade { id: string; name: string; text: string; cost: number; apply: (g: Game) => void; }
export const UPGRADES: Upgrade[] = [
  { id: 'smart', name: 'Smart dispatch', text: 'Estimates arrival times, parks idle cars and trims door time.', cost: 1400, apply: (g) => (g.sim.dispatch.smart = true) },
  { id: 'accel', name: 'Retuned drives', text: 'Acceleration 1.2 m/s² and jerk 1.6 m/s³. Quicker, still comfortable.', cost: 900, apply: (g) => { for (const i of [0, 1]) { g.sim.setParam(i, 'accel', 1.2); g.sim.setParam(i, 'jerk', 1.6); } } },
  { id: 'led', name: 'LED lighting', text: 'Lighting load falls from 6.0 to 2.4 kW.', cost: 650, apply: (g) => (g.sim.power.lightsScale = 0.4) },
  { id: 'eff', name: 'High-efficiency drives', text: 'Drive efficiency 85 % to 92 %, in both directions.', cost: 1700, apply: (g) => { for (const i of [0, 1]) g.sim.setParam(i, 'driveEff', 0.92); } },
  { id: 'monitor', name: 'Condition monitoring', text: 'Names the faulty part instead of only showing symptoms.', cost: 1100, apply: () => {} },
];
export interface CareerState { money: number; day: number; t: number; running: boolean; upgrades: string[]; stats: { fares: number; energy: number; fuel: number; repairs: number; penalties: number }; base: { imported: number; exported: number; delivered: number; wait: number; gaveUp: number }; nextFault: number; nextGrid: number; best: number; }
export const freshCareer = (): CareerState => ({ money: ECONOMY.startMoney, day: 1, t: 0, running: false, upgrades: [], stats: { fares: 0, energy: 0, fuel: 0, repairs: 0, penalties: 0 }, base: { imported: 0, exported: 0, delivered: 0, wait: 0, gaveUp: 0 }, nextFault: 60, nextGrid: 100, best: 0 });

/** Turns a building simulation into a business. */
export class Career {
  s = freshCareer();
  constructor(private g: Game) {}
  startDay() {
    const s = this.s, S = this.g.sim; s.t = 0; s.running = true; s.stats = { fares: 0, energy: 0, fuel: 0, repairs: 0, penalties: 0 }; s.base = { imported: S.power.imported, exported: S.power.exported, delivered: S.people.delivered, wait: S.people.waitSum, gaveUp: S.people.gaveUp }; S.people.maxWait = 0;
    s.nextFault = s.day === 1 ? 1e9 : 40 + S.rng.next() * 110; s.nextGrid = s.day < 3 ? 1e9 : 60 + S.rng.next() * 120; for (const u of UPGRADES) if (s.upgrades.includes(u.id)) u.apply(this.g); this.g.hour = 7; this.g.ui.toast(`Day ${s.day}: doors open`, false);
  }
  update(dt: number) {
    const s = this.s, S = this.g.sim; if (!s.running) { S.settings.spawnPerMinute = 0; return; } s.t += dt; const p = s.t / ECONOMY.dayLength; this.g.hour = 7 + p * 12;
    const peak = p < 0.3 ? 1.3 : p > 0.72 ? 1.25 : 0.8; S.settings.pattern = p < 0.3 ? 'up' : p > 0.72 ? 'down' : 'mixed'; S.settings.spawnPerMinute = p > 0.95 ? 0 : Math.min(9, 2.4 + s.day * 0.55) * peak;
    if (s.t > s.nextFault) { s.nextFault = s.t + Math.max(45, 170 - s.day * 12) * S.rng.range(0.7, 1.3); if (S.activeFaults().length < 2) { const f = FAULTS[S.rng.int(0, FAULTS.length - 1)]; S.injectFault(f.id, S.rng.int(0, 1)); if (s.upgrades.includes('monitor')) this.g.ui.toast(`Monitoring: ${f.name}`, true); } }
    if (s.t > s.nextGrid) { s.nextGrid = s.t + 200; S.power.setGrid(S.rng.next() < 0.6 ? 'outage' : 'brownout', S.rng.range(25, 60)); }
    if (p >= 1 && (S.people.list.length === 0 || p > 1.12)) this.endDay();
  }
  fare(wait: number) { const f = wait < 30 ? ECONOMY.fare : ECONOMY.slowFare; this.s.money += f; this.s.stats.fares += f; }
  spend(n: number, what: 'repairs' | 'fuel' | 'penalties') { this.s.money -= n; this.s.stats[what] += n; }
  private endDay() {
    const s = this.s, S = this.g.sim, b = s.base; s.running = false; const kwh = (S.power.imported - b.imported) / 3.6e6, back = (S.power.exported - b.exported) / 3.6e6; s.stats.energy = kwh * ECONOMY.energyPrice * 10 - back * ECONOMY.exportPrice * 10; s.money -= s.stats.energy;
    const served = S.people.delivered - b.delivered, wait = served ? (S.people.waitSum - b.wait) / served : 0, lost = S.people.gaveUp - b.gaveUp; const safety = Math.max(0, 100 - this.g.incidentsToday * 40 - S.activeFaults().length * 10); this.g.ui.dayReport({ day: s.day, served, wait, max: S.people.maxWait, lost, kwh, back, safety, satisfaction: S.people.satisfaction, stats: s.stats, money: s.money }); s.best = Math.max(s.best, s.money); s.day++; this.g.incidentsToday = 0; this.g.saveGame('auto');
  }
  buy(id: string): boolean { const u = UPGRADES.find((q) => q.id === id)!; if (this.s.money < u.cost || this.s.upgrades.includes(id)) return false; this.s.money -= u.cost; this.s.upgrades.push(id); u.apply(this.g); return true; }
  refuelCost() { return (GEN.tank - this.g.sim.power.gen.fuel) * ECONOMY.fuelPrice; }
}
