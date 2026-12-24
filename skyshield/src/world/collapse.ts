import * as THREE from 'three';
import { std } from '../core/materials';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Game } from '../core/game';
import type { Building } from './city';
import { facadeMaterial, facadeUV } from './buildings';
import { rand, clamp } from '../core/rng';

/**
 * Fracture-based progressive collapse.
 * The building is cut into jagged storey×column chunks that keep their facade. Failure starts at the storey that was hit:
 * the section above loses support, leans and falls; each lower storey only gives way when the falling mass crushes into it
 * (which also slows the fall), chunks tumble, crumble on hard landings and pile into a heap; jagged stumps can stay standing.
 */
interface Chunk { mesh: THREE.Mesh; vel: THREE.Vector3; spin: THREE.Vector3; layer: number; state: 0 | 1 | 2; hw: number; hh: number; hd: number; stump: boolean } // 0 static, 1 falling, 2 settled

let slabCache: THREE.MeshStandardMaterial | undefined; const slabMat = () => slabCache ??= std({ color: 0x6d6963, roughness: 1, vertexColors: true });
const tmpBox = new THREE.Box3();

export class Collapse {
  chunks: Chunk[] = []; done = false; t = 0;
  private layers: number; private next: number; private layerH: number; private pile: Float32Array; private pileN: number; private pileCell = 2.5; private pileOrigin: THREE.Vector2;
  private group = new THREE.Group(); private dustT = 0; private gap = 0;
  constructor(private game: Game, public b: Building, hitY: number) {
    const d = b.def; const prof = game.profile; const maxChunks = prof.debris >= 1000 ? 64 : prof.debris >= 600 ? 44 : 32;
    let ny = clamp(Math.round(d.h / 9), 1, 12); let nx = d.w > 26 ? 3 : d.w > 10 ? 2 : 1; let nz = d.d > 26 ? 3 : d.d > 10 ? 2 : 1;
    while (nx * nz * ny > maxChunks) { if (nx > 2 || nz > 2) { nx = Math.min(nx, 2); nz = Math.min(nz, 2); } else ny = Math.max(1, ny - 1); if (nx * nz * ny <= maxChunks || ny === 1) break; }
    this.layers = ny; this.layerH = d.h / ny;
    const failLayer = clamp(Math.floor(hitY / this.layerH), 0, ny - 1);
    this.next = failLayer - 1;
    // pile height grid covering the footprint plus a spill margin
    const span = Math.max(d.w, d.d) + Math.min(60, d.h * 0.6); this.pileN = Math.ceil(span / this.pileCell); this.pile = new Float32Array(this.pileN * this.pileN);
    this.pileOrigin = new THREE.Vector2(d.x - span / 2, d.z - span / 2);
    const uvs = facadeUV(d.style); const fmat = facadeMaterial(d.style); const tilt = new THREE.Vector3(Math.cos(rand(0, 6.28)), 0, Math.sin(rand(0, 6.28))).normalize();
    const cw = d.w / nx, cd = d.d / nz;
    for (let ly = 0; ly < ny; ly++) for (let ix = 0; ix < nx; ix++) for (let iz = 0; iz < nz; iz++) {
      const cx = d.x - d.w / 2 + cw * (ix + 0.5), cz = d.z - d.d / 2 + cd * (iz + 0.5), cy = this.layerH * (ly + 0.5);
      const geo = this.chunkGeometry(cw * 0.985, this.layerH * 0.985, cd * 0.985, cx, cy, cz, uvs, d.district, ly === 0);
      const mesh = new THREE.Mesh(geo, [fmat, slabMat()]); mesh.position.set(cx, cy, cz); mesh.castShadow = true; mesh.receiveShadow = true; this.group.add(mesh);
      const edge = ix === 0 || iz === 0 || ix === nx - 1 || iz === nz - 1;
      const stump = ly === 0 && edge && Math.random() < 0.35 && ny > 1;
      const c: Chunk = { mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3(), layer: ly, state: 0, hw: cw / 2, hh: this.layerH / 2, hd: cd / 2, stump };
      this.chunks.push(c);
      if (stump) this.raisePile(cx, cz, cw, cd, this.layerH * rand(0.6, 1));
      // the section above the failure loses support: it leans (taller = further) and starts to fall
      if (ly >= failLayer) {
        const above = ly - failLayer;
        c.state = 1;
        c.vel.copy(tilt).multiplyScalar(rand(0.4, 1.2) + above * 0.35).add(new THREE.Vector3(rand(-0.4, 0.4), -0.5, rand(-0.4, 0.4)));
        c.spin.set(tilt.z * (0.08 + above * 0.03), rand(-0.05, 0.05), -tilt.x * (0.08 + above * 0.03));
        if (ly === failLayer) { c.vel.add(new THREE.Vector3(rand(-4, 4), rand(-1, 2), rand(-4, 4))); c.spin.add(new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1))); }
      }
    }
    game.scene.add(this.group);
    const failY = this.layerH * failLayer;
    game.fx.debrisBurst(new THREE.Vector3(d.x, failY + this.layerH * 0.5, d.z), 30, 14, 'concrete', 1.2);
    game.fx.glass(new THREE.Vector3(d.x, failY + this.layerH * 0.5, d.z), 60);
    game.fx.dustCloud(new THREE.Vector3(d.x, failY, d.z), Math.max(d.w, d.d) * 0.8, 10);
    // heightfield: what is left standing is only the stumps until the heap forms
    game.city.stampHeight(d.x, d.z, d.w / 2, d.d / 2, failY, 'set');
  }

  /** Jagged box chunk with world-aligned facade UVs on the sides and raw concrete slab on top/bottom. */
  private chunkGeometry(w: number, h: number, dd: number, cx: number, cy: number, cz: number, uvs: { u: number; v: number }, district: number, base: boolean) {
    const g = new THREE.BoxGeometry(w, h, dd);
    const pos = g.attributes.position as THREE.BufferAttribute; const uv = g.attributes.uv as THREE.BufferAttribute; const nrm = g.attributes.normal as THREE.BufferAttribute;
    const jit = new Map<string, [number, number, number]>(); const J = Math.min(w, h, dd) * 0.16;
    const cols: number[] = [], dis: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); const key = `${Math.sign(x)}${Math.sign(y)}${Math.sign(z)}`;
      if (!jit.has(key)) jit.set(key, [rand(-J, J), base && y < 0 ? 0 : rand(-J, J) * 1.4, rand(-J, J)]); // broken, irregular corners
      const j = jit.get(key)!; pos.setXYZ(i, x + j[0], y + j[1], z + j[2]);
      const nx = nrm.getX(i), nz = nrm.getZ(i);
      if (Math.abs(nx) > 0.5) uv.setXY(i, (cz + z) * uvs.u, (cy + y) * uvs.v); else if (Math.abs(nz) > 0.5) uv.setXY(i, (cx + x) * uvs.u, (cy + y) * uvs.v); else uv.setXY(i, x * 0.2, z * 0.2);
      const s = rand(0.38, 0.72) * (y > 0 ? 1 : 0.8); cols.push(s, s * 0.97, s * 0.93); dis.push(district); // soot & dust
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.setAttribute('aDistrict', new THREE.Float32BufferAttribute(dis, 1)); g.computeVertexNormals();
    g.clearGroups(); for (let f = 0; f < 6; f++) g.addGroup(f * 6, 6, f === 2 || f === 3 ? 1 : 0); // +y/-y faces are the broken floor slabs
    return g;
  }

  private cell(x: number, z: number) { const i = Math.floor((x - this.pileOrigin.x) / this.pileCell), j = Math.floor((z - this.pileOrigin.y) / this.pileCell); if (i < 0 || j < 0 || i >= this.pileN || j >= this.pileN) return -1; return j * this.pileN + i; }
  private floorAt(x: number, z: number) { const k = this.cell(x, z); return k < 0 ? 0 : this.pile[k]; }
  private raisePile(x: number, z: number, w: number, d: number, add: number, set = false) {
    for (let px = x - w / 2; px <= x + w / 2; px += this.pileCell) for (let pz = z - d / 2; pz <= z + d / 2; pz += this.pileCell) { const k = this.cell(px, pz); if (k >= 0) this.pile[k] = set ? Math.max(this.pile[k], add) : this.pile[k] + add; }
  }

  update(dt: number) {
    if (this.done) return true; this.t += dt; const g = this.game; const d = this.b.def;
    // progressive pancake: the next storey down gives way when falling mass reaches it
    let lowest = Infinity;
    for (const c of this.chunks) if (c.state === 1 && Math.abs(c.mesh.position.x - d.x) < d.w / 2 + 2 && Math.abs(c.mesh.position.z - d.z) < d.d / 2 + 2) lowest = Math.min(lowest, c.mesh.position.y - c.hh);
    // a storey only fails once the mass above has crushed a few metres into it. Touching is not enough: storeys start out
    // touching, so that would drop the whole tower at once. The time limit covers a top that slides off to the side.
    this.gap += dt; const crush = Math.min(5, this.layerH * 0.3);
    if (this.next >= 0 && (lowest <= this.layerH * (this.next + 1) - crush || this.gap > 1.4)) {
      this.gap = 0; const ly = this.next--; const y = this.layerH * (ly + 0.5);
      for (const c of this.chunks) {
        if (c.state === 1) c.vel.y *= 0.55; // crushing a storey absorbs energy
        if (c.layer !== ly || c.state !== 0 || c.stump) continue;
        c.state = 1; const out = c.mesh.position.clone().sub(new THREE.Vector3(d.x, c.mesh.position.y, d.z)).normalize();
        c.vel.set(out.x * rand(1, 4.5), rand(-3, -0.5), out.z * rand(1, 4.5)); c.spin.set(rand(-0.9, 0.9), rand(-0.4, 0.4), rand(-0.9, 0.9));
      }
      g.fx.dustCloud(new THREE.Vector3(d.x, y, d.z), Math.max(d.w, d.d) * 1.1, 14); g.fx.dustCloud(new THREE.Vector3(d.x, 2, d.z), Math.max(d.w, d.d) * 1.6, 8); g.fx.debrisBurst(new THREE.Vector3(d.x, y, d.z), 10, 9, 'concrete');
      if (Math.random() < 0.5) g.fx.glass(new THREE.Vector3(d.x + rand(-d.w, d.w) * 0.5, y, d.z + rand(-d.d, d.d) * 0.5), 25);
    }
    // rigid chunk dynamics: gravity, tumbling, crumbling impacts, settling onto the growing heap
    let moving = 0;
    for (const c of this.chunks) {
      if (c.state !== 1) continue; moving++; const m = c.mesh;
      c.vel.y -= 9.81 * dt; c.vel.x *= Math.exp(-0.05 * dt); c.vel.z *= Math.exp(-0.05 * dt);
      m.position.addScaledVector(c.vel, dt); m.rotation.x += c.spin.x * dt; m.rotation.y += c.spin.y * dt; m.rotation.z += c.spin.z * dt;
      const rest = Math.min(c.hh, c.hw, c.hd) * 0.9; const floor = this.floorAt(m.position.x, m.position.z);
      if (m.position.y - rest <= floor) {
        const impact = -c.vel.y;
        if (impact > 5) { // hard landing: crumble, bounce a little, throw dust and fragments
          m.position.y = floor + rest; c.vel.y = impact * 0.18; c.vel.x *= 0.45; c.vel.z *= 0.45; c.spin.multiplyScalar(0.5).add(new THREE.Vector3(rand(-0.6, 0.6), 0, rand(-0.6, 0.6)));
          m.scale.multiplyScalar(0.94); m.scale.y *= 0.9;
          if (Math.random() < 0.6) g.fx.debrisBurst(m.position, Math.min(8, 2 + Math.floor(impact / 6)), impact * 0.25, 'concrete');
          if (Math.random() < 0.5) g.fx.dustCloud(m.position.clone().setY(floor + 1), Math.max(c.hw, c.hd) * 3, 2);
        } else { // come to rest, tipped over at a random angle
          c.state = 2; m.position.y = floor + rest * rand(0.7, 0.95); m.rotation.x += rand(-0.25, 0.25); m.rotation.z += rand(-0.25, 0.25);
          tmpBox.setFromObject(m); this.raisePile(m.position.x, m.position.z, c.hw * 1.6, c.hd * 1.6, (tmpBox.max.y - floor) * 0.6, false);
        }
      }
    }
    // dust keeps rolling off the heap while it is still moving
    this.dustT += dt; if (moving && this.dustT > 0.25) { this.dustT = 0; g.fx.dustCloud(new THREE.Vector3(d.x + rand(-d.w, d.w) * 0.6, 2, d.z + rand(-d.d, d.d) * 0.6), Math.max(d.w, d.d) * 1.3, 5); }
    if ((moving === 0 && this.next < 0) || this.t > 40) { this.finish(); return true; }
    return false;
  }

  /** Bake the settled heap into two static meshes (facade + slabs) and write the heap into the city height field. */
  private finish() {
    this.done = true; const sides: THREE.BufferGeometry[] = [], slabs: THREE.BufferGeometry[] = [];
    for (const c of this.chunks) {
      c.mesh.updateMatrixWorld(); const ni = c.mesh.geometry.toNonIndexed();
      for (const gr of c.mesh.geometry.groups) { const part = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(ni.attributes)) { const at = a as THREE.BufferAttribute; part.setAttribute(k, new THREE.BufferAttribute((at.array as Float32Array).slice(gr.start * at.itemSize, (gr.start + gr.count) * at.itemSize), at.itemSize)); }
        part.applyMatrix4(c.mesh.matrixWorld); (gr.materialIndex === 1 ? slabs : sides).push(part); }
      c.mesh.geometry.dispose();
    }
    this.game.scene.remove(this.group);
    const d = this.b.def; const fmat = facadeMaterial(d.style); const out = new THREE.Group();
    if (sides.length) { const m = new THREE.Mesh(mergeGeometries(sides)!, fmat); m.castShadow = m.receiveShadow = true; out.add(m); }
    if (slabs.length) { const m = new THREE.Mesh(mergeGeometries(slabs)!, slabMat()); m.castShadow = m.receiveShadow = true; out.add(m); }
    this.game.city.rubbleGroup.add(out); this.b.rubble = out;
    for (let j = 0; j < this.pileN; j++) for (let i = 0; i < this.pileN; i++) { const h = this.pile[j * this.pileN + i]; if (h > 0.5) this.game.city.stampHeight(this.pileOrigin.x + (i + 0.5) * this.pileCell, this.pileOrigin.y + (j + 0.5) * this.pileCell, this.pileCell / 2, this.pileCell / 2, h, 'set'); }
  }
}
