import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type V3 = [number, number, number];
/** Collects primitive shapes and merges them into one mesh per material. */
export class Kit {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private m = new THREE.Matrix4(); private e = new THREE.Euler(); private q = new THREE.Quaternion();
  constructor(public texScale = 1) {}

  add(mat: THREE.Material, geo: THREE.BufferGeometry, p: V3 = [0, 0, 0], r: V3 = [0, 0, 0], s: V3 = [1, 1, 1]): this {
    if (!geo.index) { const n = geo.attributes.position.count; geo.setIndex([...Array(n).keys()]); }
    this.m.compose(new THREE.Vector3(...p), this.q.setFromEuler(this.e.set(...r)), new THREE.Vector3(...s));
    geo.applyMatrix4(this.m); for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    let l = this.parts.get(mat); if (!l) this.parts.set(mat, (l = [])); l.push(geo); return this;
  }
  box(mat: THREE.Material, w: number, h: number, d: number, x = 0, y = 0, z = 0, r: V3 = [0, 0, 0]) {
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, k = this.texScale;
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const j = f * 4 + i; uv.setXY(j, uv.getX(j) * dims[f][0] * k, uv.getY(j) * dims[f][1] * k); }
    return this.add(mat, g, [x, y, z], r);
  }
  /** Cylinder along an axis. */
  cyl(mat: THREE.Material, rad: number, len: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z' = 'y', seg = 20, rad2 = rad) {
    const r: V3 = axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0];
    return this.add(mat, new THREE.CylinderGeometry(rad2, rad, len, seg), [x, y, z], r);
  }
  ring(mat: THREE.Material, R: number, tube: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z' = 'z', seg = 28) {
    const r: V3 = axis === 'x' ? [0, Math.PI / 2, 0] : axis === 'y' ? [Math.PI / 2, 0, 0] : [0, 0, 0];
    return this.add(mat, new THREE.TorusGeometry(R, tube, 8, seg), [x, y, z], r);
  }
  sphere(mat: THREE.Material, r: number, x: number, y: number, z: number, seg = 14) { return this.add(mat, new THREE.SphereGeometry(r, seg, seg * 0.7 | 0), [x, y, z]); }
  /** A bolt circle facing along an axis. */
  bolts(mat: THREE.Material, n: number, R: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z', size = 0.012) {
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, c = Math.cos(a) * R, s = Math.sin(a) * R;
      const p: V3 = axis === 'x' ? [x, y + c, z + s] : axis === 'y' ? [x + c, y, z + s] : [x + c, y + s, z]; this.cyl(mat, size, size * 1.2, ...p, axis, 6); }
    return this;
  }
  /** Bolts at the corners of a rectangle in the xz plane. */
  feet(mat: THREE.Material, w: number, d: number, x: number, y: number, z: number, size = 0.014) {
    for (const a of [-1, 1]) for (const b of [-1, 1]) this.cyl(mat, size, size * 1.6, x + (a * w) / 2, y, z + (b * d) / 2, 'y', 6); return this;
  }
  tube(mat: THREE.Material, pts: V3[], r: number, seg = 0) {
    const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.15);
    return this.add(mat, new THREE.TubeGeometry(c, seg || pts.length * 6, r, 8), [0, 0, 0]);
  }
  /** Rolled steel I-beam along an axis. */
  beam(mat: THREE.Material, len: number, h: number, w: number, x: number, y: number, z: number, axis: 'x' | 'z' | 'y') {
    const t = h * 0.09, b = (sx: number, sy: number, sz: number, ox: number, oy: number, oz: number) => this.box(mat, sx, sy, sz, x + ox, y + oy, z + oz);
    if (axis === 'x') { b(len, t, w, 0, h / 2 - t / 2, 0); b(len, t, w, 0, -h / 2 + t / 2, 0); b(len, h, t, 0, 0, 0); }
    else if (axis === 'z') { b(w, t, len, 0, h / 2 - t / 2, 0); b(w, t, len, 0, -h / 2 + t / 2, 0); b(t, h, len, 0, 0, 0); }
    else { b(w, len, t, 0, 0, h / 2 - t / 2); b(w, len, t, 0, 0, -h / 2 + t / 2); b(t, len, h, 0, 0, 0); }
    return this;
  }
  build(o: { cast?: boolean; receive?: boolean } = {}): THREE.Group {
    const g = new THREE.Group();
    for (const [mat, geos] of this.parts) { const m = new THREE.Mesh(this.merge(geos), mat); m.castShadow = o.cast ?? true; m.receiveShadow = o.receive ?? true; g.add(m); }
    this.parts.clear(); return g;
  }
  /** Shared geometry per material, for repeating a template cheaply. */
  template(): { geo: THREE.BufferGeometry; mat: THREE.Material }[] { const r = [...this.parts].map(([mat, geos]) => ({ mat, geo: this.merge(geos) })); this.parts.clear(); return r; }
  private merge(g: THREE.BufferGeometry[]) { const m = mergeGeometries(g, false); g.forEach((x) => x.dispose()); return m; }
}
export function fromTemplate(t: { geo: THREE.BufferGeometry; mat: THREE.Material }[], cast = false) {
  const g = new THREE.Group(); for (const { geo, mat } of t) { const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.castShadow = cast; g.add(m); } return g;
}
