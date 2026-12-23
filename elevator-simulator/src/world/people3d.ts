import * as THREE from 'three';
import { BUILDING } from '../config';
import type { Simulation } from '../sim/simulation';
import type { Elevator3D } from './elevator3d';

const MAX = 72;
/** Passengers as instanced articulated figures. */
export class People3D {
  group = new THREE.Group(); private parts: Record<string, THREE.InstancedMesh> = {}; private o = new THREE.Object3D(); private p = new THREE.Object3D();
  private cloth = [0x3b4b5c, 0x8a3c34, 0x59724f, 0xb08b4a, 0x6b5b73, 0x2f3437, 0xa6a39a, 0x3f6f78].map((c) => new THREE.Color(c)); private skin = [0xf0c8a4, 0xd39c72, 0x9a6844, 0x5d3c28].map((c) => new THREE.Color(c));
  constructor(private sim: Simulation) {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.85 }), mk = (n: string, g: THREE.BufferGeometry) => { const m = new THREE.InstancedMesh(g, mat, MAX); m.castShadow = true; m.frustumCulled = false; m.count = 0; m.setColorAt(0, new THREE.Color(1, 1, 1)); this.parts[n] = m; this.group.add(m); };
    mk('torso', new THREE.CapsuleGeometry(0.165, 0.36, 5, 12).scale(1.12, 1, 0.74).translate(0, 1.17, 0)); mk('head', new THREE.SphereGeometry(0.108, 16, 12).scale(0.92, 1.12, 1).translate(0, 1.64, 0)); mk('hair', new THREE.SphereGeometry(0.115, 14, 8, 0, Math.PI * 2, 0, 1.45).scale(0.95, 1.1, 1.04).translate(0, 1.655, -0.012));
    const limb = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 4, 8).translate(0, -l / 2 - r * 0.5, 0); mk('legL', limb(0.072, 0.68)); mk('legR', limb(0.072, 0.68)); mk('armL', limb(0.05, 0.5)); mk('armR', limb(0.05, 0.5)); mk('bag', new THREE.BoxGeometry(0.09, 0.26, 0.34).translate(0, -0.66, 0));
  }
  update(cars: Elevator3D[], fullLoads: { car: number; kg: number }[]) {
    let n = 0; const { o, p, parts } = this;
    const put = (name: string, i: number, x: number, y: number, rx: number) => { p.position.set(x, y, 0); p.rotation.set(rx, 0, 0); p.updateMatrix(); parts[name].setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(o.matrix, p.matrix)); };
    for (const q of this.sim.people.list) {
      if (n >= MAX) break; const y = q.inCar ? cars[q.car].carY : q.floor * BUILDING.floorHeight; const sc = 0.88 + ((q.mass - 48) / 64) * 0.18, wide = 0.86 + ((q.mass - 48) / 64) * 0.34;
      const face = q.walking ? q.heading : q.state === 'riding' ? 0 : q.state === 'waiting' ? Math.PI : q.heading; o.position.set(q.x, y, q.z); o.rotation.set(0, face, 0); o.scale.set(sc * wide, sc, sc * wide); o.updateMatrix();
      const sw = q.walking ? Math.sin(q.walking * 4.6) * 0.5 : 0; put('torso', n, 0, q.walking ? Math.abs(sw) * 0.02 : 0, 0); put('head', n, 0, 0, 0); put('hair', n, 0, 0, 0); put('legL', n, -0.085, 0.83, sw); put('legR', n, 0.085, 0.83, -sw); put('armL', n, -0.215, 1.38, -sw * 0.8); put('armR', n, 0.215, 1.38, sw * 0.8); if (q.id % 3) p.scale.setScalar(1); put('bag', n, 0.25, 1.38, sw * 0.8);
      const c = this.cloth[q.id % 8], t = this.cloth[(q.id * 5 + 3) % 8], s = this.skin[q.id % 4], hair = this.cloth[5]; parts.torso.setColorAt(n, c); parts.armL.setColorAt(n, c); parts.armR.setColorAt(n, c); parts.legL.setColorAt(n, t); parts.legR.setColorAt(n, t); parts.head.setColorAt(n, s); parts.hair.setColorAt(n, hair); parts.bag.setColorAt(n, this.cloth[(q.id * 3) % 8]); n++;
    }
    for (const m of Object.values(parts)) { m.count = n; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    // Test weights: 50 kg blocks standing on the car floor
    if (!this.weights) { const g = new THREE.BoxGeometry(0.3, 0.12, 0.22); this.weights = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0xf0b90f, roughness: 0.5, metalness: 0.3 }), 80); this.weights.frustumCulled = false; this.weights.castShadow = true; this.group.add(this.weights); }
    let k = 0; const m = new THREE.Matrix4(); for (const f of fullLoads) for (let i = 0; i < Math.round(f.kg / 50) && k < 80; i++) this.weights.setMatrixAt(k++, m.makeTranslation(BUILDING.shaftX[f.car] - 0.48 + (i % 4) * 0.32, cars[f.car].carY + 0.065 + Math.floor(i / 8) * 0.125, -1.62 + (Math.floor(i / 4) % 2) * 0.25)); this.weights.count = k; this.weights.instanceMatrix.needsUpdate = true;
  }
  private weights?: THREE.InstancedMesh;
}
