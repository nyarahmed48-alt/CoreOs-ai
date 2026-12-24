import * as THREE from 'three';
import { std } from '../core/materials';
import type { Game } from '../core/game';
import { pedestrianGeometry } from '../models/models';
import { rand } from '../core/rng';
import type { Building } from '../world/city';

interface Ped { rect: number; s: number; speed: number; dir: 1 | -1; state: 'walk' | 'toShelter' | 'sheltered' | 'flee' | 'down' | 'evac' | 'gone'; x: number; z: number; tx: number; tz: number; b?: Building; delay: number; yaw: number; phase: number }

/** Pedestrian crowd: sidewalk walking, shelter-seeking on sirens, flight from impacts, casualties (no gore). */
export class Pedestrians {
  peds: Ped[] = []; mesh: THREE.InstancedMesh; stats = { casualties: 0, sheltered: 0, peakSheltered: 0, exposedAtAlert: 0 };
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private p = new THREE.Vector3(); private s = new THREE.Vector3(1, 1, 1); private c = new THREE.Color();
  constructor(private game: Game) {
    const n = game.profile.pedestrians;
    this.mesh = new THREE.InstancedMesh(pedestrianGeometry(), std({ roughness: 0.8 }), n); this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    const pal = [0x2b3a55, 0x7a1f1f, 0xd8d0c0, 0x3d5a3d, 0x111111, 0x8a6a3a, 0x5a5f66, 0xb04a7a, 0x2f6f8f, 0xe0b040];
    for (let i = 0; i < n; i++) { this.mesh.setColorAt(i, this.c.setHex(pal[i % pal.length])); this.peds.push({ rect: 0, s: 0, speed: rand(1.1, 1.6), dir: Math.random() < 0.5 ? 1 : -1, state: 'walk', x: 0, z: 0, tx: 0, tz: 0, delay: 0, yaw: 0, phase: rand(0, 6) }); }
    game.scene.add(this.mesh);
  }
  init() { const R = this.game.city.walkRects; for (const p of this.peds) { p.rect = Math.floor(Math.random() * R.length); p.s = Math.random(); this.perimeter(p); p.x = p.tx; p.z = p.tz; } }
  private perimeter(p: Ped) {
    const r = this.game.city.walkRects[p.rect]; const w = r.x1 - r.x0, d = r.z1 - r.z0; const per = 2 * (w + d); let u = ((p.s % 1) + 1) % 1 * per;
    if (u < w) { p.tx = r.x0 + u; p.tz = r.z0; return; } u -= w; if (u < d) { p.tx = r.x1; p.tz = r.z0 + u; return; } u -= d; if (u < w) { p.tx = r.x1 - u; p.tz = r.z1; return; } u -= w; p.tx = r.x0; p.tz = r.z1 - u;
  }
  alert() { // sirens: everyone outside heads for the nearest intact building
    this.stats.exposedAtAlert = this.peds.filter(p => p.state === 'walk').length;
    for (const p of this.peds) { if (p.state !== 'walk' && p.state !== 'flee') continue; const near = this.game.city.buildingsNear(p.x, p.z, 70).filter(b => b.state < 2);
      if (!near.length) { p.state = 'flee'; continue; } const b = near[Math.floor(Math.random() * near.length)]; p.b = b; p.state = 'toShelter'; p.delay = rand(0, 4); p.speed = rand(2.6, 4.2);
      p.tx = Math.max(b.def.x - b.def.w / 2, Math.min(b.def.x + b.def.w / 2, p.x)); p.tz = Math.max(b.def.z - b.def.d / 2, Math.min(b.def.z + b.def.d / 2, p.z)); }
  }
  allClear() { for (const p of this.peds) if (p.state === 'sheltered' || p.state === 'toShelter') { p.state = 'walk'; p.delay = rand(2, 20); p.speed = rand(1.1, 1.6); if (p.b) p.b.sheltered = Math.max(0, p.b.sheltered - 1); p.b = undefined; } }

  update(dt: number) {
    let sheltered = 0; const t = this.game.time;
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i]; if (p.delay > 0) { p.delay -= dt; if (p.state !== 'walk') { this.write(i, p, t); continue; } }
      switch (p.state) {
        case 'walk': { const r = this.game.city.walkRects[p.rect]; const per = 2 * (r.x1 - r.x0 + r.z1 - r.z0); p.s += p.dir * p.speed * dt / per; this.perimeter(p); p.x += (p.tx - p.x) * Math.min(1, dt * 5); p.z += (p.tz - p.z) * Math.min(1, dt * 5); break; }
        case 'toShelter': case 'flee': case 'evac': {
          const dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz);
          if (d < 1) { if (p.state === 'toShelter' && p.b && p.b.state < 3) { p.state = 'sheltered'; p.b.sheltered++; } else { p.state = 'walk'; p.speed = rand(1.1, 1.6); } break; }
          const sp = Math.min(d, p.speed * dt); p.x += dx / d * sp; p.z += dz / d * sp; break;
        }
        case 'sheltered': sheltered++; if (p.b && p.b.state >= 3) { p.state = 'down'; this.stats.casualties++; this.game.events.emit('casualties', new THREE.Vector3(p.x, 0, p.z), 1, true); } break;
      }
      this.write(i, p, t);
    }
    this.stats.sheltered = sheltered; this.stats.peakSheltered = Math.max(this.stats.peakSheltered, sheltered);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  private write(i: number, p: Ped, t: number) {
    if (p.state === 'sheltered' || p.state === 'gone') { this.m.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, this.m); return; }
    const moving = p.state !== 'down';
    const wy = Math.atan2(p.tx - p.x, p.tz - p.z); if (moving && Math.hypot(p.tx - p.x, p.tz - p.z) > 0.05) p.yaw = wy;
    const bob = moving ? Math.abs(Math.sin(t * p.speed * 4 + p.phase)) * 0.06 : 0;
    this.e.set(p.state === 'down' ? Math.PI / 2 : 0, p.yaw, 0); this.q.setFromEuler(this.e);
    this.m.compose(this.p.set(p.x, 0.3 + bob + (p.state === 'down' ? 0.2 : 0), p.z), this.q, this.s); this.mesh.setMatrixAt(i, this.m);
  }
  blast(pos: THREE.Vector3, r: number) {
    if (pos.y > 60) return; let n = 0;
    for (const p of this.peds) { if (p.state === 'sheltered' || p.state === 'down') continue; const d = Math.hypot(p.x - pos.x, p.z - pos.z);
      if (d < r * 0.45) { p.state = 'down'; n++; this.stats.casualties++; }
      else if (d < r * 3) { p.state = 'flee'; p.speed = rand(3.5, 5.5); const a = Math.atan2(p.z - pos.z, p.x - pos.x); p.tx = p.x + Math.cos(a) * r * 2; p.tz = p.z + Math.sin(a) * r * 2; } }
    if (n) this.game.events.emit('casualties', pos.clone(), n, false);
  }
  /** Paramedics transport casualties; they disappear from the scene. */
  evacuate(pos: THREE.Vector3, r: number, max: number) { let n = 0; for (let i = 0; i < this.peds.length && n < max; i++) { const p = this.peds[i]; if (p.state === 'down' && Math.hypot(p.x - pos.x, p.z - pos.z) < r) { p.state = 'gone'; p.b = undefined; n++; } } return n; }
}
