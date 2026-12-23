import * as THREE from 'three';
import type { Game } from '../core/game';
import { helicopter, jet, airbase, Model } from '../models/models';
import type { Threat } from '../combat/threats';
import type { Fire } from '../fx/effects';
import type { GUnit } from './ground';
import { rand, clamp } from '../core/rng';

export type AirKind = 'firehelo' | 'airtanker' | 'medevac' | 'policeheli' | 'gunship' | 'fighter';
export const AIR_LABEL: Record<AirKind, string> = { firehelo: '🚁 Fire helicopters', airtanker: '✈ Air tankers', medevac: '🚁 Air ambulances', policeheli: '🚁 Police helicopter', gunship: '🚁 Gunships', fighter: '✈ Fighter jets' };
const SPEC: Record<AirKind, { speed: number; alt: number; turn: number; heli: boolean; hp: number }> = {
  firehelo: { speed: 62, alt: 140, turn: 1.6, heli: true, hp: 150 }, medevac: { speed: 70, alt: 130, turn: 1.6, heli: true, hp: 120 }, policeheli: { speed: 58, alt: 170, turn: 1.4, heli: true, hp: 120 },
  gunship: { speed: 75, alt: 120, turn: 1.5, heli: true, hp: 320 }, airtanker: { speed: 125, alt: 260, turn: 0.45, heli: false, hp: 400 }, fighter: { speed: 250, alt: 1800, turn: 0.7, heli: false, hp: 300 },
};

interface Craft { id: number; kind: AirKind; model: Model; pos: THREE.Vector3; vel: THREE.Vector3; yaw: number; pad: THREE.Vector3; state: 'idle' | 'busy' | 'rtb' | 'reload'; job: string; t: number; water: number; cargo: number; ammo: number; hp: number; alive: boolean; fire?: Fire; inc?: { pos: THREE.Vector3; casualties: number; done: boolean }; tgtT?: Threat; tgtG?: GUnit; line?: { a: THREE.Vector3; b: THREE.Vector3; phase: number }; point?: THREE.Vector3; cool: number; beacon: THREE.Sprite }
interface Proj { pos: THREE.Vector3; vel: THREE.Vector3; speed: number; kind: 'aam' | 'rocket'; tgtT?: Threat; tgtG?: GUnit; tgtP?: THREE.Vector3; life: number; hit: (p: THREE.Vector3) => void; model?: THREE.Object3D }

let bt: THREE.Texture | undefined;
const beaconTex = () => bt ?? (bt = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!; const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(0.3, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); x.strokeStyle = '#fff'; x.lineWidth = 4; x.beginPath(); x.moveTo(10, 32); x.lineTo(54, 32); x.moveTo(32, 18); x.lineTo(32, 46); x.stroke(); return new THREE.CanvasTexture(c); })());

/** Friendly aviation: firefighting, air ambulance, police air support, gunships and fighter CAP. */
export class AirOps {
  crafts: Craft[] = []; projs: Proj[] = []; private nextId = 1; private thinkT = 0; private v = new THREE.Vector3(); private m = new THREE.Matrix4();
  stats = { drops: 0, airlifted: 0, kills: 0 };
  constructor(private game: Game) {}

  build() {
    const g = this.game; const base = airbase(); base.position.copy(g.city.airbase); g.scene.add(base); g.city.stampHeight(g.city.airbase.x, g.city.airbase.z + 230, 220, 30, 18);
    for (const k of Object.keys(g.settings.air) as AirKind[]) this.setFleet(k, g.settings.air[k], false);
  }
  private padFor(kind: AirKind, i: number) {
    const g = this.game; const ab = g.city.airbase;
    if (kind === 'medevac') { const hs = g.infra.byKind('hospital'); const h = hs[i % hs.length]; if (h) return new THREE.Vector3(h.pos.x, h.h + 0.8, h.pos.z - h.d * 0.12); }
    if (!SPEC[kind].heli) return new THREE.Vector3(ab.x - 250 + (i % 6) * 45 + (kind === 'fighter' ? 0 : 280), 0.6, ab.z + 140 + (kind === 'fighter' ? 0 : 30));
    const pads = 6; const n = this.crafts.filter(c => SPEC[c.kind].heli && c.kind !== 'medevac').length;
    return new THREE.Vector3(ab.x - 200 + (n % pads) * 70, 0.8, ab.z + 110 + Math.floor(n / pads) * 26);
  }
  setFleet(kind: AirKind, n: number, announce = true) {
    const mine = this.crafts.filter(c => c.kind === kind && c.alive);
    for (let i = mine.length; i < n; i++) this.spawn(kind, i);
    for (const c of mine.slice(n)) { if (c.state === 'idle') this.remove(c); else c.job = 'retire'; }
    if (announce) this.game.ui.toast(`${AIR_LABEL[kind]}: ${n}`, 'info');
  }
  private spawn(kind: AirKind, i: number) {
    const g = this.game; const model = kind === 'airtanker' || kind === 'fighter' ? jet(kind) : helicopter(kind as 'firehelo');
    const pad = this.padFor(kind, i); model.root.position.copy(pad); g.scene.add(model.root);
    const col = { firehelo: 0xff3a20, medevac: 0xffffff, policeheli: 0x3a6bff, gunship: 0x7cff7c, airtanker: 0xff6020, fighter: 0x9ad0ff }[kind];
    const beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: beaconTex(), color: col, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true })); beacon.visible = false; beacon.renderOrder = 19; g.scene.add(beacon);
    this.crafts.push({ id: this.nextId++, kind, model, pos: pad.clone(), vel: new THREE.Vector3(), yaw: Math.PI / 2, pad, state: 'idle', job: '', t: 0, water: 1, cargo: 0, ammo: kind === 'fighter' ? 6 : 16, hp: SPEC[kind].hp, alive: true, cool: 0, beacon });
  }
  private remove(c: Craft) { this.game.scene.remove(c.model.root, c.beacon); this.crafts = this.crafts.filter(x => x !== c); }
  count(kind: AirKind) { const all = this.crafts.filter(c => c.kind === kind && c.alive); return [all.filter(c => c.state !== 'idle').length, all.length]; }

  /** Player tasking: send the nearest free aircraft of a kind to a map point. */
  dispatchTo(kind: AirKind, p: THREE.Vector3): string {
    const c = this.crafts.filter(c => c.kind === kind && c.alive && c.state !== 'reload').sort((a, b) => (a.state === 'idle' ? 0 : 1) - (b.state === 'idle' ? 0 : 1) || a.pos.distanceTo(p) - b.pos.distanceTo(p))[0];
    if (!c) return `No ${AIR_LABEL[kind].slice(2).toLowerCase()} available`; const g = this.game;
    if (kind === 'firehelo') { const f = g.fx.fires.filter(f => f.pos.distanceTo(p) < 300).sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p))[0]; if (!f) return 'No fire near that point'; this.task(c, 'fire'); c.fire = f; }
    else if (kind === 'airtanker') { const dir = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), rand(0, 6.28)); c.line = { a: p.clone().addScaledVector(dir, -260), b: p.clone().addScaledVector(dir, 260), phase: 0 }; this.task(c, 'drop'); }
    else if (kind === 'medevac') { c.inc = { pos: p.clone(), casualties: 6, done: false }; this.task(c, 'medevac'); }
    else if (kind === 'gunship') { c.point = p.clone(); this.task(c, 'attack'); }
    else { c.point = p.clone(); this.task(c, kind === 'fighter' ? 'cap' : 'orbit'); }
    return `${AIR_LABEL[kind].split(' ')[0]} tasked — ${(c.pos.distanceTo(p) / 1000).toFixed(1)} km out`;
  }
  private task(c: Craft, job: string) { c.state = 'busy'; c.job = job; c.t = 0; }

  // ------------------------------------------------------------------ AUTO TASKING
  private think() {
    const g = this.game; const fires = g.fx.fires; const busyFires = new Map<Fire, number>();
    for (const c of this.crafts) if (c.job === 'fire' && c.fire) busyFires.set(c.fire, (busyFires.get(c.fire) ?? 0) + 1);
    const groundUnits = (f: Fire) => g.emergency.incidents.find(i => !i.done && i.fireId === f.id)?.units.length ?? 0;
    for (const c of this.crafts) {
      if (!c.alive || c.state === 'reload' || c.job === 'retire') continue;
      const idle = c.state === 'idle' || c.state === 'rtb';
      // NPC defence DISABLED: combat aircraft fly only when the player sends them (player tasking sets c.point)
      if ((c.kind === 'gunship' || c.kind === 'fighter') && g.settings.npc === 'DISABLED' && !c.point) { if (c.state === 'busy') { c.tgtT = undefined; c.tgtG = undefined; c.state = 'rtb'; } continue; }
      switch (c.kind) {
        case 'firehelo': if (idle || (c.job === 'fire' && !fires.includes(c.fire!))) { let best: Fire | undefined, bs = 0;
          for (const f of fires) { const n = busyFires.get(f) ?? 0; if (n >= (f.radius > 14 || f.spots.length > 3 ? 2 : 1)) continue; const s = f.intensity * f.radius * (1 + f.spots.length * 0.4) * (groundUnits(f) === 0 ? 2.2 : 1) * (f.pos.y > 25 ? 1.8 : 1) / (1 + c.pos.distanceTo(f.pos) / 3000); if (s > bs) { bs = s; best = f; } }
          if (best && bs > 2) { this.task(c, 'fire'); c.fire = best; busyFires.set(best, (busyFires.get(best) ?? 0) + 1); } else if (c.job === 'fire') c.state = 'rtb'; } break;
        case 'airtanker': if (idle && fires.length >= 4) { let best: THREE.Vector3 | undefined, bn = 3;
          for (const f of fires) { const n = fires.filter(o => o.pos.distanceTo(f.pos) < 260).length; if (n > bn && !this.crafts.some(o => o !== c && o.line && o.line.a.distanceTo(f.pos) < 400)) { bn = n; best = f.pos; } }
          if (best) { const cl = fires.filter(o => o.pos.distanceTo(best!) < 260); const dir = new THREE.Vector3(cl[cl.length - 1].pos.x - cl[0].pos.x, 0, cl[cl.length - 1].pos.z - cl[0].pos.z); if (dir.lengthSq() < 1) dir.set(1, 0, 0); dir.normalize();
            const cen = cl.reduce((a, f) => a.add(f.pos), new THREE.Vector3()).divideScalar(cl.length).setY(0); c.line = { a: cen.clone().addScaledVector(dir, -280), b: cen.clone().addScaledVector(dir, 280), phase: 0 }; this.task(c, 'drop'); } } break;
        case 'medevac': if (idle) { const inc = g.emergency.incidents.filter(i => !i.done && i.type === 'casualty' && i.casualties >= 3 && !this.crafts.some(o => o.inc === (i as never))).sort((a, b) => b.casualties - a.casualties)[0];
          if (inc) { c.inc = inc as never; this.task(c, 'medevac'); } } break;
        case 'policeheli': { const inc = g.emergency.activeIncidents.filter(i => i.type === 'collapse' || i.type === 'fire' || i.type === 'casualty')[0]; const enemy = g.ground.units.find(u => u.alive && u.side === 'enemy');
          const p = enemy?.pos ?? inc?.pos; if (p) { c.point = p.clone(); if (idle) this.task(c, 'orbit'); } else if (c.job === 'orbit' && c.t > 60) c.state = 'rtb'; break; }
        case 'gunship': if (idle || !c.tgtG?.alive) { const e = g.ground.units.filter(u => u.alive && u.side === 'enemy').sort((a, b) => a.pos.distanceTo(c.pos) - b.pos.distanceTo(c.pos))[0]; if (e) { c.tgtG = e; this.task(c, 'attack'); } else if (c.job === 'attack' && !c.point) c.state = 'rtb'; } break;
        case 'fighter': { const air = g.threats.active.filter(t => t.t >= 0 && t.detected && (t.kind === 'attackheli' || t.kind === 'strikejet' || t.kind === 'heavy' || t.kind === 'stealth' || t.kind === 'vtol' || t.kind === 'jetdrone' || t.kind === 'cruise'));
          if (c.ammo > 0 && (air.length || g.waves.state === 'ACTIVE')) { if (idle) this.task(c, 'cap'); if (!c.tgtT?.alive) c.tgtT = air.sort((a, b) => a.pos.distanceTo(c.pos) - b.pos.distanceTo(c.pos))[0]; } else if (c.job === 'cap' && !air.length && g.waves.state !== 'ACTIVE') c.state = 'rtb'; break; }
      }
    }
  }

  // ------------------------------------------------------------------ FLIGHT
  private fly(c: Craft, to: THREE.Vector3, alt: number, dt: number, arrive = 30) {
    const s = SPEC[c.kind]; const g = this.game; const d = this.v.copy(to).sub(c.pos); d.y = 0; const dist = d.length();
    const want = Math.atan2(d.x, d.z); let dy = want - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.yaw += clamp(dy, -s.turn * dt, s.turn * dt);
    const ground = Math.max(g.city.heightAt(c.pos.x, c.pos.z), g.city.heightAt(c.pos.x + Math.sin(c.yaw) * 120, c.pos.z + Math.cos(c.yaw) * 120)); const ay = Math.max(alt, ground + (s.heli ? 35 : 90));
    const sp = s.heli ? Math.min(s.speed, dist * 0.6 + 2) : s.speed; const fwd = s.heli ? Math.max(0, Math.cos(dy)) : 1;
    c.vel.set(Math.sin(c.yaw) * sp * fwd, clamp((ay - c.pos.y) * 0.8, -25, 25), Math.cos(c.yaw) * sp * fwd);
    c.pos.addScaledVector(c.vel, dt); return dist < arrive;
  }
  private land(c: Craft, p: THREE.Vector3, dt: number) { // fly over the spot, then hover down vertically (bypassing the cruise safety floor)
    if (Math.hypot(p.x - c.pos.x, p.z - c.pos.z) > 8) { this.fly(c, p, p.y + 40, dt, 8); return false; }
    c.pos.x += (p.x - c.pos.x) * Math.min(1, dt * 2); c.pos.z += (p.z - c.pos.z) * Math.min(1, dt * 2); c.vel.set(0, -10, 0);
    c.pos.y = Math.max(p.y, c.pos.y - dt * 14); return c.pos.y - p.y < 0.5;
  }

  update(dt: number) {
    const g = this.game; this.thinkT -= dt; if (this.thinkT <= 0) { this.thinkT = 1; this.think(); }
    const night = g.sky.night; const cam = g.camera.position;
    for (const c of this.crafts) {
      if (!c.alive) continue; c.t += dt; c.cool -= dt; const s = SPEC[c.kind];
      switch (c.state) {
        case 'idle': c.pos.copy(c.pad); c.vel.set(0, 0, 0); break;
        case 'reload': if (c.t > 35) { c.state = 'idle'; c.ammo = c.kind === 'fighter' ? 6 : 16; c.water = 1; } break;
        case 'rtb': if (s.heli ? this.land(c, c.pad, dt) : this.landJet(c, dt)) { c.state = c.kind === 'airtanker' || c.kind === 'fighter' || c.kind === 'gunship' ? 'reload' : 'idle'; c.t = 0; c.point = undefined; c.job === 'retire' ? this.remove(c) : (c.job = ''); } break;
        case 'busy': this.work(c, dt); break;
      }
      // pose
      const r = c.model.root; r.position.copy(c.pos); const bank = s.heli ? 0 : clamp(-(c.vel.x * Math.cos(c.yaw) - c.vel.z * Math.sin(c.yaw)) * 0.002, -0.6, 0.6);
      const pitch = s.heli ? clamp(c.vel.length() / s.speed, 0, 1) * 0.18 : -clamp(c.vel.y / Math.max(1, c.vel.length()), -0.5, 0.5);
      r.rotation.set(pitch, c.yaw, bank, 'YXZ');
      const airborne = c.state !== 'idle' && c.state !== 'reload';
      if (c.model.spin) for (const sp of c.model.spin) sp.rotation.y += dt * (airborne ? 40 : 4);
      const tr = r.children.find(o => o.name.startsWith('tailrotor')); if (tr) tr.rotation.x += dt * (airborne ? 60 : 5);
      if (c.kind === 'policeheli' && c.model.flame) { c.model.flame.visible = airborne && night > 0.3; }
      if (c.kind === 'firehelo' && c.model.flame) c.model.flame.visible = airborne;
      if (!s.heli && c.model.flame) c.model.flame.visible = airborne;
      const d = cam.distanceTo(c.pos); c.beacon.visible = airborne && d > 120 && g.settings.svcHighlight; if (c.beacon.visible) { c.beacon.position.copy(c.pos); c.beacon.scale.setScalar(Math.min(d * 0.02, 160)); }
      if (airborne && !s.heli && c.pos.y > 400 && Math.random() < dt * 12) g.fx.trail(c.pos, 1.2, 'contrail');
    }
    this.updateProjectiles(dt);
  }
  private landJet(c: Craft, dt: number) { const ab = this.game.city.airbase; const app = new THREE.Vector3(ab.x - 900, 0, ab.z); if (c.pos.distanceTo(app) > 300 && c.pos.x < ab.x - 700) { this.fly(c, app, 300, dt, 200); return false; } const done = this.fly(c, c.pad.clone(), 0, dt, 40); c.pos.y = Math.max(c.pad.y, c.pos.y - dt * 25); return done || c.pos.distanceTo(c.pad) < 60; }

  private work(c: Craft, dt: number) {
    const g = this.game; const s = SPEC[c.kind];
    switch (c.job) {
      case 'fire': { const f = c.fire; if (!f || !g.fx.fires.includes(f)) { c.state = 'rtb'; break; }
        if (c.water < 1) { const w = this.waterSource(c.pos); if (Math.hypot(w.x - c.pos.x, w.z - c.pos.z) > 25) { c.water = 0; this.fly(c, w, 60, dt, 25); } else { c.vel.set(0, 0, 0); c.pos.y = Math.max(w.y + 22, c.pos.y - dt * 15); if (c.pos.y < w.y + 23) { c.water += dt / 4; if (Math.random() < dt * 14) g.fx.trail(new THREE.Vector3(c.pos.x, w.y + 1, c.pos.z), 3, 'steam'); } } break; }
        const top = Math.max(...f.spots.map(p => p.y)); const over = f.pos.clone(); if (this.fly(c, over, top + 45, dt, 14)) { c.vel.set(0, 0, 0); this.waterDrop(c.pos.clone().setY(c.pos.y - 20), f); c.water = 0; this.stats.drops++; } break; }
      case 'drop': { const L = c.line!; const dir = L.b.clone().sub(L.a).setY(0).normalize();
        if (L.phase === 0) { const ap = L.a.clone().addScaledVector(dir, -900); if (this.fly(c, ap, 260, dt, 160)) L.phase = 1; }
        else if (L.phase === 1) { this.fly(c, L.b.clone().addScaledVector(dir, 600), 70, dt, 10); const along = c.pos.clone().sub(L.a).dot(dir); if (along > 0 && along < L.a.distanceTo(L.b)) this.retardant(c, dt); if (along > L.a.distanceTo(L.b) + 200) { L.phase = 2; this.stats.drops++; } }
        else { c.line = undefined; c.state = 'rtb'; } break; }
      case 'medevac': { const inc = c.inc!; if (c.cargo === 0) { const p = inc.pos.clone(); p.y = g.city.heightAt(p.x, p.z) + 0.5;
          if (this.land(c, p, dt)) { c.t += 0; if (!c.point) c.point = new THREE.Vector3(c.t, 0, 0); if (c.t - c.point.x > 8) { const n = Math.max(g.peds.evacuate(p, 140, 6), Math.min(inc.casualties, 4)); inc.casualties = Math.max(0, inc.casualties - n); if (inc.casualties <= 0) inc.done = true; c.cargo = Math.max(1, n); c.point = undefined; } } }
        else { const h = g.infra.byKind('hospital').filter(h => g.infra.online(h)).sort((a, b) => a.pos.distanceTo(c.pos) - b.pos.distanceTo(c.pos))[0]; if (!h) { c.state = 'rtb'; break; } const pad = new THREE.Vector3(h.pos.x, h.h + 0.8, h.pos.z - h.d * 0.12);
          if (this.land(c, pad, dt)) { h.occupied = Math.min(h.beds ?? 0, (h.occupied ?? 0) + c.cargo); g.emergency.stats.transported += c.cargo; this.stats.airlifted += c.cargo; g.ui.toast(`🚁 Air ambulance delivered ${c.cargo} patients to ${h.name}`, 'good'); c.cargo = 0; c.pad = pad; c.state = 'idle'; c.inc = undefined; } } break; }
      case 'orbit': { const p = c.point ?? c.pad; c.yaw += 0; const a = c.t * 0.25; this.fly(c, p.clone().add(new THREE.Vector3(Math.cos(a) * 230, 0, Math.sin(a) * 230)), 170, dt, 5); break; }
      case 'attack': { const tg = c.tgtG; const p = tg?.alive ? tg.pos : c.point; if (!p) { c.state = 'rtb'; break; }
        const dir = c.pos.clone().sub(p).setY(0).normalize(); const stand = p.clone().addScaledVector(dir, 1000); this.fly(c, stand, 130, dt, 60);
        if (c.pos.distanceTo(p) < 1350 && c.cool <= 0 && c.ammo > 0) { c.cool = 3.5; c.ammo -= 2; for (let k = 0; k < 2; k++) this.launch('rocket', c.pos.clone().add(new THREE.Vector3(k ? 2 : -2, -1, 0)), { g: tg?.alive ? tg : undefined, p: p.clone() }, (hp) => { g.fx.explosion(hp, 9, 'ground', hp.y < 4, true); g.ground.blast(hp, 12, 230, 'friend'); g.city.blast(hp, 10, 50); });
          for (let k = 0; k < 6; k++) g.fx.tracer(c.pos.clone().setY(c.pos.y - 1.5), p.clone().sub(c.pos).normalize().add(new THREE.Vector3(rand(-0.01, 0.01), rand(-0.01, 0.01), rand(-0.01, 0.01))).normalize(), 900);
          if (tg?.alive && Math.random() < 0.35) g.ground.damage(tg, 25); }
        if (c.ammo <= 0) c.state = 'rtb'; if (!tg?.alive && !c.point) c.state = 'rtb'; break; }
      case 'cap': { const t = c.tgtT?.alive ? c.tgtT : undefined; const cen = c.point ?? new THREE.Vector3(0, 0, 0);
        if (!t) { const a = c.t * 0.08; this.fly(c, cen.clone().add(new THREE.Vector3(Math.cos(a) * 2600, 0, Math.sin(a) * 2600)), s.alt, dt, 100); break; }
        this.fly(c, t.pos, Math.max(300, t.pos.y + 150), dt, 50);
        if (c.pos.distanceTo(t.pos) < 5000 && c.cool <= 0 && c.ammo > 0) { c.cool = 5; c.ammo--; this.launch('aam', c.pos.clone(), { t }, () => { if (t.alive && Math.random() < 0.85) { g.threats.kill(t, 'Fighter jet'); this.stats.kills++; } }); g.audio.launch(c.pos, 'shorad'); }
        if (c.ammo <= 0) c.state = 'rtb'; break; }
      case 'retire': c.state = 'rtb'; break;
    }
  }
  private waterSource(from: THREE.Vector3): THREE.Vector3 {
    const g = this.game; const c = g.city;
    if (c.riverRow >= 0) { const z = (c.riverRow - c.biome.N / 2) * c.P + c.P / 2; return new THREE.Vector3(clamp(from.x, -c.half * 2, c.half * 2), 0.4, z); }
    if (isFinite(c.seaZ)) return new THREE.Vector3(clamp(from.x, -c.half, c.half), 0.4, c.seaZ + 120);
    const wp = g.infra.byKind('water')[0]; return wp ? wp.pos.clone().setY(4) : new THREE.Vector3(0, 0.4, c.half + 600);
  }
  private waterDrop(p: THREE.Vector3, f: Fire) {
    const g = this.game;
    for (let k = 0; k < g.fx.qN(70); k++) g.fx.smoke.emit({ x: p.x + rand(-4, 4), y: p.y, z: p.z + rand(-4, 4), vx: rand(-3, 3), vy: rand(-8, -2), vz: rand(-3, 3), life: rand(1.5, 2.6), size0: 2.5, size1: 9, r: 0.85, g: 0.92, b: 1, a: 0.7, a1: 0, grav: 1, drag: 0.3, wind: 0.1, fadeIn: 0 });
    for (const o of g.fx.fires) if (o.pos.distanceTo(f.pos) < 40 + f.radius) { o.intensity -= o.gas ? 0.12 : 0.38; for (let k = 0; k < 4; k++) g.fx.trail(o.pos, o.radius * 0.5, 'steam'); }
    g.audio.explosion(p, 4, 'air');
  }
  private retardant(c: Craft, dt: number) {
    const g = this.game; const p = c.pos;
    for (let k = 0; k < g.fx.qN(10); k++) g.fx.smoke.emit({ x: p.x + rand(-3, 3), y: p.y - 3, z: p.z + rand(-3, 3), vx: c.vel.x * 0.6 + rand(-2, 2), vy: rand(-6, -2), vz: c.vel.z * 0.6 + rand(-2, 2), life: rand(2.5, 4), size0: 4, size1: 14, r: 0.85, g: 0.22, b: 0.18, a: 0.75, a1: 0, grav: 0.8, drag: 0.6, fadeIn: 0 });
    for (const f of g.fx.fires) { const d = Math.hypot(f.pos.x - p.x, f.pos.z - p.z); if (d < 55) f.intensity -= dt * (f.gas ? 0.35 : 1.3); }
  }

  // ------------------------------------------------------------------ MUNITIONS
  launch(kind: 'aam' | 'rocket', from: THREE.Vector3, tgt: { t?: Threat; g?: GUnit; p?: THREE.Vector3 }, hit: (p: THREE.Vector3) => void) {
    const to = tgt.t?.pos ?? tgt.g?.pos ?? tgt.p!; const speed = kind === 'aam' ? 750 : 320;
    this.projs.push({ pos: from.clone(), vel: to.clone().sub(from).normalize().multiplyScalar(speed * 0.6), speed, kind, tgtT: tgt.t, tgtG: tgt.g, tgtP: tgt.p?.clone(), life: 12, hit });
    this.game.fx.flash(from, 300, 0xffc080, 0.12);
  }
  private updateProjectiles(dt: number) {
    const g = this.game;
    for (let i = this.projs.length - 1; i >= 0; i--) { const p = this.projs[i]; p.life -= dt;
      const to = p.tgtT?.alive ? p.tgtT.pos : p.tgtG?.alive ? p.tgtG.pos.clone().setY(1.5) : p.tgtP; if (!to) { this.projs.splice(i, 1); continue; }
      const want = to.clone().sub(p.pos); const d = want.length(); p.vel.lerp(want.normalize().multiplyScalar(p.speed), Math.min(1, dt * (p.kind === 'aam' ? 4 : 2.5)));
      p.pos.addScaledVector(p.vel, dt); if (Math.random() < dt * 60) g.fx.trail(p.pos, p.kind === 'aam' ? 0.7 : 0.5, 'rocket');
      if (d < (p.kind === 'aam' ? 15 : 6) || p.life <= 0 || p.pos.y < g.city.heightAt(p.pos.x, p.pos.z)) { if (p.kind === 'aam') g.fx.airburst(p.pos, 5); p.hit(p.pos.clone()); this.projs.splice(i, 1); } }
  }
  /** Ground fire / explosions can damage low-flying aircraft. */
  damageAt(pos: THREE.Vector3, r: number, power: number) { for (const c of this.crafts) { if (!c.alive || c.state === 'idle') continue; const d = c.pos.distanceTo(pos); if (d > r) continue; c.hp -= power * (1 - d / r); if (c.hp <= 0) this.shotDown(c); } }
  hitCraft(c: Craft, dmg: number) { c.hp -= dmg; this.game.fx.sparks(c.pos, 6, 8); if (c.hp <= 0) this.shotDown(c); }
  private shotDown(c: Craft) { const g = this.game; c.alive = false; g.fx.airburst(c.pos, 10); const p = c.pos.clone(); p.y = g.city.heightAt(p.x, p.z); g.after(Math.max(0.5, c.pos.y / 60), () => { g.fx.explosion(p, 12, 'concrete', true, true); g.fx.addFire(p.clone().setY(p.y + 1), 0.8, 8); }); g.scene.remove(c.model.root, c.beacon); g.ui.toast(`☠ ${AIR_LABEL[c.kind].slice(2)} shot down`, 'alert'); }
  get airborneTargets() { return this.crafts.filter(c => c.alive && c.state !== 'idle' && c.state !== 'reload' && (c.kind === 'gunship' || c.kind === 'fighter' || c.kind === 'policeheli')); }
}
