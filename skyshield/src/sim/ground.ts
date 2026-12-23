import * as THREE from 'three';
import type { Game } from '../core/game';
import { armor, Model, ArmorKind } from '../models/models';
import { rand, clamp } from '../core/rng';

export interface GUnit {
  id: number; side: 'enemy' | 'friend'; kind: ArmorKind; model: Model; pos: THREE.Vector3; yaw: number; hp: number; maxHp: number; alive: boolean;
  path: THREE.Vector3[]; pi: number; speed: number; column: number; idx: number; reload: number; aim?: THREE.Vector3; hold: boolean; beacon: THREE.Sprite; label: string; replan: number;
}
const SPEC: Record<ArmorKind, { hp: number; speed: number; range: number; reload: number; dmg: number; name: string }> = {
  tank: { hp: 700, speed: 14, range: 1500, reload: 4.5, dmg: 320, name: 'Main battle tank' },
  ifv: { hp: 380, speed: 17, range: 1100, reload: 0.3, dmg: 16, name: 'Infantry fighting vehicle' },
  truck: { hp: 140, speed: 16, range: 0, reload: 99, dmg: 0, name: 'Troop truck' },
  spg: { hp: 240, speed: 12, range: 7500, reload: 10, dmg: 0, name: 'Rocket artillery' },
};
let bt: THREE.Texture | undefined;
const tex = () => bt ?? (bt = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!; const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(0.35, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); x.strokeStyle = '#fff'; x.lineWidth = 4; x.strokeRect(16, 16, 32, 32); return new THREE.CanvasTexture(c); })());

/** Ground war: enemy armoured columns advancing along the highways, and the city's own army units. */
export class GroundForces {
  units: GUnit[] = []; private nextId = 1; private column = 0; private thinkT = 0; stats = { enemyDestroyed: 0, friendLost: 0 };
  constructor(private game: Game) {}
  get enemyAlive() { return this.units.filter(u => u.side === 'enemy' && u.alive).length; }

  build() { const a = this.game.settings.army; this.setArmy('tank', a.tank, false); this.setArmy('ifv', a.ifv, false); }
  private make(side: 'enemy' | 'friend', kind: ArmorKind, pos: THREE.Vector3, column: number, idx: number): GUnit {
    const g = this.game; const model = armor(kind, side === 'enemy'); model.root.position.copy(pos); g.scene.add(model.root); const s = SPEC[kind];
    const beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex(), color: side === 'enemy' ? 0xff3020 : 0x40ff70, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true })); beacon.renderOrder = 19; g.scene.add(beacon);
    const u: GUnit = { id: this.nextId++, side, kind, model, pos: pos.clone(), yaw: 0, hp: s.hp, maxHp: s.hp, alive: true, path: [], pi: 0, speed: s.speed, column, idx, reload: rand(0, s.reload), hold: false, beacon, label: `${side === 'enemy' ? 'HOSTILE' : 'FRIENDLY'} ${kind.toUpperCase()}-${String(this.nextId - 1).padStart(2, '0')}`, replan: 0 };
    this.units.push(u); return u;
  }
  /** Friendly army size at the base (motor pool next to the airbase). */
  setArmy(kind: 'tank' | 'ifv', n: number, announce = true) {
    const mine = this.units.filter(u => u.side === 'friend' && u.kind === kind && u.alive); const ab = this.game.city.airbase;
    for (let i = mine.length; i < n; i++) { const k = this.units.filter(u => u.side === 'friend').length; const u = this.make('friend', kind, new THREE.Vector3(ab.x - 60 + (k % 6) * 14, 0, ab.z + 200 + Math.floor(k / 6) * 16), -1, k); u.hold = true; }
    for (const u of mine.slice(n)) this.removeUnit(u);
    if (announce) this.game.ui.toast(`🪖 Army ${kind === 'tank' ? 'tanks' : 'IFVs'}: ${n}`, 'info');
  }
  private removeUnit(u: GUnit) { this.game.scene.remove(u.model.root, u.beacon); this.units = this.units.filter(x => x !== u); }

  /** Enemy armoured column enters on an off-map highway and drives toward an objective in the city. */
  spawnColumn(size = 8): string {
    const g = this.game; const R = g.roads; const spurs = R.edges.filter(e => R.nodes[e.a].offmap !== R.nodes[e.b].offmap); if (!spurs.length) return 'No highway entry';
    const sp = spurs[Math.floor(Math.random() * spurs.length)]; const off = R.nodes[R.nodes[sp.a].offmap ? sp.a : sp.b], cityN = R.nodes[R.nodes[sp.a].offmap ? sp.b : sp.a];
    const objs = [...g.infra.list.filter(f => ['powerplant', 'substation', 'comms', 'water', 'hospital', 'police'].includes(f.kind))]; const obj = objs[Math.floor(Math.random() * objs.length)];
    const target = R.nearestNode(obj ? obj.pos.x : 0, obj ? obj.pos.z : 0); const nodes = R.path(cityN.id, target, true) ?? [cityN.id, target];
    const dir = new THREE.Vector3(cityN.x - off.x, 0, cityN.z - off.z).normalize(); const right = new THREE.Vector3(-dir.z, 0, dir.x);
    const col = this.column++; const mix: ArmorKind[] = ['tank', 'ifv', 'tank', 'truck', 'ifv', 'spg', 'truck', 'ifv', 'tank', 'spg', 'ifv', 'truck', 'tank', 'ifv', 'spg', 'truck'];
    const startD = 1800; // well out on the spur so the column is seen arriving
    for (let i = 0; i < size; i++) { const p = new THREE.Vector3(cityN.x, 0, cityN.z).addScaledVector(dir, -startD - i * 30).addScaledVector(right, 3);
      const u = this.make('enemy', mix[i % mix.length], p, col, i); u.yaw = Math.atan2(dir.x, dir.z);
      u.path = [new THREE.Vector3(cityN.x, 0, cityN.z), ...nodes.slice(1).map(n => new THREE.Vector3(R.nodes[n].x, 0, R.nodes[n].z))]; }
    g.ui.toast(`⚠ ENEMY ARMOUR: ${size}-vehicle column on ${sp.name}, heading for ${obj?.name ?? 'the city centre'}`, 'alert'); g.audio.ui('alert');
    g.director.event(new THREE.Vector3(cityN.x, 0, cityN.z), 40, 'ARMOURED ASSAULT');
    if (g.waves.state !== 'ACTIVE') g.waves.start('SANDBOX');
    return `Column of ${size} on ${sp.name}`;
  }
  /** Player order: move the nearest friendly units to a map point and hold there. */
  dispatchTo(p: THREE.Vector3, n = 3): string {
    const f = this.units.filter(u => u.side === 'friend' && u.alive).sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p)).slice(0, n); if (!f.length) return 'No army units — raise the army size in DEFENCE';
    f.forEach((u, i) => { this.route(u, p.clone().add(new THREE.Vector3((i - 1) * 12, 0, 0))); u.hold = false; }); return `🪖 ${f.length} army units moving out`;
  }
  private route(u: GUnit, to: THREE.Vector3) { const R = this.game.roads; const a = R.nearestNode(u.pos.x, u.pos.z), b = R.nearestNode(to.x, to.z); const nodes = R.path(a, b, true) ?? [a, b]; u.path = [...nodes.map(n => new THREE.Vector3(R.nodes[n].x, 0, R.nodes[n].z)), to.clone().setY(0)]; u.pi = 0; }

  // ------------------------------------------------------------------ UPDATE
  update(dt: number) {
    const g = this.game; this.thinkT -= dt; const enemies = this.units.filter(u => u.side === 'enemy' && u.alive);
    if (this.thinkT <= 0) { this.thinkT = 2; // friendly army intercepts the nearest column
      for (const f of this.units) { if (f.side !== 'friend' || !f.alive) continue; if (!enemies.length || g.settings.npc === 'DISABLED') continue; if (!f.hold && f.pi < f.path.length && f.replan > 0) { f.replan -= 2; continue; }
        const e = enemies.sort((a, b) => a.pos.distanceTo(f.pos) - b.pos.distanceTo(f.pos))[0]; if (e.pos.distanceTo(f.pos) > SPEC[f.kind].range * 0.8) { this.route(f, e.pos.clone().addScaledVector(f.pos.clone().sub(e.pos).normalize(), SPEC[f.kind].range * 0.6)); f.hold = false; f.replan = 12; } } }
    for (const u of this.units) {
      if (!u.alive) { continue; } const s = SPEC[u.kind];
      const foe = this.pickTarget(u);
      const engaging = !!foe && foe.d < s.range;
      // movement (stop to fire for tanks/artillery; IFVs fire on the move)
      if (!(engaging && (u.kind === 'tank' || u.kind === 'spg')) && u.pi < u.path.length) this.drive(u, dt);
      if (u.side === 'enemy' && Math.random() < dt * 2) { g.traffic.crush(u.pos, 5); const { edge, dist } = g.roads.nearestEdge(u.pos.x, u.pos.z); if (dist < edge.width && g.emergency.closures.has(edge.id)) g.emergency.smash(edge, u.pos); }
      // weapons
      u.reload -= dt; const turret = u.model.yaw;
      if (foe && turret) { const want = Math.atan2(foe.p.x - u.pos.x, foe.p.z - u.pos.z) - u.yaw; let d = want - turret.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); turret.rotation.y += clamp(d, -dt * 1.5, dt * 1.5); }
      if (engaging && u.reload <= 0) { u.reload = s.reload * rand(0.9, 1.15); this.fire(u, foe!); }
      // pose + beacon
      u.model.root.position.copy(u.pos); u.model.root.rotation.y = u.yaw;
      const cd = g.camera.position.distanceTo(u.pos); u.beacon.visible = cd > 140; if (u.beacon.visible) { u.beacon.position.copy(u.pos).setY(8); u.beacon.scale.setScalar(Math.min(cd * 0.016, 140)); }
      if (u.side === 'enemy' && Math.random() < dt * 3) g.fx.smokePuff(u.pos.clone().setY(2), 1.5, 0.35, 2, 1);
    }
  }
  private drive(u: GUnit, dt: number) {
    const tgt = u.path[u.pi]; const d = tgt.clone().sub(u.pos); d.y = 0; const dist = d.length(); if (dist < 4) { u.pi++; if (u.pi >= u.path.length) u.hold = true; return; }
    // keep column spacing
    const ahead = this.units.find(o => o.alive && o.side === u.side && o.column === u.column && u.column >= 0 && o.idx === u.idx - 1);
    if (ahead && ahead.pos.distanceTo(u.pos) < 24 && ahead.pi <= u.pi + 1) return;
    const want = Math.atan2(d.x, d.z); let dy = want - u.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); u.yaw += clamp(dy, -dt * 1.8, dt * 1.8);
    const sp = Math.min(u.speed, dist * 1.5) * dt * (Math.abs(dy) > 1 ? 0.4 : 1); u.pos.x += Math.sin(u.yaw) * sp; u.pos.z += Math.cos(u.yaw) * sp;
    const right = new THREE.Vector3(-Math.cos(u.yaw), 0, Math.sin(u.yaw)); u.model.root.position.copy(u.pos).addScaledVector(right, 3);
  }
  private pickTarget(u: GUnit): { p: THREE.Vector3; d: number; kind: string; ref?: unknown } | undefined {
    const g = this.game; const s = SPEC[u.kind]; if (s.range === 0) return; let best: { p: THREE.Vector3; d: number; kind: string; ref?: unknown } | undefined; let bestScore = Infinity;
    const consider = (p: THREE.Vector3, kind: string, w: number, ref?: unknown) => { const d = p.distanceTo(u.pos); if (d > s.range) return; const score = d / w; if (score < bestScore) { bestScore = score; best = { p, d, kind, ref }; } };
    for (const o of this.units) if (o.alive && o.side !== u.side) consider(o.pos.clone().setY(1.5), 'unit', 3, o);
    if (u.side === 'enemy') {
      if (u.kind === 'ifv') for (const c of g.air.airborneTargets) if (c.pos.y < 600 && c.pos.distanceTo(u.pos) < 800) consider(c.pos, 'air', 2, c);
      if (!best) for (const b of [...g.defense.batteries, ...g.defense.radars]) if (b.alive) consider(b.pos, 'defense', 1.5, b);
      if (!best && (u.hold || u.kind === 'spg')) { for (const f of g.infra.list) if (f.hp > 0) consider(f.pos.clone().setY(Math.min(8, f.h)), 'facility', 1, f); }
      if (!best && u.hold) { const bs = g.city.buildingsNear(u.pos.x, u.pos.z, Math.min(s.range, 500)).filter(b => b.state < 3); const b = bs[Math.floor(Math.random() * bs.length)]; if (b) best = { p: new THREE.Vector3(b.def.x, Math.min(b.def.h * 0.5, 20), b.def.z), d: 1, kind: 'building' }; }
    }
    return best;
  }
  private fire(u: GUnit, t: { p: THREE.Vector3; d: number; kind: string; ref?: unknown }) {
    const g = this.game; const muzzle = u.pos.clone().setY(2.6); const dir = t.p.clone().sub(muzzle).normalize();
    if (u.kind === 'spg') { // rocket artillery salvo: real incoming rockets the air defence can intercept
      for (let k = 0; k < 3; k++) g.after(k * 0.6, () => { if (!u.alive) return; g.threats.launchFrom('rocket', u.pos.clone().setY(3), t.p.clone().add(new THREE.Vector3(rand(-30, 30), 0, rand(-30, 30))), u.side === 'friend'); g.fx.flash(u.pos.clone().setY(3), 800, 0xffb060, 0.2); });
      g.audio.launch(u.pos, 'shorad'); return; }
    if (u.kind === 'tank') {
      g.fx.flash(muzzle.clone().addScaledVector(dir, 5), 1200, 0xffc080, 0.12); g.fx.smokePuff(muzzle.clone().addScaledVector(dir, 6), 3, 0.6, 3, 1); g.fx.tracer(muzzle.clone().addScaledVector(dir, 6), dir, 1600);
      g.audio.explosion(muzzle, 6, 'ground');
      g.after(t.d / 1600, () => this.impact(t, 9, SPEC.tank.dmg, u.side)); return; }
    // IFV autocannon burst
    for (let k = 0; k < 4; k++) g.fx.tracer(muzzle, dir.clone().add(new THREE.Vector3(rand(-0.01, 0.01), rand(-0.01, 0.01), rand(-0.01, 0.01))).normalize(), 1200);
    g.audio.ciws(10000 + u.id, muzzle, true);
    g.after(t.d / 1200, () => { if (Math.random() < 0.7) { g.fx.sparks(t.p, 8, 8); this.impact(t, 3, SPEC.ifv.dmg * 3, u.side, true); } });
  }
  private impact(t: { p: THREE.Vector3; kind: string; ref?: unknown }, r: number, dmg: number, side: 'enemy' | 'friend', small = false) {
    const g = this.game; const p = t.kind === 'unit' && (t.ref as GUnit).alive ? (t.ref as GUnit).pos.clone().setY(1.5) : t.p;
    if (!small) g.fx.explosion(p, r, t.kind === 'building' ? 'concrete' : 'ground', p.y < 4, true);
    if (t.kind === 'unit') this.damage(t.ref as GUnit, dmg);
    else if (t.kind === 'air') { if (Math.random() < 0.45) g.air.hitCraft(t.ref as never, 14); }
    else if (!small || t.kind !== 'building') { this.blast(p, r * 1.4, dmg * 0.4, side); g.defense.blast(p, r, dmg); g.infra.blast(p, r, dmg); g.city.blast(p, r * 1.5, dmg * 0.6); g.peds.blast(p, r * 2); }
  }
  damage(u: GUnit, dmg: number) {
    if (!u.alive) return; u.hp -= dmg; if (u.hp > 0) return; const g = this.game; u.alive = false; g.scene.remove(u.beacon);
    g.fx.explosion(u.pos.clone().setY(1.5), u.kind === 'tank' ? 16 : 11, 'ground', true, true); g.fx.addFire(u.pos.clone().setY(1.5), 0.9, 5);
    u.model.root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && (m.material as THREE.MeshStandardMaterial).color) { const c = (m.material as THREE.MeshStandardMaterial).clone(); c.color.multiplyScalar(0.18); m.material = c; } });
    if (u.model.yaw && u.kind === 'tank') { u.model.yaw.position.y += 1.4; u.model.yaw.rotation.set(rand(-0.6, 0.6), rand(0, 6), rand(-0.6, 0.6)); } // turret blown off
    if (u.side === 'enemy') { this.stats.enemyDestroyed++; g.ui.toast(`✔ ${u.label} destroyed`, 'good'); } else { this.stats.friendLost++; g.ui.toast(`☠ ${u.label} lost`, 'alert'); }
  }
  /** Explosions (incoming weapons, airstrikes, drones) damage vehicles in the radius. side = whose weapon (friendly fire is ignored). */
  blast(p: THREE.Vector3, r: number, power: number, side?: 'enemy' | 'friend') { for (const u of this.units) { if (!u.alive || u.side === side) continue; const d = u.pos.distanceTo(p); if (d < r) this.damage(u, power * (1 - d / r)); } }
  clearWrecks() { for (const u of [...this.units]) if (!u.alive) this.removeUnit(u); for (const u of this.units) if (u.side === 'friend') u.hold = true; }
}
