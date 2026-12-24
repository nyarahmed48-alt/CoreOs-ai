import * as THREE from 'three';
import type { Game } from '../core/game';
import type { Threat, ThreatKind } from './threats';
import { THREATS } from './threats';
import { clamp, damp } from '../core/rng';

export const PILOTABLE: ThreatKind[] = ['micro', 'fpv', 'loiter', 'firedrone', 'vtol', 'jetdrone', 'heavy', 'stealth'];
/** Missiles the player can steer from launch to impact. */
export const STEERABLE: ThreatKind[] = ['firemissile', 'cruise', 'cluster', 'supersonic', 'ballistic', 'hypersonic'];
/** speed / alt / start override the AI profile so a missile is actually steerable by hand. */
interface Handling { turn: number; pitchRate: number; maxPitch: number; minSpeed: number; boost: number; size: number; speed?: number; alt?: number; start?: number }
const HANDLING: Record<string, Handling> = {
  micro:    { turn: 1.8, pitchRate: 1.6, maxPitch: 1.3, minSpeed: 0, boost: 1.7, size: 3 },
  fpv:      { turn: 2.4, pitchRate: 2.2, maxPitch: 1.4, minSpeed: 0, boost: 1.8, size: 3 },
  firedrone:{ turn: 0.95, pitchRate: 1.0, maxPitch: 1.1, minSpeed: 22, boost: 1.6, size: 6 },
  vtol:     { turn: 0.9, pitchRate: 0.8, maxPitch: 0.8, minSpeed: 0, boost: 1.5, size: 9 },
  loiter:   { turn: 0.95, pitchRate: 1.0, maxPitch: 1.1, minSpeed: 22, boost: 1.6, size: 6 },
  jetdrone: { turn: 0.8, pitchRate: 0.9, maxPitch: 1.1, minSpeed: 90, boost: 1.5, size: 8 },
  heavy:    { turn: 0.35, pitchRate: 0.4, maxPitch: 0.5, minSpeed: 35, boost: 1.3, size: 18 },
  firemissile: { turn: 0.75, pitchRate: 0.8, maxPitch: 1.3, minSpeed: 110, boost: 1.5, size: 8, speed: 190, alt: 420, start: 3000 },
  cruise:      { turn: 0.85, pitchRate: 0.8, maxPitch: 1.2, minSpeed: 110, boost: 1.4, size: 9, speed: 210, alt: 160, start: 3200 },
  cluster:     { turn: 0.7, pitchRate: 0.8, maxPitch: 1.3, minSpeed: 120, boost: 1.5, size: 8, speed: 200, alt: 500, start: 3200 },
  supersonic:  { turn: 0.55, pitchRate: 0.6, maxPitch: 1.2, minSpeed: 220, boost: 1.4, size: 11, speed: 380, alt: 400, start: 5500 },
  ballistic:   { turn: 0.45, pitchRate: 0.6, maxPitch: 1.4, minSpeed: 240, boost: 1.4, size: 14, speed: 420, alt: 3200, start: 5500 },
  hypersonic:  { turn: 0.5, pitchRate: 0.6, maxPitch: 1.3, minSpeed: 320, boost: 1.4, size: 10, speed: 600, alt: 1800, start: 9000 },
  stealth:  { turn: 0.55, pitchRate: 0.55, maxPitch: 0.7, minSpeed: 120, boost: 1.4, size: 20 },
};

/**
 * Player-flown drone. The drone is a normal Threat (so radars, SAMs and CIWS can engage it),
 * but its flight is driven by the player's stick/throttle instead of the attack AI.
 */
export class Pilot {
  th?: Threat; yaw = 0; pitch = 0; roll = 0; speed = 0; throttle = 0.7; boosting = false; fpv = false; hostile = true;
  stick = new THREE.Vector2(); invert = false; aim?: THREE.Vector3; private keys = new Set<string>(); private ended = 0;
  private v = new THREE.Vector3();
  constructor(private game: Game) {
    addEventListener('keydown', e => { if (!this.th) return; const k = e.key.toLowerCase(); this.keys.add(k); if (k === ' ' || k === 'enter') { e.preventDefault(); e.stopImmediatePropagation(); this.fire(); } if (k === 'c') this.fpv = !this.fpv; if (k === 'escape') this.exit(); if (k === 'x') this.detonate(); }, true);
    addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
  }
  get active() { return !!this.th && this.th.alive; }
  get missile() { return !!this.th && STEERABLE.includes(this.th.kind); }
  get handling() { return HANDLING[this.th?.kind ?? 'loiter']; }

  /** Launch a fresh drone of the given type and take the controls. */
  launch(kind: ThreatKind) {
    const g = this.game; if (g.waves.state !== 'ACTIVE') g.waves.start('SANDBOX');
    const def = THREATS[kind]; const bearing = Math.random() * Math.PI * 2; const hd = HANDLING[kind]; const R = g.city.half + (hd.start ?? 1600);
    const start = new THREE.Vector3(Math.sin(bearing) * R, hd.alt ?? Math.min(def.alt, kind === 'stealth' || kind === 'heavy' ? 700 : def.alt), -Math.cos(bearing) * R);
    const th = g.threats.spawn(kind, { kind: 'point', pos: new THREE.Vector3(0, -5000, 0), label: 'Pilot' }, bearing);
    th.pos.copy(start); th.prev.copy(start); this.take(th, Math.atan2(-start.x, -start.z));
  }
  /** Take over a drone or missile that is already flying. */
  take(th: Threat, heading?: number) {
    if (!HANDLING[th.kind]) return false;
    this.th = th; th.piloted = true; th.target = { kind: 'point', pos: new THREE.Vector3(0, -5000, 0), label: 'Pilot' };
    this.yaw = heading ?? Math.atan2(th.vel.x, th.vel.z); this.pitch = 0; this.speed = Math.max(Math.min(th.vel.length(), HANDLING[th.kind].speed ?? Infinity), HANDLING[th.kind].minSpeed);
    this.throttle = 0.7; this.ended = 0;
    this.game.cams.set('pilot'); this.game.ui.pilotHud(true); this.game.ui.toast(`🎮 You are flying ${th.label} — ${th.def.name}`, 'info');
    return true;
  }
  exit() { if (this.th) { this.th.model.root.visible = true; this.th.piloted = false;
    // a released missile carries on to where it was pointing; a drone goes back to the attack AI
    const p = this.th.pos, v = this.th.vel; this.th.target = this.missile ? { kind: 'point', pos: (this.aim ?? p.clone().addScaledVector(v, 6)).clone().setY(1), label: 'last heading' } : this.game.waves.pickTarget('mixed'); } this.th = undefined; this.game.ui.pilotHud(false); this.game.cams.set('orbit'); }

  /** Primary weapon: glide bomb for bombers, terminal strike for kamikaze drones. */
  fire() {
    const th = this.th; if (!th || !th.alive) return; const g = this.game; const aim = this.aimPoint();
    if (th.kind === 'heavy' || th.kind === 'stealth' || th.kind === 'vtol') {
      if (th.bombs <= 0) { g.ui.toast('No bombs left — crash it or exit', 'warn'); return; }
      th.bombs--; const target = g.targetAt(aim ?? th.pos.clone().setY(0));
      const b = g.threats.spawn('bomb', target, 0, th.pos.clone().add(new THREE.Vector3(0, -3, 0))); b.vel.copy(th.vel).multiplyScalar(0.6); b.detected = th.detected;
      g.ui.toast(`💣 Bomb away → ${target.label} (${th.bombs} left)`, 'alert'); g.audio.ui('click');
    } else if (th.def.effect && this.missile && th.pos.y - g.city.heightAt(th.pos.x, th.pos.z) > 70) {
      // airburst: bomblets / burning thermite rain down on the crosshair point (within reach of the dispenser)
      const to = (aim ?? th.pos.clone().addScaledVector(th.vel, 2)).clone(); const reach = th.pos.y * 1.5 + 300; const off = to.sub(th.pos).setY(0).clampLength(0, reach); const pos = th.pos.clone().add(off); pos.y = g.city.heightAt(pos.x, pos.z);
      th.target = g.targetAt(pos); th.target.pos = pos; th.lostTo = 'impact'; g.threats.burst(th);
    } else this.detonate();
  }
  detonate() { const th = this.th; if (!th || !th.alive) return; th.lostTo = 'impact'; if (th.kind === 'heavy' || th.kind === 'stealth' || th.kind === 'vtol') this.game.threats.detonate(th, 18, 200); else this.game.threats.detonate(th); }

  /** Where the centre crosshair hits the city (height-field ray march). */
  aimPoint(): THREE.Vector3 | undefined {
    const c = this.game.camera; const d = new THREE.Vector3(); c.getWorldDirection(d); const o = c.position;
    for (let t = 5; t < 12000; t += Math.max(2, t * 0.01)) { const p = o.clone().addScaledVector(d, t); if (p.y <= this.game.city.heightAt(p.x, p.z) || p.y <= 0) return p; }
    return undefined;
  }

  update(dt: number, rdt: number) {
    const g = this.game; const th = this.th;
    if (th && !th.alive) { // drone destroyed: hold on the wreck, then return to command view
      this.ended += rdt; if (this.ended === rdt) { g.ui.toast(th.lostTo === 'impact' ? `💥 ${th.label} impacted — ${g.targetAt(th.pos).label}` : `☠ ${th.label} ${th.lostTo}`, th.lostTo === 'impact' ? 'info' : 'alert'); g.cams.eventCam(th.pos); g.ui.pilotHud(false); }
      if (this.ended > 3) { this.th = undefined; } return;
    }
    if (!th || dt <= 0) { if (th) this.aim = this.aimPoint(); return; }
    const h = this.handling; const k = this.keys;
    const sx = clamp(this.stick.x + (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0), -1, 1);
    let sy = clamp(this.stick.y + (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0), -1, 1); if (this.invert) sy = -sy;
    if (k.has('r')) this.throttle = Math.min(1, this.throttle + dt * 0.6); if (k.has('f')) this.throttle = Math.max(0, this.throttle - dt * 0.6);
    const boost = this.boosting || k.has('shift');
    this.yaw -= sx * h.turn * dt;
    this.pitch = clamp(this.pitch + sy * h.pitchRate * dt, -h.maxPitch, h.maxPitch);
    if (Math.abs(sy) < 0.05 && !this.missile) this.pitch = damp(this.pitch, 0, th.kind === 'micro' || th.kind === 'fpv' ? 2 : 0.3, dt); // auto-level
    this.roll = damp(this.roll, -sx * (th.kind === 'micro' ? 0.35 : 0.7), 4, dt);
    const vmax = (h.speed ?? th.def.speed) * (boost ? h.boost : 1); const want = h.minSpeed + (vmax - h.minSpeed) * this.throttle;
    this.speed = damp(this.speed, want, 1.2, dt);
    const cp = Math.cos(this.pitch);
    th.vel.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp).multiplyScalar(this.speed);
    if ((th.kind === 'micro' || th.kind === 'fpv' || th.kind === 'vtol') && this.speed < 2) th.vel.y = sy * 6; // hover & climb in place
    // move in short steps so a fast missile cannot skip through a building between frames
    const dist = th.vel.length() * dt; const steps = Math.max(1, Math.ceil(dist / 8));
    for (let i = 0; i < steps; i++) { th.pos.addScaledVector(th.vel, dt / steps); if (th.pos.y <= g.city.heightAt(th.pos.x, th.pos.z) + 0.5) break; } th.pos.y = Math.min(th.pos.y, 6000);
    if (this.missile && !this.fpv && Math.random() < dt * 45) g.fx.trail(th.pos.clone().addScaledVector(th.vel, -h.size * 0.5 / Math.max(1, this.speed)), 0.8, 'rocket');
    const r = th.model.root; r.position.copy(th.pos); r.rotation.set(-this.pitch, this.yaw, this.roll, 'YXZ'); r.visible = !this.fpv;
    if (th.kind === 'jetdrone' && boost && Math.random() < dt * 30) g.fx.trail(th.pos, 0.7, 'contrail');
    this.aim = this.aimPoint();
  }
  /** Is any interceptor currently guiding on the player's drone? */
  get missileInbound() { return !!this.th && this.game.defense.interceptors.some(i => i.alive && i.target === this.th); }
}
