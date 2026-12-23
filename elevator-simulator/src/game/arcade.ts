import * as THREE from 'three';
import { BUILDING } from '../config';
import { FAULTS, FaultDef, PARTS, PartDef } from '../sim/faults';
import type { Game } from './game';
import { resetLab } from './lab';
import { CAR_SLOTS, CAR_Z, Person } from '../sim/passengers';
import { Store } from './save';

const FH = BUILDING.floorHeight, SX = BUILDING.shaftX;
export type ArcadeId = 'drop' | 'race' | 'target' | 'rush' | 'parcel' | 'fix' | 'coins' | 'spill' | 'float' | 'load' | 'memory' | 'seek';
export interface ArcadeDef { id: ArcadeId; name: string; text: string; how: string; touch?: string; unit: string; lever?: boolean; walk?: boolean }
export const ARCADE: ArcadeDef[] = [
  { id: 'drop', name: 'Last-second brake', text: 'The ropes snap. Brake as late as you dare, but stop before the pit.', how: 'Press Brake or Space', touch: 'Tap Brake', unit: 'points' },
  { id: 'race', name: 'Beat car 2', text: 'Race the other elevator to a floor. It gets faster every round.', how: 'Hold W or S, or drag the lever. Let go to stop.', touch: 'Drag the lever. Let go to stop.', unit: 'wins', lever: true },
  { id: 'target', name: 'Perfect landing', text: '90 seconds. Stop as close to the yellow line as you can, again and again.', how: 'Hold W or S, or drag the lever. Let go to stop.', touch: 'Drag the lever. Let go to stop.', unit: 'points', lever: true },
  { id: 'rush', name: 'Dispatcher', text: 'You are the lift computer. Send cars to the crowds before five people give up.', how: 'Press 1 or 2 beside a floor to send that car', unit: 'delivered' },
  { id: 'parcel', name: 'Parcel run', text: 'Find the parcel, ride up or down, drop it off. Every delivery buys more time.', how: 'Walk into the yellow light', unit: 'parcels', walk: true },
  { id: 'fix', name: 'Fix it fast', text: 'Read the symptom, pick the broken part. Three mistakes and you are out.', how: 'Choose the part, or press 1 to 4', touch: 'Tap the broken part', unit: 'fixed' },
  { id: 'coins', name: 'Coin shaft', text: 'Grab coins with the car and dodge the steel beams that slam into the shaft.', how: 'Hold W or S, or drag the lever. Red line means a beam is coming.', touch: 'Drag the lever. Red line means a beam is coming.', unit: 'coins', lever: true },
  { id: 'spill', name: 'Do not spill', text: 'Bring full cups of coffee to the right floor. Rough driving spills them.', how: 'Hold W or S, or drag the lever gently', touch: 'Drag the lever gently', unit: 'points', lever: true },
  { id: 'float', name: 'Floating car', text: 'No motor, no brake, only balance. Add or remove weight to keep the car off both lines.', how: 'W adds 50 kg, S removes 50 kg', touch: 'Tap to add or remove 50 kg', unit: 'seconds' },
  { id: 'load', name: 'Full load', text: 'Fill five cars as close to 1000 kg as you dare. One kilo over and that car scores nothing.', how: 'W lets the next person in, S sends the car', touch: 'Let one more in, or send the car', unit: 'points' },
  { id: 'memory', name: 'Floor memory', text: 'Watch the floor buttons light up, then press them in the same order.', how: 'Watch first, then repeat', unit: 'in a row' },
  { id: 'seek', name: 'Hide and seek', text: 'Someone is hiding on one of the twelve floors. Every floor you visit tells you if you are close.', how: 'Ride to a floor and look around', unit: 'found', walk: true },
];
const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
const shuffle = <T>(a: T[]): T[] => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
/** Points for stopping `h` metres above the buffer. */
export const dropPoints = (h: number) => Math.round(1000 * Math.exp(-Math.max(0, h) / 9));
/** Points for a landing that misses the line by `mm` millimetres. */
export const landPoints = (mm: number) => (mm <= 10 ? 150 : Math.max(0, Math.round(100 * (1 - mm / 200))));

/** How far a cup loses coffee, in percent per second, for a slosh of 1 at the rim. */
export const spillRate = (slosh: number) => Math.max(0, Math.abs(slosh) - 1) * 28;
export const loadPoints = (kg: number) => (kg > 1000 ? 0 : Math.round(kg / 10) + (kg >= 980 ? 50 : 0));
interface Beam { y: number; t: number; hit: boolean; mesh: THREE.Mesh }

/** Short score games inside the sandbox. They drive the real simulation and add nothing to its physics. */
export class Arcade {
  id: ArcadeId | null = null; phase: 'count' | 'play' | 'wait' | 'over' = 'over'; score = 0; round = 0; clock = 0; lives = 0; line = ''; big = ''; lever = 0;
  best: Partial<Record<ArcadeId, number>> = Store.get('arcade') ?? {};
  target = 0; from = 0; braked = false; hold = 0; carrying = false; card: { fault: FaultDef; options: PartDef[]; limit: number; chosen: number } | null = null;
  coffee = 100; slosh = 0; private sloshV = 0; private push = 0; event = ''; nextMass = 0; seq: number[] = []; lit = -1; showing = false; private at = 0; private person: Person | null = null; private lastFloor = -1; private lastGap = -1;
  private coins: { y: number; mesh: THREE.Mesh }[] = []; private beams: Beam[] = []; private bar2: THREE.Mesh;
  private t = 0; private next: (() => void) | null = null; private bigT = 0; private lastCount = 0; private spot = new THREE.Vector3(); private zone = 0;
  private props = new THREE.Group(); private bar: THREE.Mesh; private box = new THREE.Group(); private light: THREE.Mesh; private mat: THREE.Mesh;

  constructor(private g: Game) {
    const yel = new THREE.MeshStandardMaterial({ color: 0xf5b81c, emissive: 0xf5b81c, emissiveIntensity: 0.9, roughness: 0.6 });
    this.bar = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.045, 0.05), yel); this.bar.position.z = -0.47;
    this.box.add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.32), new THREE.MeshStandardMaterial({ color: 0xb98a55, roughness: 0.85, emissive: 0x3a2812 })), new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.304, 0.324), new THREE.MeshStandardMaterial({ color: 0xe9dcc0, roughness: 0.5 })));
    this.light = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 2.5, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0xf5b81c, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false })); this.mat = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.015, 32), yel);
    this.bar2 = this.bar.clone(); const gold = new THREE.MeshStandardMaterial({ color: 0xffc93a, emissive: 0xc98a08, emissiveIntensity: 0.7, metalness: 0.5, roughness: 0.35 }), coin = new THREE.CylinderGeometry(0.4, 0.4, 0.09, 28).rotateX(Math.PI / 2);
    for (let i = 0; i < 3; i++) { const mesh = new THREE.Mesh(coin, gold); mesh.position.set(SX[0], 0, -0.86); this.coins.push({ y: 0, mesh }); this.props.add(mesh); }
    for (let i = 0; i < 3; i++) { const mesh = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.3, 0.12), new THREE.MeshStandardMaterial({ color: 0xd8392c, emissive: 0xff3020, emissiveIntensity: 1.6, roughness: 0.5 })); mesh.position.set(SX[0], 0, -0.7); this.beams.push({ y: 0, t: -1, hit: false, mesh }); this.props.add(mesh); }
    this.props.add(this.bar, this.bar2, this.box, this.light, this.mat); g.world.scene.add(this.props); this.hideProps();
  }
  get def() { return ARCADE.find((d) => d.id === this.id) ?? null; }
  /** The 3D controls are only live in the walking game. */
  get handsOff() { return !!this.id && !this.def?.walk; }
  private hideProps() { for (const o of this.props.children) o.visible = false; }
  stop() { this.id = null; this.phase = 'over'; this.next = null; this.card = null; this.lever = 0; this.big = ''; this.line = ''; this.g.player.still = false; this.person = null; this.hideProps(); }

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
    if (id === 'coins') { this.lives = 3; g.placeCar(0, 5); g.placeCar(1, 11); g.player.setView('cutaway'); g.player.zoom(1.3); this.push = 3; for (const b of this.beams) b.t = -1; this.coins.forEach((k, i) => { k.mesh.visible = true; k.y = k.mesh.position.y = 18.7 + (i - 1) * 6; }); this.count(); }
    if (id === 'spill') { quick(3.5, 2.1, [0], 9); this.clock = 100; g.placeCar(0, 2); g.placeCar(1, 11); g.player.setView('cutaway'); this.coffee = 100; this.slosh = this.sloshV = 0; this.aim(5); this.count(); }
    if (id === 'float') { const c = S.cars[0]; g.placeCar(0, 5); g.placeCar(1, 11); c.extraLoad = 500; c.loadCell = 500; c.hoist.settle(500); c.mainBreaker = false; c.safety.governorEnabled = false; g.player.still = true; g.player.setView('cutaway'); g.player.zoom(1.6); this.aim(1); this.bar2.position.y = 10 * FH; this.bar2.visible = true; this.push = 3; this.event = 'Balanced'; this.count(); }
    if (id === 'load') { g.player.still = true; g.placeCar(1, 11); g.player.setView('cutaway'); this.fill(); this.count(); }
    if (id === 'memory') { g.player.still = true; g.player.setView('car'); this.seq = []; this.lit = -1; this.count(); }
    if (id === 'seek') { quick(3.5, 1.3); this.clock = 130; this.lastFloor = 0; g.placeCar(1, 3); this.hide(4 + Math.floor(Math.random() * 7)); this.count(); }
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
    if (this.id === 'coins') for (const k of this.coins) k.mesh.rotation.y += dt * 3;
    if (this.def?.lever) { const m = g.player.move.y, key = Math.abs(m) > 0.05 ? m * (g.player.run ? 0.25 : 1) : (g.input.held('leverUp') - g.input.held('leverDown')) * (g.player.run ? 0.25 : 1); const c = g.sim.cars[0]; let want = this.phase === 'play' ? this.lever || key : 0; if (this.id === 'spill' && !this.lever && this.phase === 'play') { const d = want - c.lever; want = c.lever + Math.max(-0.42 * dt, Math.min(0.42 * dt, d)); } c.lever = want; }
    if (this.phase === 'play') this.tick(dt);
  }
  private go() { const g = this.g; if (this.id === 'drop') g.cutRopes(0, 99); if (this.id === 'race') g.sim.cars[1].carCalls[this.target] = true; if (this.id === 'fix') this.deal(); if (this.id === 'float') g.sim.cars[0].brake.manualRelease = true; if (this.id === 'memory') this.extend(); }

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
      case 'coins': {
        this.clock += dt; const mid = h.x + 1.2; for (const k of this.coins) if (Math.abs(k.y - mid) < 1.05) { this.score++; g.audio.tone(990, 0.12, 0.08, 'triangle'); g.audio.tone(1320, 0.2, 0.08, 'triangle', 0.08); let y: number, n = 0; do y = 1.5 + Math.random() * 36; while (n++ < 40 && (Math.abs(y - mid) < 4 || Math.abs(y - mid) > 14 || this.coins.some((o) => o !== k && Math.abs(o.y - y) < 2.5))); k.y = k.mesh.position.y = y; }
        const near = this.coins.reduce((a, b) => (Math.abs(b.y - mid) < Math.abs(a.y - mid) ? b : a)).y - mid; this.line = `Coin ${Math.abs(near).toFixed(0)} m ${near > 0 ? 'up' : 'down'}`;
        if ((this.push -= dt) <= 0) { this.push = Math.max(1.5, 4 - this.clock / 28); const b = this.beams.find((q) => q.t < 0); if (b) { b.t = 0; b.hit = false; b.y = Math.max(0.4, Math.min(40.5, mid + h.v * 1.4 + (Math.random() - 0.5) * 3)); g.audio.tone(300, 0.15, 0.06, 'square'); } }
        for (const b of this.beams) if (b.t >= 0) { b.t += dt; const solid = b.t > 1.9; b.mesh.visible = solid || Math.floor(b.t * 8) % 2 === 0; b.mesh.position.y = b.y; b.mesh.scale.set(1, solid ? 1.3 : 0.5, 1); if (solid && !b.hit && b.y > h.x - 0.2 && b.y < h.x + 2.45) { b.hit = true; this.lives--; this.say('Hit', 1); g.audio.crash(0.5); g.world.fx.spark(new THREE.Vector3(SX[0], b.y, -0.5), 24); } if (b.t > 2.7) { b.t = -1; b.mesh.visible = false; } }
        if (this.lives <= 0) this.finish('Three beams hit the car.');
        break;
      }
      case 'spill': {
        this.clock -= dt; const w = 7, n = Math.max(1, Math.ceil(dt / 0.02)); for (let i = 0; i < n; i++) { const s = dt / n; this.sloshV += (-w * w * this.slosh - 2 * 0.32 * w * this.sloshV + (h.a / 1.25) * w * w) * s; this.slosh += this.sloshV * s; } const lose = spillRate(this.slosh) * dt; this.coffee = Math.max(0, this.coffee - lose);
        this.line = `Floor ${this.target + 1}: ${Math.abs(off) < 1 ? `${(Math.abs(off) * 100).toFixed(0)} cm` : `${Math.abs(off).toFixed(1)} m`} ${off > 0 ? 'down' : 'up'}`; this.hold = Math.abs(off) < 0.2 && Math.abs(h.v) < 0.03 ? this.hold + dt : 0; const done = this.hold > 0.25;
        if (done || this.coffee <= 0) { const p = done ? Math.round(this.coffee) : 0; this.score += p; this.say(p ? `+${p}` : 'Cup empty', 1.2); if (p > 80) g.audio.good(); else if (p) g.audio.chime(true); else g.audio.warn(); if (p) this.round++; this.hold = 0; this.coffee = 100; let f: number; do f = Math.floor(Math.random() * 11); while (Math.abs(f - h.x / FH) < 2 || Math.abs(f - h.x / FH) > 6); this.aim(f); }
        if (this.clock <= 0) this.finish(`${this.round} ${this.round === 1 ? 'cup' : 'cups'} delivered.`);
        break;
      }
      case 'float': {
        this.clock += dt; this.score = Math.floor(this.clock); this.line = this.event; if ((this.push -= dt) <= 0) { this.push = Math.max(1.8, 5 - this.clock / 25); const kg = 50 * (1 + Math.floor(Math.random() * Math.min(4, 1.5 + this.clock / 25))); const sign = c.extraLoad + kg > 950 ? -1 : c.extraLoad - kg < 50 ? 1 : Math.random() < 0.5 ? -1 : 1; c.extraLoad += sign * kg; this.event = `${kg} kg ${sign > 0 ? 'got on' : 'got off'}`; g.audio.clunk(sign > 0 ? 90 : 170, 0.2); }
        if (h.x < FH || h.x > 10 * FH) { g.audio.crash(0.4); c.brake.manualRelease = false; this.say(h.x < FH ? 'Too low' : 'Too high', 1.4); this.wait(1.6, () => this.finish(h.x < 5 * FH ? 'The car sank past the lower line.' : 'The car rose past the upper line.')); }
        break;
      }
      case 'load': this.line = `${S.people.aboard(0).reduce((s, p) => s + p.mass, 0).toFixed(0)} of 1000 kg. Next looks ${this.nextMass < 68 ? 'light' : this.nextMass < 92 ? 'average' : 'heavy'}`; break;
      case 'memory': {
        if (!this.showing) { this.line = `Your turn: ${this.at} of ${this.seq.length}`; if ((this.push -= dt) < 0) this.lit = -1; break; } this.line = 'Watch';
        this.push -= dt; const beat = Math.max(0.34, 0.62 - this.seq.length * 0.025); if (this.push > 0) break; if (this.lit >= 0) { this.lit = -1; this.push = 0.14; break; } if (this.at < this.seq.length) { this.flash(this.seq[this.at++]); this.push = beat; } else { this.showing = false; this.at = 0; }
        break;
      }
      case 'seek': {
        this.clock -= dt; const z = g.player.zone, p = this.person!; if (z.kind === 'floor' && z.f !== this.lastFloor) { this.lastFloor = z.f; this.hint(z.f); }
        if (z.kind === 'floor' && z.f === p.floor && Math.hypot(g.player.x - p.x, g.player.z - p.z) < 1.25) { this.score++; const add = Math.max(25, 60 - this.score * 5); this.clock += add; this.say(`Found! +${add} s`, 1.6); g.audio.good(); S.people.list = S.people.list.filter((q) => q !== p); let n: number; do n = Math.floor(Math.random() * 12); while (Math.abs(n - z.f) < 2); this.hide(n); this.hint(z.f); }
        if (this.clock <= 0) this.finish(`Time ran out. The last one was on ${p.floor ? `floor ${p.floor + 1}` : 'the lobby floor'}.`);
        break;
      }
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
  private freeSpot(f: number): [number, number] {
    const s = this.g.world.building.solids[f]; let x = 0, z = 3.4; for (let i = 0; i < 80; i++) { const a = -5.5 + Math.random() * 11, b = 2.6 + Math.random() * 5; if (!s.some((r) => a > r[0] - 0.7 && a < r[2] + 0.7 && b > r[1] - 0.7 && b < r[3] + 0.7)) { x = a; z = b; break; } } return [x, z];
  }
  private place(f: number) {
    const [x, z] = this.freeSpot(f);
    this.zone = f; this.spot.set(x, f * FH, z); this.light.position.set(x, f * FH + 1.27, z); this.mat.position.set(x, f * FH + 0.012, z); this.light.visible = this.mat.visible = true; this.box.visible = true; this.box.rotation.set(0, 0.4, 0); this.box.position.set(x, f * FH + 0.17, z);
  }
  get spotZone() { return { f: this.zone, x: this.spot.x, z: this.spot.z }; }
  /** Runs after the camera has moved, so a carried parcel does not lag behind the view. */
  late() { if (!this.carrying || this.id !== 'parcel') return; const c = this.g.world.camera; this.box.position.set(0.24, -0.42, -0.72).applyQuaternion(c.quaternion).add(c.position); this.box.quaternion.copy(c.quaternion); }

  // --- full load, floating car ---
  private rider(mass: number) { const S = this.g.sim, k = S.people.aboard(0).length, s = CAR_SLOTS[k % CAR_SLOTS.length], p = S.people.spawn(0, 0, mass); p.state = 'still'; p.inCar = true; p.car = 0; p.heading = 0; p.x = SX[0] + s[0] * 0.95 + (k >= CAR_SLOTS.length ? 0.1 : 0); p.z = CAR_Z + s[1]; }
  private mass() { return Math.round(48 + Math.random() * 64); }
  private fill() { this.g.sim.people.list = []; this.g.placeCar(0, 0); const n = 5 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) this.rider(this.mass()); this.nextMass = this.mass(); this.line = `Car ${this.round + 1} of 5`; }
  /** The two big buttons of Floating car and Full load. */
  pad(i: 0 | 1) {
    if (this.phase !== 'play') return; const g = this.g, c = g.sim.cars[0]; g.audio.click();
    if (this.id === 'float') { const v = c.extraLoad + (i ? -50 : 50); if (v >= 0 && v <= 1000) { c.extraLoad = v; this.event = i ? 'You removed 50 kg' : 'You added 50 kg'; } return; }
    if (this.id !== 'load') return; const sum = () => g.sim.people.aboard(0).reduce((s, p) => s + p.mass, 0); if (!i) { const m = this.nextMass; this.rider(m); this.nextMass = this.mass(); if (sum() <= 1000) { this.say(`+${m} kg`, 0.7); g.audio.clunk(100, 0.15); return; } g.audio.warn(); }
    const kg = sum(), p = loadPoints(kg); this.score += p; this.say(p ? `+${p}` : 'Overloaded', 1.6); this.line = p ? `${kg} kg. ${1000 - kg} kg to spare` : `${kg} kg is too much. No points.`; if (p) { g.audio.chime(true); c.carCalls[6] = true; } this.round++; this.wait(2.6, () => { if (this.round < 5) { this.fill(); this.phase = 'play'; } else this.finish('Five cars sent.'); });
  }

  // --- floor memory ---
  private extend() { this.seq.push(Math.floor(Math.random() * 12)); this.at = 0; this.showing = true; this.lit = -1; this.push = 0.4; this.phase = 'play'; }
  private flash(f: number) { this.lit = f; this.g.audio.tone(262 * 2 ** ([0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19][f] / 12), 0.32, 0.12, 'triangle'); }
  press(f: number) {
    if (this.id !== 'memory' || this.phase !== 'play' || this.showing) return; this.flash(f); this.push = 0.22;
    if (f !== this.seq[this.at]) { this.g.audio.warn(); this.lit = this.seq[this.at]; this.line = `It was ${this.seq[this.at] + 1}`; this.say('Wrong floor', 1.6); this.wait(1.8, () => this.finish(`The right floor was ${this.seq[this.at] + 1}.`)); return; }
    if (++this.at === this.seq.length) { this.score = this.seq.length; this.line = 'Right'; this.wait(0.7, () => this.extend()); }
  }

  // --- hide and seek ---
  private hide(f: number) { const [x, z] = this.freeSpot(f), p = this.g.sim.people.spawn(f, f, 70); p.state = 'still'; p.x = x; p.z = z; p.heading = Math.random() * 6.28; this.person = p; this.lastGap = -1; this.line = 'Somebody is hiding. Start looking.'; }
  private hint(f: number) { const d = Math.abs(f - this.person!.floor), was = this.lastGap; this.lastGap = d; this.line = d === 0 ? 'They are on this floor. Look around!' : `${d <= 2 ? 'Very close' : d <= 5 ? 'Warm' : 'Cold'}${was < 0 || was === d ? '' : d < was ? ', closer than before' : ', further than before'}`; }
  get hiding() { return this.person; }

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
    if (this.id === 'float' || this.id === 'load') { if (a === 'forward' || a === 'leverUp') { this.pad(0); return true; } if (a === 'back' || a === 'leverDown') { this.pad(1); return true; } }
    if (['forward', 'back', 'left', 'right', 'run', 'pause', 'lock', 'forces', 'help'].includes(a)) return false; return !this.def?.walk || !['use', 'inspect', 'doorOpen', 'doorClose'].includes(a);
  }
  digit(n: number): boolean { if (!this.id) return false; if (this.id === 'fix') this.answer(n - 1); if (this.id === 'memory') this.press(n - 1); return true; }
}
