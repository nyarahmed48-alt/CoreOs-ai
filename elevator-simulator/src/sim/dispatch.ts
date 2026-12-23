import { BUILDING } from '../config';
import { Elevator } from './controller';

const FH = BUILDING.floorHeight, NF = BUILDING.floors;
export interface HallCall { floor: number; dir: 1 | -1; car: number; age: number; }

/** Group control. "collective" picks the nearest suitable car; "smart" minimises estimated arrival time. */
export class Dispatcher {
  calls: HallCall[] = []; smart = false; /** A person sends the cars, so calls are only collected. */ manual = false; private t = 0;
  press(floor: number, dir: 1 | -1) {
    if (floor === NF - 1 && dir > 0) dir = -1;
    if (floor === 0 && dir < 0) dir = 1;
    if (!this.calls.some((c) => c.floor === floor && c.dir === dir)) { this.calls.push({ floor, dir, car: -1, age: 0 }); this.t = 0; }
  }
  has(floor: number, dir: 1 | -1) { return this.calls.some((c) => c.floor === floor && c.dir === dir); }

  step(dt: number, cars: Elevator[]) {
    // A car clears its own flag when it answers, so drop calls whose flag has gone.
    this.calls = this.calls.filter((c) => { c.age += dt; if (c.car < 0) return true; const e = cars[c.car]; return c.dir > 0 ? e.hallUp[c.floor] : e.hallDown[c.floor]; });
    if (this.manual) { this.calls.length = 0; return; }
    this.t -= dt; if (this.t > 0) return; this.t = 0.5;
    // Smart dispatch also spreads idle cars: one waits in the lobby, one part way up.
    const low = cars[0].hoist.x <= cars[1].hoist.x ? 0 : 1;
    cars.forEach((e) => { e.park = this.smart ? (e.id === low ? 0 : 6) : null; });
    for (const c of this.calls) {
      let best = -1, cost = Infinity;
      for (const e of cars) {
        if (!e.readyToServe) continue;
        const departing = e.floor === c.floor && e.state === 'idle' && (e.isFull || (e.doors.cmd === 'close' && e.loadCell > 40)) ? 14 : 0;
        const k = (this.smart ? this.eta(e, c) : this.distance(e, c)) + departing - (c.car === e.id ? 4 : 0); // stay with the present choice unless clearly worse
        if (k < cost) { cost = k; best = e.id; }
      }
      if (best === c.car) continue;
      this.flag(cars, c, false); c.car = best; this.flag(cars, c, true);
    }
  }
  private flag(cars: Elevator[], c: HallCall, on: boolean) { if (c.car < 0) return; (c.dir > 0 ? cars[c.car].hallUp : cars[c.car].hallDown)[c.floor] = on; }

  private distance(e: Elevator, c: HallCall) {
    const d = (c.floor * FH - e.hoist.x) / FH, toward = e.dir === 0 || Math.sign(d) === e.dir;
    if (e.dir === 0) return Math.abs(d);
    return toward && e.dir === c.dir ? Math.abs(d) : Math.abs(d) + 12;
  }
  /** Estimated seconds until the car could open its doors for this call, counting stops on the way. */
  private eta(e: Elevator, c: HallCall) {
    const stops = new Set<number>(); for (let f = 0; f < NF; f++) if (e.carCalls[f] || (e.hallUp[f] || e.hallDown[f]) && f !== c.floor) stops.add(f);
    const v = Math.max(0.5, Math.min(e.p.speedLimit, e.p.ratedSpeed)), leg = 9;
    let pos = e.hoist.x / FH, dir = e.dir || Math.sign(c.floor - pos) || c.dir, t = e.doors.pos > 0.1 ? 3 : 0;
    for (let pass = 0; pass < 3; pass++) {
      const on = [...stops].filter((f) => (f - pos) * dir > 0.05), end = on.length ? (dir > 0 ? Math.max(...on) : Math.min(...on)) : pos;
      const reach = (c.floor - pos) * dir >= -0.05 && (dir === c.dir || (c.floor - end) * dir >= 0);
      if (reach) { t += (Math.abs(c.floor - pos) * FH) / v + leg * on.filter((f) => (c.floor - f) * dir > 0).length; break; }
      t += (Math.abs(end - pos) * FH) / v + leg * on.length; on.forEach((f) => stops.delete(f)); pos = end; dir = -dir;
    }
    return t + (e.loadCell / e.p.ratedLoad > 0.75 ? 15 : 0) - Math.min(8, c.age * 0.1);
  }
}
