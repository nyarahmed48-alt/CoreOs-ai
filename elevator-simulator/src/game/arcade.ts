import * as THREE from 'three';
import { BUILDING } from '../config';
import { FAULTS, FaultDef, PARTS, PartDef } from '../sim/faults';
import type { Game } from './game';
import { resetLab } from './lab';
import { Store } from './save';

const FH = BUILDING.floorHeight;
export type ArcadeId = 'drop' | 'race' | 'target' | 'rush' | 'parcel' | 'fix';
export interface ArcadeDef { id: ArcadeId; name: string; text: string; how: string; touch?: string; unit: string; lever?: boolean }
export const ARCADE: ArcadeDef[] = [
  { id: 'drop', name: 'Last-second brake', text: 'The ropes snap. Brake as late as you dare, but stop before the pit.', how: 'Press Brake or Space', touch: 'Tap Brake', unit: 'points' },
  { id: 'race', name: 'Beat car 2', text: 'Race the other elevator to a floor. It gets faster every round.', how: 'Hold W or S, or drag the lever. Let go to stop.', touch: 'Drag the lever. Let go to stop.', unit: 'wins', lever: true },
  { id: 'target', name: 'Perfect landing', text: '90 seconds. Stop as close to the yellow line as you can, again and again.', how: 'Hold W or S, or drag the lever. Let go to stop.', touch: 'Drag the lever. Let go to stop.', unit: 'points', lever: true },
  { id: 'rush', name: 'Dispatcher', text: 'You are the lift computer. Send cars to the crowds before five people give up.', how: 'Press 1 or 2 beside a floor to send that car', unit: 'delivered' },
  { id: 'parcel', name: 'Parcel run', text: 'Find the parcel, ride up or down, drop it off. Every delivery buys more time.', how: 'Walk into the yellow light', unit: 'parcels' },
  { id: 'fix', name: 'Fix it fast', text: 'Read the symptom, pick the broken part. Three mistakes and you are out.', how: 'Choose the part, or press 1 to 4', touch: 'Tap the broken part', unit: 'fixed' },
];
const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
const shuffle = <T>(a: T[]): T[] => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
/** Points for stopping `h` metres above the buffer. */
export const dropPoints = (h: number) => Math.round(1000 * Math.exp(-Math.max(0, h) / 9));
/** Points for a landing that misses the line by `mm` millimetres. */
export const landPoints = (mm: number) => (mm <= 10 ? 150 : Math.max(0, Math.round(100 * (1 - mm / 200))));

/** Short score games inside the sandbox. They drive the real simulation and add nothing to its physics. */
export class Arcade {
  id: ArcadeId | null = null; phase: 'count' | 'play' | 'wait' | 'over' = 'over'; score = 0; round = 0; clock = 0; lives = 0; line = ''; big = ''; lever = 0;
  best: Partial<Record<ArcadeId, number>> = Store.get('arcade') ?? {};
  target = 0; from = 0; braked = false; hold = 0; carrying = false; card: { fault: FaultDef; options: PartDef[]; limit: number; chosen: number } | null = null;
  private t = 0; private next: (() => void) | null = null; private bigT = 0; private lastCount = 0; private spot = new THREE.Vector3(); private zone = 0;
  private props = new THREE.Group(); private bar: THREE.Mesh; private box = new THREE.Group(); private light: THREE.Mesh; private mat: THREE.Mesh;

  constructor(private g: Game) {
    const yel = new THREE.MeshStandardMaterial({ color: 0xf5b81c, emissive: 0xf5b81c, emissiveIntensity: 0.9, roughness: 0.6 });
    this.bar = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.045, 0.05), yel); this.bar.position.z = -0.47;
    this.box.add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.32), new THREE.MeshStandardMaterial({ color: 0xb98a55, roughness: 0.85, emissive: 0x3a2812 })), new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.304, 0.324), new THREE.MeshStandardMaterial({ color: 0xe9dcc0, roughness: 0.5 })));
    this.light = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 2.5, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0xf5b81c, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false })); this.mat = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.015, 32), yel);
    this.props.add(this.bar, this.box, this.light, this.mat); g.world.scene.add(this.props); this.hideProps();
  }
  get def() { return ARCADE.find((d) => d.id === this.id) ?? null; }
  /** The 3D controls are only live in the walking game. */
  get handsOff() { return !!this.id && this.id !== 'parcel'; }
  private hideProps() { for (const o of this.props.children) o.visible = false; }
  stop() { this.id = null; this.phase = 'over'; this.next = null; this.card = null; this.lever = 0; this.big = ''; this.line = ''; this.g.player.still = false; this.hideProps(); }

  begin(id: ArcadeId) {
    const g = this.g, S = g.sim; g.start('sandbox'); this.id = id; this.score = this.round = this.lives = 0; this.clock = 0; this.carrying = false; this.lever = 0; S.settings.spawnPerMinute = 0; (document.activeElement as HTMLElement | null)?.blur?.();
    const quick = (v: number, a: number, cars = [0, 1], jerk = 1.8) => { for (const i of cars) { S.setParam(i, 'motorPower', 24000); S.setParam(i, 'ratedSpeed', v); S.setParam(i, 'speedLimit', v); S.setParam(i, 'accel', a); S.setParam(i, 'jerk', jerk); } };
    if (this.def!.lever) { quick(3.5, 1.8, [0], 5); S.cars[0].extraLoad = S.cars[1].extraLoad = 500; /* balanced, so hard braking does not slip the ropes */ S.cars[0].setMode('manual'); g.player.still = true; }
    if (id === 'drop') { g.player.setView('cutaway'); g.player.still = true; this.dropRound(); }
    if (id === 'race') { quick(3.4, 1.4, [1], 3); g.player.setView('cutaway'); g.player.zoom(1.35); this.raceRound(); }
    if (id === 'target') { g.player.setView('cutaway'); this.clock = 90; g.placeCar(0, 3); g.placeCar(1, 11); this.aim(6); this.count(); }
    if (id === 'rush') { S.dispatch.manual = true; quick(3, 1.2); this.lives = 5; g.player.setView('cutaway'); g.player.zoom(2); g.player.still = true; S.settings.spawnPerMinute = 7; this.count(); }
    if (id === 'parcel') { quick(3.5, 1.3); S.dispatch.smart = false; g.placeCar(1, 3); this.clock = 120; this.place(1 + Math.floor(Math.random() * 3)); this.count(); }
    if (id === 'fix') { this.lives = 3; g.player.setView('machine'); g.player.still = true; this.count(); }
    g.ui.arcadeChanged();
  }
  private count() { this.phase = 'count'; this.t = 3; this.lastCount = 4; }
  private say(m: string, s = 1.3) { this.big = m; this.bigT = s; }
  private wait(s: number, next: () => void) { this.phase = 'wait'; this.t = s; this.next = next; }
  private finish(m: string) {
    if (!this.id || this.phase === 'over') return; const id = this.id, old = this.best[id] ?? 0, record = this.score > old; this.phase = 'over'; this.lever = 0; if (record) { this.best[id] = this.score; Store.set('arcade', this.best); this.g.audio.good(); }
    this.g.sim.settings.spawnPerMinute = 0; this.g.ui.arcadeEnd(m, record, Math.max(old, this.score));
  }

  /** `dt` is simulated time, so pausing the game pauses these too. */
  update(dt: number) {
    if (!this.id || this.phase === 'over') return; const g = this.g; if ((this.bigT -= dt) <= 0 && this.phase !== 'count') this.big = '';
    if (this.phase === 'count') { this.t -= dt; const n = Math.ceil(this.t); if (n > 0) { this.big = String(n); if (n !== this.lastCount) { this.lastCount = n; g.audio.tone(520, 0.12, 0.08, 'triangle'); } } else { this.phase = 'play'; this.say('Go', 0.7); g.audio.tone(1040, 0.3, 0.09, 'triangle'); this.go(); } }
    else if (this.phase === 'wait') { this.t -= dt; if (this.t <= 0) { const f = this.next; this.next = null; f?.(); } }
    if (this.def?.lever) { const m = g.player.move.y, key = Math.abs(m) > 0.05 ? m * (g.player.run ? 0.25 : 1) : (g.input.held('leverUp') - g.input.held('leverDown')) * (g.player.run ? 0.25 : 1); g.sim.cars[0].lever = this.phase === 'play' ? this.lever || key : 0; }
    if (this.phase === 'play') this.tick(dt);
  }
  private go() { const g = this.g; if (this.id === 'drop') g.cutRopes(0, 99); if (this.id === 'race') g.sim.cars[1].carCalls[this.target] = true; if (this.id === 'fix') this.deal(); }

  private tick(dt: number) {
    const g = this.g, S = g.sim, c = S.cars[0], h = c.hoist, off = h.x - this.target * FH;
    switch (this.id) {
      case 'drop': {
        const up = h.x + 0.5; this.line = `${Math.max(0, up).toFixed(1)} m to the pit, ${Math.abs(h.v).toFixed(0)} m/s`;
        if (h.bufferCar > 0) { this.say('Crash', 1.8); this.line = this.braked ? 'Braked too late. No points.' : 'No brake at all. No points.'; g.audio.crash(1); this.endDrop(0); }
        else if (this.braked && h.v > -0.03) { const p = dropPoints(up); this.score += p; this.say(`+${p}`, 1.8); this.line = `Stopped ${up.toFixed(1)} m above the pit`; if (p > 500) g.audio.good(); else g.audio.chime(true); this.endDrop(p); }
        break;
      }
      case 'race': {
        const r = S.cars[1], rOff = Math.abs(r.hoist.x - this.target * FH); this.line = `Stop at floor ${this.target + 1}. ${Math.abs(off) < 0.1 ? 'Hold it' : `${Math.abs(off).toFixed(1)} m ${off > 0 ? 'down' : 'up'}`}`;
        if (Math.abs(off) < 0.1 && Math.abs(h.v) < 0.03) { this.score++; this.say('You win', 1.6); g.audio.good(); this.round++; this.line = `Round ${this.round + 1}: car 2 gets faster`; this.wait(1.9, () => this.raceRound()); }
        else if (rOff < 0.02 && Math.abs(r.hoist.v) < 0.01) { this.say('Car 2 wins', 1.4); g.audio.warn(); this.wait(1.5, () => this.finish(`Car 2 reached floor ${this.target + 1} first.`)); }
        break;
      }
      case 'target': {
        this.clock -= dt; this.line = `Floor ${this.target + 1}: ${Math.abs(off) < 1 ? `${(Math.abs(off) * 1000).toFixed(0)} mm` : `${Math.abs(off).toFixed(1)} m`} ${off > 0 ? 'down' : 'up'}`;
        const mm = Math.abs(off) * 1000; this.hold = mm < 200 && Math.abs(h.v) < 0.02 && c.lever === 0 ? this.hold + dt : 0;
        if (this.hold > 0.25) { const p = landPoints(mm); this.score += p; this.hold = 0; this.say(mm <= 10 ? `Perfect +${p}` : `+${p}`, 1); if (mm <= 10) g.audio.good(); else g.audio.chime(true); this.round++; let n: number; do n = Math.floor(Math.random() * 11); while (Math.abs(n - this.target) < 2 || Math.abs(n - this.target) > 6); this.aim(n); }
        if (this.clock <= 0) this.finish(`${this.round} landings in 90 seconds.`);
        break;
      }
      case 'rush': {
        this.clock += dt; const P = S.people; this.score = P.delivered; const lost = P.gaveUp; if (5 - lost < this.lives) { this.lives = Math.max(0, 5 - lost); g.audio.warn(); this.say('Someone gave up', 1); }
        S.settings.spawnPerMinute = Math.min(40, 7 + this.clock / 12); for (const p of P.list) if (p.state === 'waiting') p.waited += dt * 0.15; const w = P.list.filter((p) => p.state === 'waiting').length; this.line = `${w} ${w === 1 ? 'person' : 'people'} waiting`;
        if (lost >= 5) this.finish(`Five people took the stairs after ${Math.floor(this.clock / 60)}:${String(Math.floor(this.clock % 60)).padStart(2, '0')}.`);
        break;
      }
      case 'parcel': {
        this.clock -= dt; const z = g.player.zone, there = z.kind === 'floor' && z.f === this.zone; this.line = `${this.carrying ? 'Deliver it to' : 'Pick it up on'} ${this.zone ? `floor ${this.zone + 1}` : 'the lobby floor, 1'}`;
        if (there && Math.hypot(g.player.x - this.spot.x, g.player.z - this.spot.z) < 0.75) {
          if (this.carrying) { this.carrying = false; this.score++; const add = Math.max(20, 48 - this.score * 3); this.clock += add; this.say(`+${add} s`); g.audio.good(); } else { this.carrying = true; this.say('Got it', 0.9); g.audio.chime(true); }
          let n: number; do n = Math.floor(Math.random() * 12); while (n === this.zone || Math.abs(n - this.zone) > (this.carrying ? 8 : 4)); this.place(n);
        }
        if (this.clock <= 0) this.finish(this.carrying ? 'Time ran out with a parcel in your hands.' : 'Time ran out.');
        break;
      }
      case 'fix': { this.clock -= dt; this.line = this.card!.fault.symptoms; if (this.clock <= 0) this.answer(-1); break; }
    }
  }

  // --- last-second brake ---
  private dropRound() { const g = this.g, f = [11, 7, 9][this.round]; resetLab(g, 0); g.placeCar(0, f); g.sim.cars[0].safety.governorEnabled = false; this.braked = false; this.line = `Drop ${this.round + 1} of 3, from floor ${f + 1}`; this.count(); }
  brake() { if (this.id !== 'drop' || this.phase !== 'play' || this.braked) return; this.braked = true; this.g.sim.cars[0].safety.gearEngaged = true; this.g.audio.clunk(120, 0.5); }
  private endDrop(_p: number) { this.round++; this.wait(2.2, () => (this.round < 3 ? this.dropRound() : this.finish('Three drops done.'))); }

  // --- race and landing ---
  private raceRound() { const g = this.g, up = this.round % 2 === 0; const c = g.sim.cars[1]; g.sim.setParam(1, 'speedLimit', Math.min(3.4, 1.3 + this.round * 0.3)); g.placeCar(0, up ? 0 : 10); g.placeCar(1, up ? 0 : 10); c.setMode('auto'); this.aim(up ? 5 + Math.floor(Math.random() * 6) : Math.floor(Math.random() * 6)); this.line = `First to stop at floor ${this.target + 1} wins`; this.count(); }
  private aim(f: number) { this.target = f; this.bar.position.y = f * FH; this.bar.visible = true; }

  // --- dispatcher ---
  send(car: number, floor: number) { const c = this.g.sim.cars[car]; if (this.phase !== 'play') return; this.g.audio.click(); if (c.floor === floor && c.state === 'idle') c.openDoor(); else c.carCalls[floor] = !c.carCalls[floor]; }

  // --- parcels ---
  private place(f: number) {
    const s = this.g.world.building.solids[f]; let x = 0, z = 3.4; for (let i = 0; i < 80; i++) { const a = -5.5 + Math.random() * 11, b = 2.6 + Math.random() * 5; if (!s.some((r) => a > r[0] - 0.7 && a < r[2] + 0.7 && b > r[1] - 0.7 && b < r[3] + 0.7)) { x = a; z = b; break; } }
    this.zone = f; this.spot.set(x, f * FH, z); this.light.position.set(x, f * FH + 1.27, z); this.mat.position.set(x, f * FH + 0.012, z); this.light.visible = this.mat.visible = true; this.box.visible = true; this.box.rotation.set(0, 0.4, 0); this.box.position.set(x, f * FH + 0.17, z);
  }
  get spotZone() { return { f: this.zone, x: this.spot.x, z: this.spot.z }; }
  /** Runs after the camera has moved, so a carried parcel does not lag behind the view. */
  late() { if (!this.carrying || this.id !== 'parcel') return; const c = this.g.world.camera; this.box.position.set(0.24, -0.42, -0.72).applyQuaternion(c.quaternion).add(c.position); this.box.quaternion.copy(c.quaternion); }

  // --- fix it fast ---
  private deal() {
    const last = this.card?.fault.id, fault = pick(FAULTS.filter((f) => f.id !== last)), right = PARTS.find((p) => p.id === fault.part)!; const limit = Math.max(4.5, 14 - this.round * 0.6);
    this.card = { fault, options: shuffle([right, ...shuffle(PARTS.filter((p) => p !== right)).slice(0, 3)]), limit, chosen: -2 }; this.clock = limit; this.phase = 'play'; this.line = fault.symptoms; this.g.sim.injectFault(fault.id, 0);
  }
  answer(i: number) {
    const k = this.card; if (this.id !== 'fix' || this.phase !== 'play' || !k || i >= k.options.length) return; const ok = i >= 0 && k.options[i].id === k.fault.part; k.chosen = i; this.g.sim.service(k.fault.part, 0); this.round++;
    if (ok) { this.score++; this.say('Fixed', 0.8); this.g.audio.good(); } else { this.lives--; this.say(i < 0 ? 'Too slow' : 'Wrong part', 1.4); this.g.audio.warn(); } this.line = `${k.fault.name}: ${PARTS.find((p) => p.id === k.fault.part)!.name.toLowerCase()}`;
    this.wait(ok ? 0.9 : 2.2, () => (this.lives > 0 ? this.deal() : this.finish('Three mistakes.')));
  }

  /** Keyboard and gamepad actions. Returns true when the action must not reach the normal controls. */
  key(a: string): boolean {
    if (!this.id) return false; if (this.id === 'drop' && this.phase === 'play' && (a === 'pause' || a === 'use')) { this.brake(); return true; }
    if (['forward', 'back', 'left', 'right', 'run', 'pause', 'lock', 'forces', 'help'].includes(a)) return false; return this.id !== 'parcel' || !['use', 'inspect', 'doorOpen', 'doorClose'].includes(a);
  }
  digit(n: number): boolean { if (!this.id) return false; if (this.id === 'fix') this.answer(n - 1); return true; }
}
