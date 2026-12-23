import * as THREE from 'three';
import type { Game } from '../core/game';
import * as M from '../models/models';
import type { Model } from '../models/models';
import type { Threat, ThreatKind } from './threats';
import { clamp, rand } from '../core/rng';

export type BatteryKind = 'ciws' | 'shorad' | 'mrsam' | 'abm';
export interface Radar { id: number; pos: THREE.Vector3; model: Model; range: number; ew: boolean; hp: number; maxHp: number; alive: boolean; name: string }
export interface Battery { id: number; kind: BatteryKind; pos: THREE.Vector3; model: Model; ammo: number; maxAmmo: number; cooldown: number; hp: number; maxHp: number; alive: boolean; target?: Threat; name: string; firing: number; heat: number; reloadT: number }
interface Interceptor { kind: BatteryKind; model: Model; pos: THREE.Vector3; vel: THREE.Vector3; target: Threat; t: number; alive: boolean; from: Battery; best: number; lit: boolean }

export const BATTERY_SPEC: Record<BatteryKind, { name: string; range: number; minAlt: number; maxAlt: number; speed: number; ammo: number; fireInterval: number; life: number; killR: number; hp: number }> = {
  ciws:   { name: 'CIWS Point Defence', range: 2300, minAlt: 0, maxAlt: 2200, speed: 1100, ammo: 1550, fireInterval: 0, life: 0, killR: 0, hp: 220 },
  shorad: { name: 'SHORAD Mobile SAM', range: 9000, minAlt: 0, maxAlt: 6000, speed: 780, ammo: 8, fireInterval: 1.2, life: 22, killR: 9, hp: 260 },
  mrsam:  { name: 'MR/LR SAM (VLS)', range: 42000, minAlt: 40, maxAlt: 24000, speed: 1350, ammo: 16, fireInterval: 1.8, life: 48, killR: 16, hp: 380 },
  abm:    { name: 'Upper-Tier ABM', range: 95000, minAlt: 3500, maxAlt: 90000, speed: 2700, ammo: 6, fireInterval: 3, life: 55, killR: 24, hp: 400 },
};
const PK: Record<Exclude<BatteryKind, 'ciws'>, Partial<Record<ThreatKind, number>>> = {
  shorad: { attackheli: 0.8, strikejet: 0.45, fpv: 0.6, firedrone: 0.85, vtol: 0.85, cluster: 0.45, firemissile: 0.5, arm: 0.3, micro: 0.85, loiter: 0.88, heavy: 0.82, jetdrone: 0.62, stealth: 0.4, rocket: 0.55, cruise: 0.78, supersonic: 0.35, bomb: 0.75 },
  mrsam: { attackheli: 0.85, strikejet: 0.8, fpv: 0.35, firedrone: 0.75, vtol: 0.9, cluster: 0.5, firemissile: 0.55, arm: 0.62, micro: 0.6, loiter: 0.72, heavy: 0.92, jetdrone: 0.86, stealth: 0.65, rocket: 0.45, cruise: 0.86, supersonic: 0.76, ballistic: 0.35, hypersonic: 0.2, bomb: 0.7 },
  abm: { ballistic: 0.86, hypersonic: 0.6, supersonic: 0.35 },
};
const COST: Record<BatteryKind, number> = { ciws: 0, shorad: 1, mrsam: 3, abm: 10 };

export class Defense {
  radars: Radar[] = []; batteries: Battery[] = []; interceptors: Interceptor[] = [];
  ciwsAuto = true; stats = { fired: 0, kills: 0, misses: 0, rounds: 0, reactionSum: 0, reactionN: 0 };
  private thinkT = 0; private detT = 0; private v = new THREE.Vector3(); private v2 = new THREE.Vector3(); private m = new THREE.Matrix4();
  constructor(private game: Game) {}

  build() {
    const c = this.game.city; const H = c.half; let id = 0;
    const placeR = (x: number, z: number, ew: boolean, name: string) => { const model = M.radarStation(); model.root.position.set(x, 0, z); if (ew) model.root.scale.setScalar(1.6); this.game.scene.add(model.root);
      this.radars.push({ id: id++, pos: new THREE.Vector3(x, 14, z), model, range: ew ? 140000 : 52000, ew, hp: 300, maxHp: 300, alive: true, name }); c.stampHeight(x, z, 5, 5, 14); };
    placeR(-H - 900, H * 0.6, true, 'EWR Sentinel (long-range)'); placeR(H + 700, -H * 0.7, false, 'Fire-Control Radar East'); placeR(-H * 0.2, -H - 650, false, 'Fire-Control Radar North');
    const placeB = (kind: BatteryKind, x: number, z: number, name: string) => {
      const model = kind === 'ciws' ? M.ciws() : kind === 'shorad' ? M.shoradLauncher() : M.vlsBattery(kind === 'abm');
      model.root.position.set(x, 0.3, z); model.root.rotation.y = Math.atan2(-x, -z); this.game.scene.add(model.root);
      const s = BATTERY_SPEC[kind]; this.batteries.push({ id: id++, kind, pos: new THREE.Vector3(x, 3, z), model, ammo: s.ammo, maxAmmo: s.ammo, cooldown: 0, hp: s.hp, maxHp: s.hp, alive: true, name, firing: 0, heat: 0, reloadT: 0 });
      c.stampHeight(x, z, 4, 4, 4);
    };
    // point defence near critical sites
    const plant = this.game.infra.byKind('powerplant')[0], field = this.game.infra.byKind('gasfield')[0], hosp = this.game.infra.byKind('hospital')[0];
    if (plant) placeB('ciws', plant.pos.x + 170, plant.pos.z - 60, 'CIWS Power Station');
    if (field) placeB('ciws', field.pos.x - 200, field.pos.z - 60, 'CIWS Gas Field');
    if (hosp) placeB('ciws', hosp.pos.x + hosp.w / 2 + 10, hosp.pos.z + hosp.d / 2 + 10, 'CIWS Hospital');
    placeB('ciws', H * 0.15, -H * 0.15 - 10, 'CIWS Downtown'); placeB('ciws', -H * 0.6, H * 0.3, 'CIWS West');
    // SHORAD ring around the city
    for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + 0.4; placeB('shorad', Math.cos(a) * (H + 160), Math.sin(a) * (H + 160), `SHORAD ${['Alpha', 'Bravo', 'Charlie', 'Delta'][i]}`); }
    placeB('mrsam', -H - 520, -H * 0.2, 'VLS Battery West'); placeB('mrsam', H + 560, H * 0.35, 'VLS Battery East');
    placeB('abm', 0, H + 1100, 'ABM Upper Tier');
  }

  /** Detection: radar equation (range ∝ RCS^¼) and the radar horizon (4.12 km·(√h_r + √h_t)). */
  detectable(th: Threat): boolean {
    for (const r of this.radars) {
      if (!r.alive) continue; const d = r.pos.distanceTo(th.pos);
      const range = r.range * Math.pow(th.def.rcs, 0.25) * (this.game.sky.weather === 'STORM' ? 0.85 : 1);
      const horizon = 4120 * (Math.sqrt(r.pos.y + 10) + Math.sqrt(Math.max(1, th.pos.y)));
      if (d < range && d < horizon) return true;
    }
    return false;
  }

  canEngage(b: Battery, th: Threat): number {
    if (!b.alive || b.ammo <= 0 || b.reloadT > 0) return 0;
    const s = BATTERY_SPEC[b.kind]; if (th.pos.y < s.minAlt || th.pos.y > s.maxAlt) return 0;
    const d = b.pos.distanceTo(th.pos); if (d > s.range) return 0;
    if (b.kind === 'ciws') return 1;
    return PK[b.kind][th.kind] ?? 0;
  }

  /** Launch an interceptor from a battery at a threat. */
  fire(b: Battery, th: Threat, manual = false): boolean {
    if (b.kind === 'ciws') { b.target = th; return true; }
    if (!this.canEngage(b, th) || b.cooldown > 0) return false;
    b.ammo--; b.cooldown = BATTERY_SPEC[b.kind].fireInterval; th.engaged++; this.stats.fired++;
    if (!th.detectT) th.detectT = this.game.time; this.stats.reactionSum += this.game.time - th.detectT; this.stats.reactionN++;
    const model = M.interceptor(b.kind); this.game.scene.add(model.root);
    const p = b.pos.clone(); let vel: THREE.Vector3;
    if (b.kind === 'shorad') { const dir = this.v.copy(th.pos).sub(p).normalize(); dir.y = Math.max(dir.y, 0.35); vel = dir.normalize().multiplyScalar(60); p.y += 3; if (b.model.yaw) b.model.yaw.rotation.y = Math.atan2(dir.x, dir.z) - b.model.root.rotation.y; }
    else { vel = new THREE.Vector3(0, 38, 0); p.y += 2; p.x += rand(-3, 3); p.z += rand(-1.5, 1.5); this.game.fx.smokePuff(p, 4, 0.8, 3, 4); } // cold launch
    model.flame!.visible = b.kind === 'shorad';
    this.interceptors.push({ kind: b.kind, model, pos: p, vel, target: th, t: 0, alive: true, from: b, best: Infinity, lit: b.kind === 'shorad' });
    this.game.audio.launch(p, b.kind);
    this.game.events.emit('launch', b, th, manual);
    if (th.def.value >= 8) this.game.director.event(p, 30, `${BATTERY_SPEC[b.kind].name.split(' ')[0]} LAUNCH`);
    return true;
  }

  /** Manual fire helper: best battery of a given kind for a threat. */
  manualFire(kind: BatteryKind | 'auto', th: Threat): string {
    const cands = this.batteries.filter(b => (kind === 'auto' ? b.kind !== 'ciws' : b.kind === kind)).map(b => ({ b, pk: this.canEngage(b, th) })).filter(x => x.pk > 0 && x.b.cooldown <= 0).sort((a, b) => b.pk - a.pk || COST[a.b.kind] - COST[b.b.kind]);
    if (!th.detected) return 'NO RADAR TRACK';
    if (!cands.length) return 'NO BATTERY IN ENVELOPE';
    this.fire(cands[0].b, th, true); th.manualOwned = true; return `${cands[0].b.name} ENGAGING`;
  }

  update(dt: number) {
    const g = this.game; const threats = g.threats.active; const comms = g.infra.comms;
    // detection sweep
    this.detT -= dt;
    if (this.detT <= 0) { this.detT = 0.25 * (1 + (1 - comms) * 1.5);
      for (const th of threats) { if (th.t < 0) continue; const was = th.detected; th.detected = this.detectable(th) && !(th.piloted && !g.pilot.hostile) && !th.friendly; if (th.detected && !was) { if (!th.detectT) th.detectT = g.time; g.events.emit('detected', th); } } }
    // radar animation
    for (const r of this.radars) if (r.alive && r.model.yaw) r.model.yaw.rotation.y += dt * (r.ew ? 0.8 : 2.2);
    // NPC engagement brain
    const mode = g.settings.npc; this.thinkT -= dt;
    if (mode !== 'DISABLED' && this.thinkT <= 0) {
      this.thinkT = 0.3 * (1 + (1 - comms) * 2.5); // degraded comms slow the kill chain
      const prio = threats.filter(t => t.detected && t.t >= 0).map(t => ({ t, p: t.def.value / Math.max(2, g.threats.timeToImpact(t)) })).sort((a, b) => b.p - a.p);
      for (const { t } of prio) {
        if (mode === 'HYBRID' && (t.kind === 'ballistic' || t.kind === 'hypersonic')) continue;
        const inflight = this.interceptors.filter(i => i.alive && i.target === t).length;
        const want = t.def.value >= 8 ? 2 : t.def.value >= 4 ? 1 : 1;
        if (inflight >= want) continue;
        const tti = g.threats.timeToImpact(t);
        const cands = this.batteries.filter(b => b.kind !== 'ciws' && b.cooldown <= 0).map(b => ({ b, pk: this.canEngage(b, t) })).filter(x => x.pk > 0.3 || (x.pk > 0 && tti < 25));
        if (!cands.length) continue;
        cands.sort((a, b) => (b.pk - COST[b.b.kind] * 0.04) - (a.pk - COST[a.b.kind] * 0.04));
        this.fire(cands[0].b, t);
      }
    }
    // batteries: cooldowns, CIWS gunnery
    for (const b of this.batteries) {
      b.cooldown = Math.max(0, b.cooldown - dt); if (b.reloadT > 0) { b.reloadT -= dt; if (b.reloadT <= 0) b.ammo = b.maxAmmo; }
      if (!b.alive) continue;
      if (b.kind === 'ciws') this.ciws(b, dt, threats, mode !== 'DISABLED' || this.ciwsAuto);
    }
    // interceptors: lead-pursuit guidance with g-limit, proximity fuze
    for (const it of this.interceptors) {
      if (!it.alive) continue; it.t += dt; const s = BATTERY_SPEC[it.kind];
      if (it.target.piloted && !this.game.pilot.hostile) { this.selfDestruct(it); continue; } // engagement aborted on command
      const vlsDelay = it.kind === 'shorad' ? 0 : 0.6;
      if (it.t < vlsDelay) { it.vel.y -= 12 * dt; }
      else {
        if (!it.lit) { it.lit = true; it.model.flame!.visible = true; this.game.fx.flash(it.pos, 60, 0xffc080, 0.2); }
        const tg = it.target; const r = this.v.copy(tg.pos).sub(it.pos); const dist = r.length();
        const closing = Math.max(200, it.vel.length() + tg.vel.dot(r.clone().normalize().negate()));
        const tgo = dist / closing; const aim = this.v2.copy(tg.pos).addScaledVector(tg.vel, tgo * 0.9);
        const want = aim.sub(it.pos).normalize();
        if (it.t < vlsDelay + 0.9 && it.kind !== 'shorad') want.set(want.x * 0.3, 1, want.z * 0.3).normalize(); // vertical boost first
        const sp = Math.min(s.speed, it.vel.length() + s.speed * 1.4 * dt);
        const turn = clamp((it.kind === 'abm' ? 2.2 : 3.5) * dt, 0, 1);
        it.vel.normalize().lerp(want, turn).normalize().multiplyScalar(sp);
        if (!tg.alive && dist > 50) { it.t = s.life; }
        if (dist < s.killR || (dist > it.best && it.best < s.killR * 4)) { this.resolve(it, dist); continue; }
        it.best = Math.min(it.best, dist);
        if (Math.random() < dt * 60) this.game.fx.trail(it.pos, it.kind === 'shorad' ? 0.5 : 0.9, 'rocket');
      }
      it.pos.addScaledVector(it.vel, dt);
      const r = it.model.root; r.position.copy(it.pos); this.m.lookAt(this.v.set(0, 0, 0), it.vel, new THREE.Vector3(0, 1, 0)); r.quaternion.setFromRotationMatrix(this.m); r.rotateY(Math.PI);
      if (it.t > s.life || it.pos.y < 0) { this.selfDestruct(it); }
    }
    this.interceptors = this.interceptors.filter(i => i.alive);
  }

  private resolve(it: Interceptor, dist: number) {
    const th = it.target; it.alive = false; this.game.scene.remove(it.model.root);
    if (!th.alive) { this.game.fx.airburst(it.pos, 5); return; }
    th.engaged = Math.max(0, th.engaged - 1);
    const pk = (PK[it.kind as Exclude<BatteryKind, 'ciws'>][th.kind] ?? 0) * (0.75 + 0.25 * this.game.infra.comms) * (dist < BATTERY_SPEC[it.kind].killR ? 1 : 0.7);
    if (Math.random() < pk) { this.stats.kills++; this.game.threats.kill(th, it.from.name); }
    else { this.stats.misses++; this.game.fx.airburst(it.pos, 6); this.game.events.emit('miss', th, it.from); }
  }
  private selfDestruct(it: Interceptor) { it.alive = false; this.game.scene.remove(it.model.root); if (it.pos.y > 30) this.game.fx.airburst(it.pos, 4); it.target.engaged = Math.max(0, it.target.engaged - 1); }

  private ciws(b: Battery, dt: number, threats: Threat[], auto: boolean) {
    const s = BATTERY_SPEC.ciws; const m = b.model;
    if (auto && (!b.target || !b.target.alive || b.target.pos.distanceTo(b.pos) > s.range)) {
      let best: Threat | undefined, bd = s.range; for (const t of threats) { if ((t.piloted && !this.game.pilot.hostile) || t.friendly) continue; if (!t.detected && t.pos.distanceTo(b.pos) > 1500) continue; if (t.pos.y > s.maxAlt) continue; const d = t.pos.distanceTo(b.pos); if (d < bd) { bd = d; best = t; } }
      b.target = best;
    }
    const t = b.target; b.firing = Math.max(0, b.firing - dt);
    if (!t || !t.alive || b.ammo <= 0) { if (b.ammo <= 0 && b.reloadT <= 0) b.reloadT = 25; return; }
    const muzzle = this.v.copy(b.pos).setY(b.pos.y + 3.5);
    const d = muzzle.distanceTo(t.pos); const tof = d / s.speed;
    const lead = this.v2.copy(t.pos).addScaledVector(t.vel, tof); lead.y += 0.5 * 9.81 * tof * tof;
    const dir = lead.sub(muzzle).normalize();
    // slew turret
    const yawWant = Math.atan2(dir.x, dir.z) - m.root.rotation.y, pitchWant = -Math.asin(clamp(dir.y, -1, 1));
    if (m.yaw) { let dy = ((yawWant - m.yaw.rotation.y + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; m.yaw.rotation.y += clamp(dy, -dt * 2.6, dt * 2.6); }
    if (m.pitch) m.pitch.rotation.x += clamp(pitchWant - m.pitch.rotation.x, -dt * 2.2, dt * 2.2);
    const aligned = m.yaw ? Math.abs(((yawWant - m.yaw.rotation.y + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI) < 0.08 : true;
    if (!aligned || d > s.range) return;
    // fire: 75 rounds/s, visual tracer every 3rd round
    b.firing = 0.15; const rounds = 75 * dt; b.ammo -= rounds; this.stats.rounds += rounds;
    if (m.spin) for (const sp of m.spin) sp.rotation.z += dt * 60;
    for (let k = 0; k < Math.max(1, Math.round(25 * dt)); k++) { const disp = 0.012; const dd = this.v2.copy(dir).add(new THREE.Vector3(rand(-disp, disp), rand(-disp, disp), rand(-disp, disp))).normalize(); this.game.fx.tracer(muzzle, dd, s.speed); }
    if (Math.random() < dt * 30) { this.game.fx.fire.emit({ x: muzzle.x + dir.x * 3, y: muzzle.y + dir.y * 3, z: muzzle.z + dir.z * 3, life: 0.05, size0: 2.5, size1: 1, r: 2.5, g: 1.8, b: 0.8, a: 1, a1: 0, fadeIn: 0 }); this.game.fx.smokePuff(muzzle, 1.2, 0.7, 2, 1); }
    if (Math.random() < dt * 15) this.game.fx.fire.emit({ x: muzzle.x, y: muzzle.y - 1, z: muzzle.z, vx: rand(-3, 3), vy: rand(1, 4), vz: rand(-3, 3), life: 0.8, size0: 0.15, size1: 0.15, r: 1.6, g: 1.2, b: 0.4, a: 1, a1: 1, grav: 1, fadeIn: 0 }); // brass
    this.game.audio.ciws(b.id, muzzle, true);
    // hit model: probability of a disabling hit grows with proximity, drops with target speed and evasion
    const sp = t.vel.length(); const pHit = clamp(1.6 * (1 - d / s.range) * (sp > 600 ? 0.35 : sp > 200 ? 0.7 : 1), 0, 3);
    if (Math.random() < pHit * dt) { t.hp -= rand(8, 22); this.game.fx.sparks(t.pos, 6, 10); if (t.hp <= 0) { this.stats.kills++; this.game.threats.kill(t, b.name); b.target = undefined; } }
  }

  blast(pos: THREE.Vector3, r: number, power: number) {
    const all: (Radar | Battery)[] = [...this.radars, ...this.batteries];
    for (const a of all) { if (!a.alive) continue; const d = a.pos.distanceTo(pos); if (d > r + 6) continue; a.hp -= power * (1 - d / (r + 6));
      if (a.hp <= 0) { a.alive = false; const root = a.model.root; root.rotation.z = rand(-0.4, 0.4); root.position.y = -1; root.traverse(o => { const mm = o as THREE.Mesh; if (mm.isMesh && (mm.material as THREE.MeshStandardMaterial).color) { const c = (mm.material as THREE.MeshStandardMaterial).clone(); c.color.multiplyScalar(0.25); mm.material = c; } });
        this.game.fx.addFire(a.pos.clone().setY(2), 0.8, 8); this.game.events.emit('defenseLost', a); } }
  }
  resupply() { for (const b of this.batteries) { if (b.alive) b.ammo = b.maxAmmo; } }
  repairAll() { for (const a of [...this.radars, ...this.batteries]) { a.hp = a.maxHp; if (!a.alive) { a.alive = true; a.model.root.rotation.z = 0; a.model.root.position.y = 0.3; } } }
  get ammoSummary() { const s: Record<string, [number, number]> = {}; for (const b of this.batteries) { const k = b.kind; s[k] = s[k] ?? [0, 0]; s[k][0] += b.alive ? Math.max(0, Math.floor(b.ammo)) : 0; s[k][1] += b.maxAmmo; } return s; }
  clear() { for (const i of this.interceptors) this.game.scene.remove(i.model.root); this.interceptors = []; }
}
