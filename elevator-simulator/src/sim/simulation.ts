import { BUILDING, DEFAULTS, ElevatorParams, PASSENGER, POWER, SIM, SPEED_LOOP } from '../config';
import { CarEnv, Elevator } from './controller';
import { Dispatcher } from './dispatch';
import { FAULTS, FaultId, PARTS, PartId } from './faults';
import { Passengers } from './passengers';
import { PowerSystem } from './power';
import { Rng } from './rng';

export interface SimEvent { t: number; type: string; car: number; msg: string; bad: boolean; }

export interface Settings {
  spawnPerMinute: number; pattern: 'mixed' | 'up' | 'down'; stagger: boolean; genSpeedCap: boolean; autoRescue: boolean; softLanding: boolean;
}

/** The whole building. Knows nothing about rendering. */
export class Simulation {
  time = 0; steps = 0; rng: Rng;
  cars: Elevator[]; power = new PowerSystem(); people: Passengers; dispatch = new Dispatcher();
  settings: Settings = { spawnPerMinute: 0, pattern: 'mixed', stagger: true, genSpeedCap: false, autoRescue: true, softLanding: false };
  events: SimEvent[] = []; eventCount = 0;
  playerCar = -1; playerInDoor = [false, false];
  rescue = [false, false]; private dead = 0; private accum = 0; private nextSpawn = 4;
  /** State one step ago, so rendering can interpolate between steps. */
  prev = [0, 1].map(() => ({ x: 0, y: 0, theta: 0, s: 0, door: 0 }));
  impact: { car: number; speed: number } | null = null;
  onEvent: (e: SimEvent) => void = () => {};

  constructor(params: Partial<ElevatorParams> = {}, seed = 7) {
    this.rng = new Rng(seed); this.people = new Passengers(this.rng);
    this.cars = [0, 1].map((i) => {
      const e = new Elevator({ ...DEFAULTS, ...params }, i, i === 0 ? 0 : 0);
      e.onEvent = (type, msg) => this.log(type, i, msg, ['drive', 'estop', 'door', 'oos'].includes(type));
      e.safety.onTrip = (w) => this.log(w, i, {
        'governor-down': `Governor tripped at ${Math.abs(e.hoist.v).toFixed(2)} m/s going down`, 'governor-up': `Governor tripped at ${e.hoist.v.toFixed(2)} m/s going up`,
        gear: 'Safety gear clamped the guide rails', 'rope-brake': 'Rope brake clamped the ropes', 'final-limit': 'Final limit switch opened', unintended: 'Unintended movement with doors open',
      }[w], true);
      return e;
    });
    this.power.onEvent = (type, msg, bad) => this.log(type, -1, msg, bad);
  }

  log(type: string, car: number, msg: string, bad = false) {
    const e = { t: this.time, type, car, msg, bad };
    this.eventCount++; if (msg) { this.events.push(e); if (this.events.length > 300) this.events.shift(); }
    this.onEvent(e);
  }

  /** Advance by real time. Uses whole steps only, so frame rate never changes the outcome. */
  advance(seconds: number): number {
    this.accum += seconds; let n = 0;
    while (this.accum + 1e-9 >= SIM.dt && n < SIM.maxStepsPerFrame) { this.step(); this.accum -= SIM.dt; n++; }
    if (n >= SIM.maxStepsPerFrame) this.accum = 0;
    return Math.max(0, this.accum / SIM.dt);
  }

  step() {
    const dt = SIM.dt, P = this.power;
    for (const c of this.cars) { const h = c.hoist, q = this.prev[c.id]; q.x = h.x; q.y = h.y; q.theta = h.theta; q.s = h.s; q.door = c.doors.pos; }
    this.time += dt; this.steps++;
    if (this.steps % 4 === 0) {
      this.spawnTick(dt * 4);
      this.people.step(dt * 4, this.cars, (f, d) => this.dispatch.press(f, d), this.playerInDoor);
      this.dispatch.step(dt * 4, this.cars);
      this.cars.forEach((c, i) => { c.playerLoad = this.playerCar === i ? PASSENGER.playerMass : 0; });
      this.rescueLogic(dt * 4);
    }
    const onGen = P.source === 'gen';
    for (const c of this.cars) {
      const other = this.cars[1 - c.id], i = c.id;
      const busy = other.state === 'lifting' || (other.state === 'running' && !other.relevelling && Math.abs(other.hoist.v) < other.p.speedLimit * 0.93 && other.ref.a * other.hoist.v >= 0);
      const env: CarEnv = {
        drive: P.live && c.mainBreaker ? Math.min(P.busV, P.links[i].v / POWER.dcNominal) : 0,
        control: (P.live || this.rescue[i]) && c.fuseOk, rescue: this.rescue[i] && c.fuseOk,
        mayStart: !(onGen && this.settings.stagger && busy), speedCap: onGen && this.settings.genSpeedCap ? 1.25 : Infinity,
      };
      const peak = c.hoist.peakBufferSpeed;
      c.step(dt, env);
      if (c.hoist.peakBufferSpeed > 0.4 && peak <= 0.4) this.hit(c);
      if (this.rescue[i]) { P.rescueJ -= (Math.max(0, c.pElec) + 180) * dt; if (P.rescueJ <= 0) { P.rescueJ = 0; this.rescue[i] = false; } }
    }
    const drain = (i: number) => (this.rescue[i] ? 0 : this.cars[i].pElec);
    const trips = P.step(dt, [drain(0), drain(1)], this.cars.filter((c) => c.doors.moving).length);
    trips.forEach((t, i) => { if (t && !this.rescue[i]) { if (t === 'high') this.cars[i].tripDrive('DC bus over-voltage'); else if (P.live) this.cars[i].tripDrive('DC bus under-voltage'); } });
  }

  private hit(c: Elevator) {
    this.impact = { car: c.id, speed: c.hoist.peakBufferSpeed };
    this.log('buffer', c.id, `${c.hoist.bufferCar > 0 ? 'Car' : 'Counterweight'} landed on its buffer at ${c.hoist.peakBufferSpeed.toFixed(2)} m/s`, true);
  }

  private rescueLogic(dt: number) {
    if (this.power.live) { this.dead = 0; for (const i of [0, 1]) if (this.rescue[i]) { this.rescue[i] = false; this.cars[i].relatch(); } return; }
    this.dead += dt;
    if (this.settings.autoRescue && this.dead > 6) for (const i of [0, 1]) if (!this.rescue[i] && Math.abs(this.cars[i].levelError) > 0.1) this.startRescue(i);
  }
  startRescue(i: number): string | null {
    const c = this.cars[i];
    if (this.power.live) return 'Main supply is live, so the rescue drive stays off';
    if (this.power.rescueJ < 2000) return 'Rescue battery is empty';
    if (!c.safety.chainClosed) return `Safety chain is open: ${c.safety.openContacts.join(', ')}`;
    if (!this.rescue[i]) { this.rescue[i] = true; c.relatch(); if (Math.abs(c.levelError) < SPEED_LOOP.doorZone) c.openDoor(); this.log('rescue', i, `Rescue battery moving car ${i + 1} ${c.lighterDir > 0 ? 'up' : 'down'}, the lighter direction`); }
    return null;
  }

  private spawnTick(dt: number) {
    if (this.settings.spawnPerMinute <= 0) return;
    this.nextSpawn -= dt; if (this.nextSpawn > 0) return;
    this.nextSpawn = (60 / this.settings.spawnPerMinute) * this.rng.range(0.5, 1.5);
    if (this.people.list.length > 60) return;
    const n = BUILDING.floors, k = this.rng.next(); let a: number, b: number;
    const upper = () => this.rng.int(1, n - 1);
    if (this.settings.pattern === 'up' ? k < 0.85 : this.settings.pattern === 'mixed' && k < 0.4) { a = 0; b = upper(); }
    else if (this.settings.pattern === 'down' ? k < 0.85 : this.settings.pattern === 'mixed' && k < 0.75) { a = upper(); b = 0; }
    else { a = this.rng.int(0, n - 1); do b = this.rng.int(0, n - 1); while (b === a); }
    this.people.spawn(a, b);
  }

  // --- faults and maintenance ---
  injectFault(id: FaultId, car = 0) { FAULTS.find((f) => f.id === id)!.apply(this, car); }
  activeFaults() { return FAULTS.flatMap((f) => (f.perCar ? [0, 1] : [0]).filter((c) => f.active(this, c)).map((c) => ({ fault: f, car: c }))); }
  /** Returns true if the part really was faulty. */
  service(part: PartId, car: number): boolean {
    const was = this.activeFaults().some((a) => a.fault.part === part && (a.car === car || !a.fault.perCar)) || (part === 'ropes' && (this.cars[car].hoist.ropesIntact < this.cars[car].p.ropeCount || this.cars[car].hoist.wear > 0.3)) || (part === 'brake' && (this.cars[car].brake.failed || this.cars[car].brake.pads < 0.5));
    PARTS.find((p) => p.id === part)!.service(this, car); return was;
  }

  /** Change a design value while running. Ropes are re-seated so nothing jumps. */
  setParam<K extends keyof ElevatorParams>(car: number, key: K, value: ElevatorParams[K]) {
    const c = this.cars[car], p = c.p; if (p[key] === value) return;
    const oldK = c.ropeRatio, wasAll = c.hoist.ropesIntact === p.ropeCount; p[key] = value;
    if (key === 'ropeCount') c.hoist.ropesIntact = wasAll ? (value as number) : Math.min(c.hoist.ropesIntact, value as number);
    if (key === 'roping' || key === 'sheaveRadius') { c.hoist.omega *= c.ropeRatio / oldK; c.rebaseEncoder(); }
    if (key !== 'speedLimit' && key !== 'accel' && key !== 'jerk' && key !== 'mu') c.hoist.settle(c.load);
  }
}
