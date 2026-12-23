import { BUILDING, ECONOMY, ElevatorParams, GEN, SIM } from '../config';
import { Audio } from '../audio/audio';
import { PARTS, PartId } from '../sim/faults';
import { SimEvent, Simulation } from '../sim/simulation';
import type { UI } from '../ui/ui';
import { World } from '../world/world';
import { Arcade } from './arcade';
import { Career, freshCareer, UPGRADES } from './career';
import { ControlTable } from './controls';
import { Input } from './input';
import { Mission, MISSIONS, TUTORIAL } from './missions';
import { Player } from './player';
import { restore, SaveData, serialize, Store } from './save';
import { EXPERIMENTS, resetLab } from './lab';

export type ModeId = 'menu' | 'sandbox' | 'career' | 'mission' | 'lab' | 'tutorial';
export interface IncidentReport { title: string; car: number; cause: string; layers: [string, string, 'ok' | 'fail' | 'idle'][]; timeline: SimEvent[]; peak: number; }

export class Game {
  sim = new Simulation(); audio = new Audio(); controls: ControlTable; world: World; player: Player; input: Input; career = new Career(this); arcade: Arcade; ui!: UI;
  mode: ModeId = 'menu'; benchCar = 0; baseParams: Partial<ElevatorParams> = {}; timeScale = 1; paused = false; hour = 10; arrows = false; dayCycle = false; alarmPressed = -99; inspected = new Set<string>(); used = new Set<string>(); incidentsToday = 0;
  mission: Mission | null = null; missionStep = 0; missionT = 0; missionState: 'run' | 'won' | 'lost' = 'run'; tutorialStep = 0; done: Record<string, number> = Store.get('missions') ?? {};
  feltG = 9.81; private incidentAt = -1; private pendingCar = 0; lastIncident = ''; private lab = { slow: true }; private onRoof = false;

  constructor(canvas: HTMLCanvasElement) {
    this.controls = new ControlTable(this); this.world = new World(canvas, this.sim, this.controls, () => this.benchCar); this.player = new Player(this.sim, this.world); this.input = new Input(this, canvas); this.arcade = new Arcade(this);
    this.world.onRelay = () => { if (this.nearMachine() > 0.3) this.audio.relay(); }; this.world.onClick = () => this.audio.click(); this.world.onStairs = () => this.ui.stairs(); this.sim.onEvent = (e) => this.event(e); this.sim.people.onDelivered = (p) => { if (this.mode === 'career') this.career.fare(p.waited); };
    this.player.onZone = () => { const z = this.player.zone; for (const i of [0, 1]) this.sim.cars[i].safety.pitStop = z.kind === 'pit' && z.car === i; if (z.kind === 'roof' && this.sim.cars[z.car].mode !== 'inspection') { this.sim.cars[z.car].setMode('inspection'); this.toast('Inspection mode on: hold a direction button on the roof box to move', false); } else if (z.kind !== 'roof') for (const c of this.sim.cars) if (c.mode === 'inspection' && this.onRoof) c.setMode('auto'); this.onRoof = z.kind === 'roof'; if (z.kind === 'pit') this.toast('Pit stop switch pressed: this car cannot move while you are here', false); };
  }
  toast(m: string, bad = true) { this.ui?.toast(m, bad); if (bad) this.audio.warn(); }
  openPanel(p: string) { this.ui.open(p); }

  // --- modes ---
  start(mode: ModeId, mission?: Mission) {
    this.arcade.stop();
    const fresh = new Simulation({}, (Date.now() % 100000) + 1); restore(this.sim, JSON.parse(JSON.stringify(serialize(fresh)))); this.sim.people.list = []; this.sim.events.length = 0; this.sim.impact = null;
    this.outages = 'off'; this.later.length = 0; this.mode = mode; this.timeScale = 1; this.paused = false; this.mission = null; this.incidentAt = -1; this.incidentsToday = 0; this.inspected.clear(); this.used.clear(); this.benchCar = 0; this.baseParams = {}; this.player.car = 0; this.hour = 10; this.arrows = false; this.player.goto({ kind: 'floor', f: 0 }); this.player.z = 6.4; this.sim.cars.forEach((_, i) => this.placeCar(i, i ? 6 : 0)); this.ui.close();
    if (mode === 'career') { this.career.s = freshCareer(); this.career.startDay(); } if (mode === 'sandbox') { this.sim.settings.spawnPerMinute = 3; } if (mode === 'tutorial') { this.tutorialStep = 0; this.sim.cars.forEach((_, i) => this.placeCar(i, i ? 7 : 3)); } if (mode === 'lab') { this.arrows = true; this.player.setView('cutaway'); this.ui.open('lab'); }
    if (mode === 'mission' && mission) { this.mission = mission; this.missionStep = 0; this.missionT = 0; this.missionState = 'run'; mission.setup(this); }
    this.ui.modeChanged();
  }
  menu() { this.arcade.stop(); this.mode = 'menu'; this.ui.close(); this.ui.modeChanged(); this.player.setView('orbit'); this.sim.settings.spawnPerMinute = 4; }
  allowed(id: string) { if (this.mode === 'career' && id.startsWith('b.') && !['b.car', 'b.compChain'].includes(id)) { this.toast('Design changes are for Sandbox. Buy upgrades in the Career panel instead.'); return false; } return true; }
  guardBench() { return this.mode !== 'career'; }

  outages: 'off' | 'scheduled' | 'random' = 'off'; private nextOutage = 0;
  setOutages(v: 'off' | 'scheduled' | 'random') { this.outages = v; this.nextOutage = this.sim.time + (v === 'random' ? 20 + Math.random() * 120 : 120); if (v === 'scheduled') this.toast('First outage in 2 minutes', false); }
  /** Plain-language warnings for a design that should not be built. */
  benchWarnings(i: number): string[] {
    const c = this.sim.cars[i], p = c.p, w: string[] = [], lim = Math.exp((p.mu * c.hoist.muScale * p.wrapDeg * Math.PI) / 180), a = p.accel / p.g, up = ((p.carMass + p.ratedLoad) * (1 + a)) / (p.cwtMass * (1 - a)), dn = (p.cwtMass * (1 + a)) / (p.carMass * (1 - a)), worst = Math.max(up, dn);
    if (worst > lim) w.push(`Ropes will slip: worst tension ratio ${worst.toFixed(2)} is above the limit ${lim.toFixed(2)}`); else if (worst > lim * 0.92) w.push(`Little traction in reserve: ${worst.toFixed(2)} of ${lim.toFixed(2)}`);
    const pull = ((p.carMass + p.ratedLoad) * p.g) / p.roping / p.ropeCount, sf = 52000 / pull; if (sf < 12) w.push(`Rope safety factor ${sf.toFixed(1)}. Codes ask for 12 or more.`);
    const need = Math.max(Math.abs(p.carMass + p.ratedLoad - p.cwtMass), Math.abs(p.cwtMass - p.carMass)), T = (need * p.g * p.sheaveRadius) / p.roping; if (T > c.motor.ratedTorque * 1.02) w.push(`Motor too small: holding needs ${T.toFixed(0)} N·m, rated ${c.motor.ratedTorque.toFixed(0)}`);
    const hold = 1850 * c.brake.health; if ((((1.25 * p.ratedLoad + p.carMass - p.cwtMass) * p.g * p.sheaveRadius) / p.roping) > 1850 * c.brake.health || T > 1850 * c.brake.health) w.push(`Brake cannot hold this car (it holds ${hold.toFixed(0)} N·m)`);
    if (p.cwtMass < p.carMass) w.push('Counterweight is lighter than the empty car'); else if (p.cwtMass > p.carMass + p.ratedLoad) w.push('Counterweight is heavier than a full car'); if (c.load > p.ratedLoad * 1.1) w.push('Car is overloaded: the controller will not let it start'); if ((p.sheaveRadius * 2) / 0.01 < 40) w.push(`Sheave is ${((p.sheaveRadius * 2) / 0.01).toFixed(0)} rope diameters wide. Below 40, ropes wear out quickly.`); return w;
  }
  alarms(): string[] {
    const o: string[] = [], P = this.sim.power; this.sim.cars.forEach((c, i) => { const n = `Car ${i + 1}: `; if (c.driveFault) o.push(n + c.driveFault); if (!c.safety.chainClosed) o.push(n + c.safety.openContacts.join(', ').toLowerCase()); if (!c.fuseOk) o.push(n + 'control circuit dead'); if (c.outOfService) o.push(n + 'out of service'); if (c.overloaded) o.push(n + 'overloaded'); if (c.hoist.slipping) o.push(n + 'ropes slipping'); if (c.motor.temp > 110) o.push(n + `motor hot, ${c.motor.temp.toFixed(0)} °C`); if (c.hoist.ropesIntact < c.p.ropeCount) o.push(n + `${c.p.ropeCount - c.hoist.ropesIntact} ropes lost`); if (!c.mainBreaker) o.push(n + 'main breaker open'); });
    if (!P.live) o.push('Building has no main supply'); else if (P.busV < 0.88) o.push('Bus voltage low'); if (P.gen.state === 'tripped') o.push(`Generator: ${P.gen.tripReason}`); if (P.gen.fuel < 15) o.push('Generator fuel low'); if (P.resistorHot) o.push('Braking resistor overheated'); return o;
  }

  // --- helpers used by missions and the lab ---
  placeCar(i: number, floor: number) { const c = this.sim.cars[i], x = floor * BUILDING.floorHeight; c.hoist.teleport(x, c.load); c.rebaseEncoder(); c.est = x; c.relatch(); c.dir = 0; c.carCalls.fill(false); c.hallUp.fill(false); c.hallDown.fill(false); c.doors.pos = 0; c.doors.cmd = 'close'; const h = c.hoist, q = this.sim.prev[i]; q.x = h.x; q.y = h.y; q.theta = h.theta; q.s = h.s; q.door = 0; }
  board(car: number, n: number, to: number) { for (let k = 0; k < n; k++) { const p = this.sim.people.spawn(0, to); p.state = 'riding'; p.inCar = true; p.car = car; p.slot = k; p.x = BUILDING.shaftX[car] + (k - 1) * 0.42; p.z = -1.2 - (k % 2) * 0.3; p.floor = 0; } const c = this.sim.cars[car]; c.peopleLoad = this.sim.people.aboard(car).reduce((s, p) => s + p.mass, 0); c.loadCell = c.load; c.hoist.settle(c.load); }
  warmGenerator() { const P = this.sim.power, G = P.gen; G.coolant = 78; G.start(); for (let i = 0; i < 240 * 14; i++) G.step(SIM.dt, 0, false); P.genBreaker = true; P.ats = 'gen'; P.atsTarget = 'gen'; }
  cutRopes(i: number, n: number) { const h = this.sim.cars[i].hoist, k = Math.min(n, h.ropesIntact); if (!k) return; h.ropesIntact -= k; for (let q = 0; q < Math.min(4, k); q++) setTimeout(() => this.audio.snap(), q * 70); const e = this.world.elevators[i]; this.world.fx.spark(e.car.position.clone().setY(e.carY + 3.2).setZ(-1.2), 26); this.sim.log('rope', i, `${k === 1 ? 'One rope' : `${k} ropes`} cut on car ${i + 1}, ${h.ropesIntact} left`, true); }
  slowMo() { if (this.lab.slow) this.timeScale = 0.1; }
  setSlow(v: boolean) { this.lab.slow = v; } get slowOn() { return this.lab.slow; }
  experiment(id: string, car: number) { resetLab(this, car); this.sim.events.length = 0; const x = EXPERIMENTS.find((e) => e.id === id)!; this.player.car = car; if (this.mode === 'lab') this.player.setView('cutaway'); if (id === 'power') { this.placeCar(car, 0); this.sim.cars[car].carCalls[11] = true; const t = this.sim.time; this.later.push({ at: t + 5, fn: () => x.run(this, car) }); this.toast('Car departs, power fails in 5 seconds', false); } else x.run(this, car); this.used.add('lab.' + id); }
  resetCar(i: number) { resetLab(this, i); this.toast(`Car ${i + 1} restored`, false); }
  private later: { at: number; fn: () => void }[] = [];
  service(part: PartId, car: number) {
    const def = PARTS.find((p) => p.id === part)!, moving = def.perCar && Math.abs(this.sim.cars[car].hoist.v) > 0.05; if (moving) { this.toast('Wait until the car is at rest'); return; }
    const hit = this.sim.service(part, car); if (this.mode === 'career') this.career.spend(hit ? def.cost : ECONOMY.wrongPart, 'repairs'); this.audio.click(); this.toast(hit ? `${def.name} repaired${def.perCar ? ` on car ${car + 1}` : ''}` : `${def.name} was healthy`, !hit); if (hit) this.audio.good(); this.sim.log('service', def.perCar ? car : -1, hit ? `${def.name} serviced` : '');
  }
  refuel() { const G = this.sim.power.gen; if (this.mode === 'career') this.career.spend(this.career.refuelCost(), 'fuel'); G.fuel = GEN.tank; this.toast('Tank filled to 120 L', false); }

  // --- save and load ---
  saveGame(slot: string): boolean { if (this.arcade.id) return false; const ok = Store.set('save.' + slot, { version: 1, when: Date.now(), mode: this.mode, label: this.mode === 'career' ? `Career, day ${this.career.s.day}, €${this.career.s.money.toFixed(0)}` : `${this.mode[0].toUpperCase()}${this.mode.slice(1)}, ${this.player.placeName()}`, sim: serialize(this.sim), career: this.career.s, hour: this.hour } satisfies SaveData); if (slot !== 'auto') this.toast(ok ? 'Saved' : 'This browser is blocking storage, so the game cannot be saved here', !ok); return ok; }
  loadGame(slot: string): boolean {
    const d = Store.get<SaveData>('save.' + slot); if (!d || d.version !== 1) return false; const mode = d.mode === 'mission' || d.mode === 'tutorial' ? 'sandbox' : (d.mode as ModeId); this.start(mode); restore(this.sim, d.sim); this.career.s = d.career as Career['s']; this.hour = d.hour; if (mode === 'career') { for (const u of UPGRADES) if (this.career.s.upgrades.includes(u.id)) u.apply(this); if (!this.career.s.running) this.career.startDay(); } this.sim.cars.forEach((c, i) => { const h = c.hoist, q = this.sim.prev[i]; q.x = h.x; q.y = h.y; q.theta = h.theta; q.s = h.s; }); this.toast('Loaded', false); return true;
  }

  private event(e: SimEvent) {
    if (e.type === 'arrive') { const c = this.sim.cars[e.car], z = this.player.zone, d = z.kind === 'car' ? (z.car === e.car ? 0 : 9) : Math.abs(this.player.floorY - c.hoist.x); if (d < 5 && this.mode !== 'menu') this.audio.chime(c.dir >= 0); }
    if (this.mode === 'menu' || this.arcade.id) return; if (e.type === 'buffer') this.audio.crash(Math.min(1, (this.sim.impact?.speed ?? 1) / 3)); if (['governor-down', 'governor-up', 'gear', 'rope-brake'].includes(e.type)) this.audio.clunk(120, 0.5); if (e.bad && e.msg) this.ui.toast(e.msg, true);
    if ((e.type === 'gear' || e.type === 'buffer' || e.type === 'rope-brake') && this.incidentAt < 0) { const planned = this.mode === 'lab' || this.used.has('lab.over') || this.mode === 'mission' && this.mission?.id === 'governor'; if (planned) { this.pendingCar = e.car; this.incidentAt = -2; } else { this.incidentAt = this.sim.time + 2.2; this.pendingCar = e.car; this.incidentsToday++; if (this.mode === 'career') this.career.spend(400, 'penalties'); this.sim.people.mood(-20); } }
  }
  /** Reconstruct what happened from the event log and the state of each safety layer. */
  report(i = this.pendingCar): IncidentReport {
    const c = this.sim.cars[i], S = c.safety, h = c.hoist, ev = this.sim.events.filter((e) => (e.car === i || e.car < 0) && e.t > this.sim.time - 40), has = (t: string) => ev.some((e) => e.type === t);
    const cause = h.ropesIntact === 0 ? 'Every suspension rope parted, so nothing linked the car to the counterweight and it fell freely.' : c.brake.failed || c.brake.pads < 0.12 ? 'The machine brake could not hold. With the motor off, the heavier side pulled the other one along.' : ev.some((e) => /overspeed test/.test(e.msg)) ? 'The speed controller was told to exceed its limit.' : c.brake.manualRelease ? 'The brake was held open by hand while the car was out of balance.' : h.muScale < 0.9 || h.ratio > h.limit * 0.98 ? 'The ropes lost traction on the sheave, so neither the motor nor the brake could control the car.' : c.p.cwtMass > c.p.carMass + c.p.ratedLoad || c.p.cwtMass < c.p.carMass ? 'The counterweight does not match the car, so the brake and motor were overloaded.' : 'The car moved faster than its rated speed.';
    const L: IncidentReport['layers'] = [['Suspension ropes', `${h.ropesIntact} of ${c.p.ropeCount} intact`, h.ropesIntact === c.p.ropeCount ? 'ok' : 'fail'], ['Machine brake', c.brake.failed ? 'Failed' : c.brake.health < 0.4 ? 'Worn out' : h.ropesIntact ? 'Clamped' : 'Clamped, but no ropes to act on', c.brake.failed || c.brake.health < 0.4 || !h.ropesIntact ? 'fail' : 'ok'], ['Governor', !S.governorEnabled ? 'Disabled' : S.governorTripped ? `Tripped at ${S.tripSpeed.toFixed(2)} m/s` : 'Not needed', !S.governorEnabled ? 'fail' : S.governorTripped ? 'ok' : 'idle'], ['Safety gear', S.gearEngaged ? 'Clamped the rails' : has('buffer') ? 'Did not engage' : 'Not needed', S.gearEngaged ? 'ok' : has('buffer') && h.ropesIntact === 0 ? 'fail' : 'idle'], ['Rope brake', S.ropeBrakeOn ? 'Clamped the ropes' : 'Not needed', S.ropeBrakeOn ? 'ok' : 'idle'], ['Pit buffer', h.peakBufferSpeed > 0.4 ? `Hit at ${h.peakBufferSpeed.toFixed(2)} m/s` : 'Not needed', h.peakBufferSpeed > 0.4 ? 'ok' : 'idle']];
    return { title: has('buffer') ? 'Buffer strike' : S.ropeBrakeOn ? 'Upward overspeed stopped' : 'Safety gear applied', car: i, cause, layers: L, timeline: ev.filter((e) => e.msg).slice(-9), peak: Math.max(S.peak, h.peakBufferSpeed) };
  }
  get labReport() { return this.incidentAt === -2 ? this.report() : null; }
  clearLab() { if (this.incidentAt === -2) this.incidentAt = -1; }
  /** After an incident: restore the car and carry on. */
  recover() { const i = this.pendingCar; const keep = this.mode === 'mission'; resetLab(this, i); if (this.mode === 'career') this.career.spend(300, 'repairs'); this.incidentAt = -1; this.paused = false; if (keep && this.mission) this.failMission('A serious safety event ended the mission.'); this.player.goto({ kind: 'floor', f: 0 }); }
  private failMission(m: string) { this.missionState = 'lost'; this.ui.missionEnd(false, m); }

  nearMachine() { return this.near().machine; }
  private near() { const p = this.world.camera.position, d = (x: number, y: number, z: number, r: number) => Math.max(0, 1 - Math.hypot(p.x - x, p.y - y, p.z - z) / r) ** 1.5; const cars = this.world.elevators.map((e) => (this.player.riding === e.id || (this.player.view === 'car' && this.player.car === e.id) ? 0.9 : d(e.cx, e.carY + 1, -1, 12))); return { machine: d(0, 44.3, -1.4, 13), power: Math.max(d(-5, -3.4, 4.6, 15), this.player.view === 'orbit' ? 0.05 : 0), car: cars, shaft: ['roof', 'cutaway', 'rope'].includes(this.player.view) || this.player.zone.kind === 'roof' || this.player.zone.kind === 'pit' ? 1 : 0.1 }; }

  private last = 0; alpha = 0; private inset = { x: 0, y: 0 };
  frame(now: number) {
    const dt = Math.min(0.1, Math.max(0, (now - (this.last || now)) / 1000)); this.last = now; this.input.update(dt); const run = !this.paused && !this.ui.blocking, scale = run ? this.timeScale : 0, sdt = dt * scale;
    if (sdt > 0) { this.alpha = this.sim.advance(sdt); for (const l of [...this.later]) if (this.sim.time >= l.at) { this.later.splice(this.later.indexOf(l), 1); l.fn(); } if (this.mode === 'career') this.career.update(sdt); if (this.dayCycle && this.mode !== 'career') this.hour = (this.hour + sdt / 25) % 24; this.progress(sdt); if (this.outages !== 'off' && this.sim.time > this.nextOutage) { this.nextOutage = this.sim.time + (this.outages === 'random' ? 60 + Math.random() * 180 : 120); this.sim.power.setGrid('outage', 25 + Math.random() * 25); } }
    if (this.incidentAt > 0 && this.sim.time > this.incidentAt && run) { this.incidentAt = 1e12; this.ui.incident(this.report()); }
    const rc = this.player.riding >= 0 ? this.player.riding : this.player.car; this.feltG += (this.sim.cars[rc].p.g + this.sim.cars[rc].hoist.a - this.feltG) * Math.min(1, sdt * 14);
    this.player.update(dt); const view = this.player.camera(dt, this.arrows, this.hour), [ox, oy] = this.ui.inset(); this.inset.x += (ox - this.inset.x) * Math.min(1, dt * 9); this.inset.y += (oy - this.inset.y) * Math.min(1, dt * 9); this.world.camera.setViewOffset(innerWidth, innerHeight, this.inset.x / 2, this.inset.y / 2, innerWidth, innerHeight); this.arcade.late(); this.world.render(this.alpha, dt, sdt, view); this.audio.update(this.sim, this.near(), this.mode === 'menu' ? 0 : scale); this.ui.update(dt);
  }
  private progress(dt: number) {
    this.arcade.update(dt);
    if (this.mission && this.missionState === 'run') { this.missionT += dt; const st = this.mission.steps[this.missionStep]; if (st?.done(this)) { this.missionStep++; this.audio.good(); if (this.missionStep >= this.mission.steps.length) { this.missionState = 'won'; const best = this.done[this.mission.id]; this.done[this.mission.id] = best ? Math.min(best, this.missionT) : this.missionT; Store.set('missions', this.done); this.ui.missionEnd(true, ''); } } const f = this.mission.fail?.(this); if (f && this.missionState === 'run') this.failMission(f); }
    if (this.mode === 'tutorial' && this.tutorialStep < TUTORIAL.length && TUTORIAL[this.tutorialStep].done(this)) { this.tutorialStep++; this.audio.good(); if (this.tutorialStep >= TUTORIAL.length) { Store.set('tutorial', true); this.ui.tutorialDone(); } }
  }
  get missionList() { return MISSIONS; }
  nextMission() { const i = MISSIONS.findIndex((m) => m.id === this.mission?.id); return MISSIONS[(i + 1) % MISSIONS.length]; }
}
