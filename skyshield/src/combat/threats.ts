import * as THREE from 'three';
import type { Game } from '../core/game';
import * as M from '../models/models';
import type { Model } from '../models/models';
import { clamp, rand } from '../core/rng';

export type ThreatKind = 'micro' | 'fpv' | 'loiter' | 'firedrone' | 'vtol' | 'heavy' | 'jetdrone' | 'stealth' | 'rocket' | 'cluster' | 'firemissile' | 'cruise' | 'arm' | 'supersonic' | 'ballistic' | 'hypersonic' | 'bomb' | 'attackheli' | 'strikejet';
export type SoundKind = 'prop' | 'piston' | 'turboprop' | 'turbojet' | 'turbofan' | 'rocket' | 'plasma' | 'none';

export interface ThreatDef {
  name: string; short: string; cls: 'drone' | 'missile'; speed: number; alt: number; rcs: number; hp: number;
  blastR: number; power: number; value: number; sound: SoundKind; model: () => Model; color: string;
  /** incendiary: starts fires instead of blasting · cluster: splits into bomblets above the target */ effect?: 'incendiary' | 'cluster';
}
export const THREATS: Record<ThreatKind, ThreatDef> = {
  micro:      { name: 'Micro Recon Quadcopter', short: 'MICRO', cls: 'drone', speed: 26, alt: 90, rcs: 0.01, hp: 10, blastR: 10, power: 60, value: 1, sound: 'prop', model: M.microDrone, color: '#9be3a0' },
  fpv:        { name: 'FPV Kamikaze Quad', short: 'FPV', cls: 'drone', speed: 42, alt: 45, rcs: 0.008, hp: 6, blastR: 9, power: 75, value: 1.5, sound: 'prop', model: M.fpvDrone, color: '#a6f07a' },
  firedrone:  { name: 'Incendiary Drone (fire only)', short: 'INCEND', cls: 'drone', speed: 50, alt: 200, rcs: 0.05, hp: 22, blastR: 28, power: 0, value: 3, sound: 'piston', model: M.fireDrone, color: '#ff7a2a', effect: 'incendiary' },
  vtol:       { name: 'VTOL Quadplane Bomber', short: 'VTOL', cls: 'drone', speed: 46, alt: 320, rcs: 0.4, hp: 50, blastR: 0, power: 0, value: 3, sound: 'prop', model: M.vtolDrone, color: '#d4e37a' },
  loiter:     { name: 'Loitering Munition (delta pusher)', short: 'LOITER', cls: 'drone', speed: 52, alt: 220, rcs: 0.05, hp: 22, blastR: 20, power: 160, value: 2, sound: 'piston', model: M.loiterDrone, color: '#b7e37a' },
  heavy:      { name: 'Heavy Armed MALE UAV', short: 'HEAVY', cls: 'drone', speed: 62, alt: 1100, rcs: 1.5, hp: 90, blastR: 0, power: 0, value: 4, sound: 'turboprop', model: M.heavyUAV, color: '#e3d47a' },
  jetdrone:   { name: 'Jet-Powered Attack Drone', short: 'JETDRN', cls: 'drone', speed: 190, alt: 420, rcs: 0.2, hp: 35, blastR: 28, power: 260, value: 4, sound: 'turbojet', model: M.jetDrone, color: '#e3b07a' },
  stealth:    { name: 'Stealth Autonomous UCAV', short: 'STEALTH', cls: 'drone', speed: 230, alt: 1500, rcs: 0.002, hp: 110, blastR: 0, power: 0, value: 7, sound: 'turbofan', model: M.stealthUCAV, color: '#e37ad1' },
  rocket:     { name: 'Unguided Artillery Rocket', short: 'RKT', cls: 'missile', speed: 470, alt: 0, rcs: 0.02, hp: 5, blastR: 16, power: 130, value: 1.5, sound: 'rocket', model: M.rocket, color: '#f0f0f0' },
  cluster:    { name: 'Cluster-Munition Rocket', short: 'CLUSTER', cls: 'missile', speed: 520, alt: 0, rcs: 0.05, hp: 8, blastR: 75, power: 110, value: 3, sound: 'rocket', model: M.clusterRocket, color: '#f0d0a0', effect: 'cluster' },
  firemissile:{ name: 'Incendiary Missile (fire only)', short: 'FIREMSL', cls: 'missile', speed: 480, alt: 0, rcs: 0.06, hp: 10, blastR: 65, power: 0, value: 4, sound: 'rocket', model: M.fireMissile, color: '#ff5a1a', effect: 'incendiary' },
  arm:        { name: 'Anti-Radiation Missile (hunts radars)', short: 'ARM', cls: 'missile', speed: 900, alt: 3500, rcs: 0.08, hp: 20, blastR: 22, power: 380, value: 6, sound: 'rocket', model: M.antiRadMissile, color: '#9ad0ff' },
  attackheli: { name: 'Enemy Attack Helicopter', short: 'ATK-HELO', cls: 'drone', speed: 62, alt: 90, rcs: 3, hp: 170, blastR: 0, power: 0, value: 5, sound: 'turboprop', model: () => M.helicopter('enemyheli'), color: '#ffa070' },
  strikejet:  { name: 'Enemy Strike Jet', short: 'STRIKE', cls: 'drone', speed: 270, alt: 600, rcs: 2, hp: 150, blastR: 0, power: 0, value: 6, sound: 'turbojet', model: () => M.jet('strikejet'), color: '#ff8a4a' },
  cruise:     { name: 'Subsonic Cruise Missile', short: 'CRUISE', cls: 'missile', speed: 245, alt: 45, rcs: 0.1, hp: 25, blastR: 38, power: 480, value: 5, sound: 'turbofan', model: M.cruiseMissile, color: '#7ac8e3' },
  supersonic: { name: 'Supersonic Tactical Missile (M2.5)', short: 'SUPER', cls: 'missile', speed: 820, alt: 260, rcs: 0.15, hp: 25, blastR: 34, power: 420, value: 6, sound: 'rocket', model: M.supersonicMissile, color: '#7a9ee3' },
  ballistic:  { name: 'Ballistic Missile (SRBM)', short: 'BALLISTIC', cls: 'missile', speed: 2200, alt: 28000, rcs: 0.3, hp: 30, blastR: 62, power: 1250, value: 9, sound: 'plasma', model: M.ballisticMissile, color: '#ff6a5a' },
  hypersonic: { name: 'Hypersonic Glide Vehicle (M6+)', short: 'HGV', cls: 'missile', speed: 1900, alt: 26000, rcs: 0.1, hp: 30, blastR: 56, power: 1150, value: 10, sound: 'plasma', model: M.glideVehicle, color: '#ff3df0' },
  bomb:       { name: 'Guided Glide Bomb', short: 'GBU', cls: 'missile', speed: 140, alt: 0, rcs: 0.05, hp: 8, blastR: 24, power: 300, value: 3, sound: 'none', model: M.glideBomb, color: '#d0d0d0' },
};

export interface Target { kind: 'building' | 'facility' | 'defense' | 'point'; pos: THREE.Vector3; id?: number; label: string }
export interface Threat {
  id: number; kind: ThreatKind; def: ThreatDef; model: Model; pos: THREE.Vector3; vel: THREE.Vector3; prev: THREE.Vector3;
  hp: number; alive: boolean; target: Target; t: number; phase: number; seed: number; detected: boolean; detectT: number;
  engaged: number; trailAcc: number; bombs: number; orbitA: number; spawn: THREE.Vector3; formation: THREE.Vector3; g?: number;
  beacon?: THREE.Sprite; manualOwned: boolean; lastBomb: number; boosterDropped: boolean; label: string; piloted?: boolean; lostTo?: string; passes?: number; friendly?: boolean;
}

let NEXT_ID = 1;
let beaconTex: THREE.Texture | undefined;
const BEACON = () => { if (beaconTex) return beaconTex; const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!; const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,0.9)'); g.addColorStop(0.4, 'rgba(255,255,255,0.25)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); x.strokeStyle = 'rgba(255,255,255,0.8)'; x.lineWidth = 3; x.beginPath(); x.arc(32, 32, 22, 0, 7); x.stroke(); return (beaconTex = new THREE.CanvasTexture(c)); };
const UP = new THREE.Vector3(0, 1, 0);

export class ThreatSystem {
  list: Threat[] = []; stats = { launched: 0, impacts: 0, intercepted: 0, damageCost: 0 };
  private tmp = new THREE.Vector3(); private tmp2 = new THREE.Vector3(); private look = new THREE.Matrix4(); private fwd = new THREE.Vector3(0, 0, 1);
  constructor(private game: Game) {}

  get active() { return this.list.filter(t => t.alive); }

  /** Spawn a threat from a bearing (radians), aimed at a target. */
  spawn(kind: ThreatKind, target: Target, bearing: number, formation = new THREE.Vector3(), delay = 0): Threat {
    const def = THREATS[kind];
    if (kind === 'arm') { const rs = this.game.defense.radars.filter(r => r.alive); if (rs.length) { const r = rs[Math.floor(Math.random() * rs.length)]; target = { kind: 'defense', pos: r.pos.clone().setY(8), id: r.id, label: r.name }; } }
    const model = def.model(); const T = target.pos;
    const dist = { attackheli: 3800, strikejet: 14000, fpv: 2500, firedrone: 3800, vtol: 4200, cluster: 7000, firemissile: 7000, arm: 14000, micro: 2200, loiter: 3600, heavy: 5200, jetdrone: 6500, stealth: 7500, rocket: 6000, cruise: 7000, supersonic: 12000, ballistic: 38000, hypersonic: 42000, bomb: 0 }[kind] + this.game.city.half;
    const spawn = new THREE.Vector3(T.x + Math.sin(bearing) * dist, 0, T.z - Math.cos(bearing) * dist).add(formation);
    const th: Threat = { id: NEXT_ID++, kind, def, model, pos: spawn.clone(), vel: new THREE.Vector3(), prev: spawn.clone(), hp: def.hp, alive: true, target, t: -delay, phase: 0, seed: Math.random() * 1000,
      detected: false, detectT: 0, engaged: 0, trailAcc: 0, bombs: kind === 'heavy' ? 4 : kind === 'stealth' || kind === 'vtol' || kind === 'strikejet' ? 2 : 0, passes: kind === 'strikejet' ? 2 : 0, orbitA: 0, spawn, formation, manualOwned: false, lastBomb: 0, boosterDropped: false, label: `${def.short}-${String(NEXT_ID - 1).padStart(3, '0')}` };
    const dir = this.tmp.copy(T).sub(spawn).setY(0).normalize();
    switch (kind) {
      case 'rocket': case 'cluster': case 'firemissile': { th.g = 25; const R = spawn.distanceTo(T.clone().setY(0)); const ang = rand(0.55, 0.75); const v0 = Math.sqrt(R * th.g / Math.sin(2 * ang)); th.pos.y = 2; th.vel.copy(dir).multiplyScalar(Math.cos(ang) * v0).setY(Math.sin(ang) * v0); break; }
      case 'ballistic': { const Tf = 40; th.g = 8 * 22000 / (Tf * Tf); const R = spawn.distanceTo(T.clone().setY(0)); th.pos.y = 5; th.vel.copy(dir).multiplyScalar(R / Tf).setY(th.g * Tf / 2); break; }
      case 'hypersonic': th.pos.y = 18000; th.vel.copy(dir).multiplyScalar(def.speed); break;
      default: th.pos.y = kind === 'cruise' ? 45 : def.alt + formation.y; th.vel.copy(dir).multiplyScalar(def.speed);
    }
    if (kind === 'bomb') { th.pos.copy(formation); th.vel.copy(dir).multiplyScalar(def.speed); }
    th.prev.copy(th.pos);
    model.root.visible = delay <= 0; this.game.scene.add(model.root); this.orient(th);
    // beacon: a glow that keeps a constant on-screen size so threats stay visible from the command view
    if (kind !== 'bomb') { const b = new THREE.Sprite(new THREE.SpriteMaterial({ map: BEACON(), color: new THREE.Color(def.color), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true })); b.renderOrder = 20; b.visible = false; this.game.scene.add(b); th.beacon = b; }
    this.list.push(th); this.stats.launched++;
    this.game.events.emit('threatSpawn', th);
    return th;
  }

  private orient(th: Threat) {
    if (th.vel.lengthSq() < 1e-4) return;
    const r = th.model.root; r.position.copy(th.pos);
    this.look.lookAt(this.tmp2.set(0, 0, 0), th.vel, UP); r.quaternion.setFromRotationMatrix(this.look);
    // lookAt points -Z toward the target for cameras; our models face +Z, so flip
    r.rotateY(Math.PI);
  }

  update(dt: number) {
    const g = this.game; const city = g.city;
    for (const th of this.list) {
      if (!th.alive) continue;
      th.t += dt; if (th.t < 0) continue; th.model.root.visible = !(th.piloted && g.pilot.fpv);
      th.prev.copy(th.pos);
      const T = th.target.pos; const toT = this.tmp.copy(T).sub(th.pos); const horiz = Math.hypot(toT.x, toT.z);
      const def = th.def;
      if (!th.piloted) switch (th.kind) {
        case 'micro': case 'fpv': case 'loiter': case 'firedrone': case 'jetdrone': {
          const dive = horiz < (th.kind === 'jetdrone' ? 2200 : th.pos.y * 1.6 + 60);
          const want = this.tmp2.copy(toT); if (!dive) { want.y = 0; want.normalize(); const weave = Math.sin(th.t * (th.kind === 'micro' ? 0.6 : th.kind === 'fpv' ? 1.3 : 0.35) + th.seed) * (th.kind === 'fpv' ? 0.45 : 0.25); want.applyAxisAngle(UP, weave); want.y = clamp((def.alt + th.formation.y - th.pos.y) * 0.01, -0.3, 0.3); }
          if (dive && th.kind === 'jetdrone') want.add(new THREE.Vector3(Math.sin(th.t * 3 + th.seed) * 0.15, 0, Math.cos(th.t * 2.3) * 0.15).multiplyScalar(horiz / 2200)); // terminal jinks
          want.normalize(); this.steer(th, want, dive ? def.speed * (th.kind === 'jetdrone' ? 1.4 : 1.3) : def.speed, dive ? 2.5 : 0.8, dt);
          if (th.kind !== 'micro') th.trailAcc += dt;
          if (th.kind === 'jetdrone' && th.pos.y > 300 && Math.random() < dt * 25) g.fx.trail(th.pos, 0.6, 'contrail');
          break;
        }
        case 'attackheli': this.attackHeli(th, dt); break;
        case 'heavy': case 'stealth': case 'vtol': case 'strikejet': {
          // fly to standoff range, release guided bombs, then circle (heavy), hover-orbit (VTOL) or egress (stealth / strike jet, which comes back for another pass)
          const standoff = th.kind === 'heavy' ? 2600 : th.kind === 'vtol' ? 450 : th.kind === 'strikejet' ? 3200 : 5000;
          if (th.phase === 0) { const want = this.tmp2.copy(toT).setY(0).normalize(); want.y = clamp((def.alt - th.pos.y) * 0.005, -0.2, 0.2); this.steer(th, want.normalize(), def.speed, 0.4, dt); if (horiz < standoff) th.phase = 1; }
          if (th.phase === 1) {
            th.orbitA += dt * def.speed / standoff; const c = this.tmp2.set(T.x + Math.cos(th.orbitA) * standoff, def.alt, T.z + Math.sin(th.orbitA) * standoff).sub(th.pos).normalize();
            this.steer(th, th.kind === 'stealth' ? this.tmp2.copy(th.vel).normalize() : c, def.speed, 0.5, dt);
            if (th.bombs > 0 && th.t - th.lastBomb > (th.kind === 'heavy' ? 9 : th.kind === 'vtol' ? 5 : 2.5)) { th.lastBomb = th.t; th.bombs--; this.releaseBomb(th); }
            if (th.bombs === 0 && (th.kind === 'stealth' || th.kind === 'strikejet')) th.phase = 2;
            if (th.bombs === 0 && (th.kind === 'heavy' || th.kind === 'vtol') && th.t - th.lastBomb > (th.kind === 'vtol' ? 8 : 25)) th.phase = 2;
          }
          if (th.phase === 2) { const away = this.tmp2.copy(th.pos).sub(T).setY(0).normalize(); this.steer(th, away, def.speed * 1.2, 0.4, dt); if (th.kind === 'strikejet' && horiz > 11000 && (th.passes ?? 0) > 0) { th.passes!--; th.bombs = 2; th.phase = 0; th.target = g.waves.pickTarget('infra'); g.ui.toast(`${th.label} turning in for another bombing run`, 'warn'); } else if (horiz > 26000) this.remove(th, false); }
          break;
        }
        case 'bomb': { const want = this.tmp2.copy(toT).normalize(); this.steer(th, want, Math.min(320, th.vel.length() + 9.81 * dt * 0.6), 1.5, dt); break; }
        case 'rocket': case 'cluster': case 'firemissile': case 'ballistic': {
          th.vel.y -= (th.g ?? 9.81) * dt; th.pos.addScaledVector(th.vel, dt);
          if (th.def.effect && th.vel.y < 0 && th.pos.y < (th.kind === 'cluster' ? 520 : 380) + T.y) { this.orient(th); this.burst(th); break; }
          if (th.kind === 'ballistic') {
            if (!th.boosterDropped && th.t > 9) { th.boosterDropped = true; g.fx.flash(th.pos, 400, 0xffffff, 0.3); this.dropBooster(th); }
            if (th.pos.y < 15000 && th.vel.y < 0) { th.vel.multiplyScalar(1 - dt * 0.05); if (th.pos.y < 26000 && Math.random() < dt * 60) g.fx.trail(th.pos, 3, 'plasma'); }
            if (th.t < 9 && Math.random() < dt * 50) g.fx.trail(th.pos, 4, 'rocket');
            th.model.flame!.visible = th.t < 9;
            // terminal correction toward target
            if (th.vel.y < 0 && th.pos.y < 12000) { const need = this.tmp2.copy(T).sub(th.pos).normalize().multiplyScalar(th.vel.length()); th.vel.lerp(need, dt * 0.6); }
          } else if (th.t < (th.def.effect ? 4 : 2.5) && Math.random() < dt * 40) g.fx.trail(th.pos, th.def.effect ? 1 : 0.6, 'rocket');
          this.orient(th); break;
        }
        case 'cruise': {
          const ground = city.heightAt(th.pos.x + th.vel.x * 1.2, th.pos.z + th.vel.z * 1.2);
          let want: THREE.Vector3;
          if (horiz > 1600) { want = this.tmp2.copy(toT).setY(0).normalize(); want.applyAxisAngle(UP, Math.sin(th.t * 0.4 + th.seed) * 0.3); const alt = Math.max(45, ground + 25); want.y = clamp((alt - th.pos.y) * 0.02, -0.4, 0.6); }
          else if (horiz > 700) { want = this.tmp2.copy(toT).setY(0).normalize(); want.y = 0.45; } // terminal pop-up
          else want = this.tmp2.copy(toT).normalize();
          this.steer(th, want.normalize(), def.speed, horiz > 1600 ? 1.2 : 2.2, dt); break;
        }
        case 'supersonic': case 'arm': {
          let want: THREE.Vector3; if (horiz > 3500) { want = this.tmp2.copy(toT).setY(0).normalize(); want.y = clamp((def.alt - th.pos.y) * 0.004, -0.2, 0.2); } else want = this.tmp2.copy(toT).normalize();
          this.steer(th, want.normalize(), def.speed, 1.6, dt); if (Math.random() < dt * 30) g.fx.trail(th.pos, 1.2, 'shock', th.vel); if (Math.random() < dt * 20) g.fx.trail(th.pos, 1, 'smoke'); break;
        }
        case 'hypersonic': {
          let want: THREE.Vector3;
          if (horiz > 22000) { want = this.tmp2.copy(toT).setY(0).normalize(); want.y = clamp((12000 - th.pos.y) * 0.0003, -0.25, 0.1); }
          else if (horiz > 9000) { want = this.tmp2.copy(toT).setY(0).normalize(); want.applyAxisAngle(UP, Math.sin(th.t * 1.1 + th.seed) * 0.45); want.y = th.phase === 0 ? 0.12 : -0.15; if (th.pos.y > 16000) th.phase = 1; } // pull-up + weave
          else { want = this.tmp2.copy(toT).normalize(); want.x += Math.sin(th.t * 2.4) * 0.12 * horiz / 9000; want.z += Math.cos(th.t * 2) * 0.12 * horiz / 9000; }
          this.steer(th, want.normalize(), def.speed * (horiz < 9000 ? 1.15 : 1), 1.1, dt);
          if (Math.random() < dt * 70) g.fx.trail(th.pos, 2.4, 'plasma');
          if (horiz < 30000 && th.phase < 2 && th.pos.y < 18000) { th.phase = 2; g.audio.sonicBoom(th.pos); }
          break;
        }
      }
      // trails for small engines
      if ((th.kind === 'cruise' || th.kind === 'loiter' || th.kind === 'firedrone') && Math.random() < dt * 4) g.fx.smokePuff(th.pos, 0.6, 0.6, 2, 0);
      // spin propellers / barrels
      if (th.model.spin) for (const s of th.model.spin) s.rotation.y += dt * 80;
      // impact: hit a building or ground, or arrive at the target point
      const h = city.heightAt(th.pos.x, th.pos.z);
      if (th.t > 0.5 && (th.pos.y <= h + 0.5 || (!th.piloted && (th.pos.distanceTo(T) < 6 || (th.pos.y < T.y + 1 && horiz < 25))))) {
        if (th.kind === 'heavy' || th.kind === 'stealth' || th.kind === 'vtol' || th.kind === 'strikejet' || th.kind === 'attackheli') { if (th.piloted || th.pos.y <= h + 1) this.detonate(th, Math.max(18, th.def.blastR), 200); else continue; }
        else this.detonate(th);
      }
    }
    // beacons follow threats at a constant screen size (hidden when the camera is close enough to see the model)
    for (const th of this.list) { const b = th.beacon; if (!b) continue; if (!th.alive || th.t < 0 || th.piloted) { b.visible = false; continue; } const d = th.pos.distanceTo(g.camera.position); b.visible = d > 160; b.position.copy(th.pos); b.scale.setScalar(d * 0.022); (b.material as THREE.SpriteMaterial).opacity = 0.55 + 0.45 * Math.abs(Math.sin(g.time * 5 + th.id)); }
    // cleanup
    for (let i = this.list.length - 1; i >= 0; i--) if (!this.list[i].alive) this.list.splice(i, 1);
  }

  private steer(th: Threat, want: THREE.Vector3, speed: number, turn: number, dt: number) {
    const cur = this.tmp.copy(th.vel); const sp = cur.length() || speed; cur.normalize();
    cur.lerp(want, clamp(turn * dt, 0, 1)).normalize();
    th.vel.copy(cur).multiplyScalar(sp + (speed - sp) * clamp(dt * 0.8, 0, 1));
    th.pos.addScaledVector(th.vel, dt);
    this.orient(th);
  }

  private releaseBomb(th: Threat) {
    const target = this.game.waves.pickTarget(th.target.kind === 'facility' ? 'infra' : 'mixed');
    const b = this.spawn('bomb', target, 0, th.pos.clone().add(new THREE.Vector3(0, -3, 0)));
    b.vel.copy(th.vel).multiplyScalar(0.6); b.detected = th.detected;
    this.game.ui.toast(`${th.label} released ${b.label}`, 'warn');
  }
  private dropBooster(th: Threat) {
    const m = M.booster(); m.root.position.copy(th.pos); this.game.scene.add(m.root);
    const v = th.vel.clone().multiplyScalar(0.92); const spin = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)); let life = 30;
    this.game.addUpdater((dt: number) => { life -= dt; v.y -= 12 * dt; m.root.position.addScaledVector(v, dt); m.root.rotation.x += spin.x * dt; m.root.rotation.z += spin.z * dt; if (Math.random() < dt * 20) this.game.fx.trail(m.root.position, 3, 'smoke'); if (life < 0 || m.root.position.y < 0) { this.game.scene.remove(m.root); return false; } return true; });
  }

  /** Explode on impact: damages city, infrastructure, defences, vehicles, people. */
  private dropBeacon(th: Threat) { if (th.beacon) { this.game.scene.remove(th.beacon); th.beacon.material.dispose(); th.beacon = undefined; } }
  detonate(th: Threat, r = th.def.blastR, power = th.def.power) {
    if (!th.alive) return; this.dropBeacon(th); th.alive = false; th.lostTo = th.lostTo ?? 'impact'; this.game.scene.remove(th.model.root);
    const g = this.game; const p = th.pos.clone(); p.y = Math.max(0.5, p.y);
    if (th.def.effect === 'incendiary') { this.ignite(p, th.def.blastR, th.kind === 'firedrone' ? 5 : 10); this.stats.impacts++; this.stats.damageCost += 4e6; g.events.emit('impact', th, p, [], []); return; }
    const hitB = g.city.blast(p, r * 1.6, power); const hitF = g.infra.blast(p, r * 1.4, power);
    g.ground.blast(p, r * 1.3, power, th.friendly ? 'friend' : 'enemy'); g.air.damageAt(p, r * 1.6, power);
    g.defense.blast(p, r * 1.2, power); g.traffic.blast(p, r * 1.5); g.peds.blast(p, r * 2.2);
    const electric = hitF.some(f => f.kind === 'substation' || f.kind === 'powerplant');
    const mat = electric ? 'electric' : hitB.length ? 'concrete' : 'ground';
    g.fx.explosion(p, r, mat, p.y < g.city.heightAt(p.x, p.z) + 4 || p.y < 4);
    if (th.kind === 'ballistic' || th.kind === 'hypersonic') g.fx.mushroom(p, r * 1.2);
    this.stats.impacts++; this.stats.damageCost += power * 9000;
    g.events.emit('impact', th, p, hitB, hitF);
  }
  /** Launch a projectile threat from a real position (rocket artillery). friendly = fired by our own forces. */
  launchFrom(kind: ThreatKind, from: THREE.Vector3, to: THREE.Vector3, friendly = false) {
    const th = this.spawn(kind, { kind: 'point', pos: to.clone().setY(Math.max(1, to.y)), label: friendly ? 'Enemy column' : 'Artillery target' }, 0);
    th.pos.copy(from); th.prev.copy(from); th.g = 25; const flat = to.clone().sub(from).setY(0); const R = flat.length(); const ang = 0.75; const v0 = Math.sqrt(R * th.g / Math.sin(2 * ang));
    th.vel.copy(flat.normalize()).multiplyScalar(Math.cos(ang) * v0).setY(Math.sin(ang) * v0); th.friendly = friendly; if (friendly) th.label = 'FRIENDLY ' + th.label; return th;
  }
  /** Enemy attack helicopter: escorts the armoured column (or hovers at standoff) and fires rocket pairs at defenders. */
  private attackHeli(th: Threat, dt: number) {
    const g = this.game; const lead = g.ground.units.find(u => u.side === 'enemy' && u.alive);
    const goal = lead ? lead.pos.clone().add(new THREE.Vector3(Math.sin(th.seed) * 120, 0, Math.cos(th.seed) * 120)) : th.target.pos;
    const to = goal.clone().sub(th.pos).setY(0); const d = to.length(); const stand = lead ? 60 : 900;
    const want = d > stand ? to.normalize() : new THREE.Vector3(-to.z, 0, to.x).normalize().multiplyScalar(0.3); const floor = g.city.heightAt(th.pos.x + th.vel.x, th.pos.z + th.vel.z);
    want.y = clamp((Math.max(th.def.alt, floor + 55) - th.pos.y) * 0.02, -0.5, 0.6); this.steer(th, want.normalize(), d > stand ? th.def.speed : 14, 1.6, dt);
    if (th.model.spin) for (const s of th.model.spin) s.rotation.y += dt * 40;
    if (th.t - th.lastBomb < 4.5) return;
    const pick = (): { p: THREE.Vector3; hit: (p: THREE.Vector3) => void } | undefined => {
      const f = g.ground.units.filter(u => u.side === 'friend' && u.alive && u.pos.distanceTo(th.pos) < 1700)[0]; if (f) return { p: f.pos.clone().setY(1.5), hit: p => g.ground.blast(p, 12, 300, 'enemy') };
      const c = g.air.airborneTargets.find(c => c.pos.distanceTo(th.pos) < 1500); if (c) return { p: c.pos.clone(), hit: p => g.air.damageAt(p, 14, 160) };
      const b = [...g.defense.batteries, ...g.defense.radars].filter(b => b.alive && b.pos.distanceTo(th.pos) < 1800)[0]; if (b) return { p: b.pos.clone(), hit: p => g.defense.blast(p, 12, 220) };
      const fac = g.infra.list.filter(x => x.hp > 0 && x.pos.distanceTo(th.pos) < 1800)[0]; if (fac) return { p: fac.pos.clone().setY(6), hit: p => { g.infra.blast(p, 12, 200); g.city.blast(p, 12, 120); } };
    };
    const t = pick(); if (!t) return; th.lastBomb = th.t;
    for (let k = 0; k < 2; k++) g.after(k * 0.35, () => { if (!th.alive) return; g.air.launch('rocket', th.pos.clone().add(new THREE.Vector3(k ? 2.4 : -2.4, -0.6, 0)), { p: t.p.clone().add(new THREE.Vector3(rand(-4, 4), 0, rand(-4, 4))) }, hp => { g.fx.explosion(hp, 8, 'ground', hp.y < 4, true); t.hit(hp); }); });
  }
  /** Incendiary payload: thermite shower that sets buildings, vehicles and ground alight (no blast). */
  ignite(p: THREE.Vector3, r: number, n: number) {
    const g = this.game; g.fx.incendiary(p, r);
    const made = g.city.ignite(p, r, n); for (let k = made; k < Math.ceil(n * 0.6); k++) { const q = p.clone().add(new THREE.Vector3(rand(-r, r), 0, rand(-r, r))); q.y = g.city.heightAt(q.x, q.z) + 0.5; g.fx.addFire(q, rand(0.5, 0.8), rand(4, 7)); }
    g.traffic.ignite(p, r); g.peds.blast(p, r * 0.5);
  }
  /** Dispenser opens above the target: cluster bomblets or incendiary submunitions rain down. */
  private burst(th: Threat) {
    const g = this.game; this.dropBeacon(th); th.alive = false; g.scene.remove(th.model.root); const p = th.pos.clone(); const T = th.target.pos; const fire = th.def.effect === 'incendiary';
    g.fx.airburst(p, fire ? 8 : 6); const n = fire ? 9 : 14; const R = th.def.blastR;
    for (let k = 0; k < n; k++) {
      const a = rand(0, 6.28), d = Math.sqrt(Math.random()) * R; const land = new THREE.Vector3(T.x + Math.cos(a) * d, 0, T.z + Math.sin(a) * d); land.y = g.city.heightAt(land.x, land.z) + 0.5;
      const t = Math.max(0.8, (p.y - land.y) / 140); const v = land.clone().sub(p).divideScalar(t);
      for (let s = 0; s < 6; s++) g.fx.fire.emit({ x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y + s * 2, vz: v.z, life: t * (0.9 + s * 0.02), size0: fire ? 2.2 : 1.2, size1: fire ? 1.4 : 0.6, r: fire ? 3 : 2.4, g: fire ? 2.2 : 1.6, b: fire ? 1.2 : 0.8, a: 1, a1: 0.6, fadeIn: 0 });
      g.after(t + rand(0, 0.25), () => {
        if (fire) { g.fx.incendiary(land, 10); if (g.city.ignite(land, 18, 1) === 0) g.fx.addFire(land.clone(), 0.7, 6); g.traffic.ignite(land, 12); }
        else { g.fx.explosion(land, 9, 'concrete', land.y < 3, true); g.city.blast(land, 18, th.def.power); g.infra.blast(land, 16, th.def.power); g.defense.blast(land, 14, th.def.power); g.traffic.blast(land, 14); g.peds.blast(land, 22); }
      });
    }
    this.stats.impacts++; this.stats.damageCost += fire ? 6e6 : 9e6; g.events.emit('impact', th, T.clone(), [], []);
  }
  /** Destroyed by the defence. */
  kill(th: Threat, by: string) {
    if (!th.alive) return; this.dropBeacon(th); th.alive = false; th.lostTo = `shot down by ${by}`; this.game.scene.remove(th.model.root); this.stats.intercepted++;
    const g = this.game; const big = th.def.value >= 8;
    g.fx.airburst(th.pos, big ? 22 : th.def.cls === 'drone' ? 6 : 10);
    if (th.def.cls === 'missile' && th.pos.y < 1500 && th.def.power > 300) { // falling debris still hits the ground
      const land = th.pos.clone().addScaledVector(th.vel, 2).setY(0); g.after(Math.max(1.5, th.pos.y / 220), () => { g.fx.explosion(land, th.def.blastR * 0.35, 'ground'); g.city.blast(land, th.def.blastR * 0.5, th.def.power * 0.12); });
    }
    g.events.emit('intercept', th, by);
    g.director.event(th.pos, big ? 60 : 12, big ? `${th.def.short} INTERCEPTED` : 'INTERCEPT');
  }
  remove(th: Threat, _impact: boolean) { this.dropBeacon(th); th.alive = false; this.game.scene.remove(th.model.root); }
  clear() { for (const t of this.list) { this.game.scene.remove(t.model.root); this.dropBeacon(t); } this.list = []; }

  timeToImpact(th: Threat) { const d = th.pos.distanceTo(th.target.pos); return d / Math.max(10, th.vel.length()); }
}
