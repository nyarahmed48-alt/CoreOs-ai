import { BUILDING, PASSENGER } from '../config';
import { Elevator } from './controller';
import { Rng } from './rng';

export type PersonState = 'waiting' | 'boarding' | 'riding' | 'leaving' | 'walkoff' | 'still';
export interface Person {
  id: number; mass: number; from: number; to: number; state: PersonState;
  x: number; z: number; tx: number; tz: number; heading: number; walking: number;
  floor: number; car: number; slot: number; born: number; waited: number; inCar: boolean; tint: number; stage: number;
}
/** Standing places on the car floor, relative to the car centre. */
export const CAR_SLOTS = [[-0.5, -0.45], [0.5, -0.45], [0, -0.45], [-0.5, 0], [0.5, 0], [0, 0.02], [-0.25, -0.22], [0.25, -0.22], [-0.5, 0.42], [0.5, 0.42], [-0.22, 0.4], [0.22, 0.4], [0, 0.25]] as const;
export const CAR_Z = -1.12; // m, car centre behind the landing sill
const DOOR_Z = 0.35;

export class Passengers {
  list: Person[] = []; private nextId = 1;
  delivered = 0; waitSum = 0; maxWait = 0; gaveUp = 0; rideErrors = 0; satisfaction = 88;
  onDelivered: (p: Person) => void = () => {};
  onGaveUp: (p: Person) => void = () => {};
  constructor(private rng: Rng) {}

  spawn(from: number, to: number, mass = this.rng.range(PASSENGER.minMass, PASSENGER.maxMass)): Person {
    const queue = this.list.filter((q) => q.state === 'waiting' && q.floor === from).length;
    const side = queue % 2 ? 1 : -1, row = Math.floor(queue / 6), col = Math.floor((queue % 6) / 2);
    const tx = side * (0.35 + col * 0.72), tz = 1.75 + row * 0.8;
    const p: Person = { id: this.nextId++, mass, from, to, state: 'waiting', x: tx + side * 1.5, z: tz + 3.5, tx, tz, heading: 0, walking: 0, floor: from, car: -1, slot: -1, born: 0, waited: 0, inCar: false, tint: this.rng.next(), stage: 0 };
    this.list.push(p); return p;
  }
  aboard(car: number) { return this.list.filter((p) => p.inCar && p.car === car); }

  /** Runs at a quarter of the physics rate; people do not need 240 Hz. */
  step(dt: number, cars: Elevator[], callHall: (floor: number, dir: 1 | -1) => void, blockedByPlayer: boolean[]) {
    const crossing = cars.map((_, i) => blockedByPlayer[i]);
    for (const p of this.list) {
      if (p.state === 'waiting') this.wait(p, dt, cars, callHall);
      else if (p.state === 'boarding') {
        const c = cars[p.car];
        if (!p.inCar && (c.doors.pos < 0.75 || c.state !== 'idle' && !c.relevelling || c.floor !== p.floor)) { this.requeue(p); continue; }
        if (p.stage === 0 && this.move(p, dt)) { p.stage = 1; const s = CAR_SLOTS[p.slot]; p.tx = BUILDING.shaftX[p.car] + s[0]; p.tz = CAR_Z + s[1]; }
        else if (p.stage === 1) {
          if (this.move(p, dt)) { p.state = 'riding'; c.carCalls[p.to] = c.floor !== p.to; }
          if (p.z < 0 && !p.inCar) { p.inCar = true; }
        }
        if (p.stage === 1 && p.z > -0.45) crossing[p.car] = true;
      } else if (p.state === 'riding') {
        const c = cars[p.car];
        p.walking = 0;
        if (c.state === 'idle' && c.doors.pos > 0.85 && (c.floor === p.to || c.outOfService || c.evacuate)) {
          p.state = 'leaving'; p.stage = 0; p.floor = c.floor; p.tx = BUILDING.shaftX[p.car] + (p.slot % 2 ? 0.2 : -0.2); p.tz = DOOR_Z + 0.2;
        } else if (c.state === 'idle' && c.doors.locked && !c.carCalls[p.to] && c.mode === 'auto' && c.floor !== p.to) c.carCalls[p.to] = true;
      } else if (p.state === 'leaving') {
        const c = cars[p.car];
        if (p.stage === 0) {
          if (c.doors.pos < 0.6 && p.inCar) { p.state = 'riding'; continue; }
          if (Math.abs(p.z) < 0.5) crossing[p.car] = true;
          if (this.move(p, dt)) { p.stage = 1; p.tx = p.x + (p.id % 2 ? 2.4 : -2.4); p.tz = 7.5; this.arrived(p, c); }
          if (p.z > 0) p.inCar = false;
        } else if (this.move(p, dt)) p.state = 'walkoff';
      }
    }
    this.list = this.list.filter((p) => p.state !== 'walkoff');
    cars.forEach((c, i) => {
      c.peopleLoad = 0; for (const p of this.list) if (p.inCar && p.car === i) c.peopleLoad += p.mass;
      c.doors.blocked = crossing[i];
    });
  }

  private arrived(p: Person, c: Elevator) {
    const step = Math.abs(c.levelError) * 1000;
    if (p.floor !== p.to) { p.from = p.floor; p.state = 'waiting'; p.stage = 0; p.car = -1; p.inCar = false; p.tx = (p.id % 5) * 0.6 - 1.2; p.tz = 2; this.mood(-4); return; }
    this.delivered++; this.waitSum += p.waited; this.maxWait = Math.max(this.maxWait, p.waited);
    if (step > 15) { this.rideErrors++; this.mood(-1.5); }
    this.mood(p.waited < 25 ? 0.9 : p.waited < 45 ? 0.1 : -1.4);
    this.onDelivered(p);
  }
  mood(d: number) { this.satisfaction = Math.max(0, Math.min(100, this.satisfaction + d)); }

  private wait(p: Person, dt: number, cars: Elevator[], call: (f: number, d: 1 | -1) => void) {
    this.move(p, dt); p.born += dt; p.waited += dt;
    const d: 1 | -1 = p.to > p.floor ? 1 : -1;
    if (p.waited > PASSENGER.patience) {
      p.state = 'leaving'; p.stage = 1; p.tx = 6.5; p.tz = 6; this.gaveUp++; this.mood(-3); this.onGaveUp(p); return;
    }
    let open = false;
    for (const c of cars) {
      if (c.floor !== p.floor || c.state !== 'idle' || c.doors.pos < 0.8 || c.doors.cmd === 'close' || c.outOfService || !c.safety.chainClosed || c.mode !== 'auto') continue;
      if (c.dir !== 0 && c.dir !== d) continue;
      open = true;
      const mates = this.list.filter((q) => q.car === c.id && (q.inCar || q.state === 'boarding'));
      const mass = mates.reduce((s, q) => s + q.mass, 0) + c.playerLoad + c.extraLoad;
      if (mass + p.mass > c.p.ratedLoad || mates.length >= CAR_SLOTS.length) { open = false; continue; }
      if (mates.some((q) => q.state === 'leaving') ) continue;
      const used = new Set(mates.map((q) => q.slot));
      p.slot = CAR_SLOTS.findIndex((_, i) => !used.has(i)); p.car = c.id; p.state = 'boarding'; p.stage = 0;
      if (c.dir === 0) c.dir = d;
      p.tx = BUILDING.shaftX[c.id] + (p.slot % 2 ? 0.22 : -0.22); p.tz = DOOR_Z; c.doorTimer = Math.max(c.doorTimer, 1.6);
      return;
    }
    if (!open && p.born > 1.2) call(p.floor, d);
  }
  private requeue(p: Person) { p.state = 'waiting'; p.stage = 0; p.car = -1; p.slot = -1; p.tx = ((p.id * 7) % 5) * 0.7 - 1.4; p.tz = 1.8; }

  private move(p: Person, dt: number): boolean {
    const dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz), s = PASSENGER.walk * dt;
    if (d <= s) { p.x = p.tx; p.z = p.tz; p.walking = 0; return true; }
    p.x += (dx / d) * s; p.z += (dz / d) * s; p.heading = Math.atan2(dx, dz); p.walking += s; return false;
  }
}
