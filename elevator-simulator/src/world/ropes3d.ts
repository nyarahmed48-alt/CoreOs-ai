import * as THREE from 'three';
import { M, makeRopeTexture } from './materials';

const LAY = 0.075; // m of rope per texture repeat
export const ROPE_R = 0.0065, ROPE_GAP = 0.026, MAX_ROPES = 10;
const mats: THREE.MeshStandardMaterial[] = [];
/** Lift the ropes out of the shaft gloom when they are only a few pixels wide. */
export const ropeGlow = (k: number) => mats.forEach((m) => (m.emissiveIntensity = k));
const ropeMat = (tex: THREE.Texture) => { const m = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffe9c4, emissiveMap: tex, emissiveIntensity: 0, metalness: 0.45, roughness: 0.55, color: 0xe6e2d8 }); mats.push(m); return m; };

/** A bundle of parallel vertical ropes whose strand texture travels at rope speed. */
export class RopeFall {
  mesh: THREE.InstancedMesh; private tex: THREE.Texture;
  constructor(parent: THREE.Object3D, private x: number, public z: number, r = ROPE_R, count = MAX_ROPES, gap = ROPE_GAP) {
    this.tex = makeRopeTexture();
    this.mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(r, r, 1, 8, 1, true).translate(0, 0.5, 0), ropeMat(this.tex), count);
    this.mesh.frustumCulled = false; this.mesh.castShadow = true; parent.add(this.mesh); this.gap = gap; this.layout(count);
  }
  private gap: number;
  layout(n: number) { const m = new THREE.Matrix4(); this.mesh.count = n; for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, m.makeTranslation((i - (n - 1) / 2) * this.gap, 0, 0)); this.mesh.instanceMatrix.needsUpdate = true; }
  /** `travel` is how far the rope material has moved upward. */
  set(bottom: number, top: number, travel: number) {
    const len = Math.max(0.01, top - bottom); this.mesh.position.set(this.x, bottom, this.z); this.mesh.scale.y = len;
    this.tex.repeat.set(1, len / LAY); this.tex.offset.y = (((bottom - travel) / LAY) % 1 + 1) % 1;
  }
}

/** Ropes over the sheave and round the deflector: a true belt path in the zy plane. */
export class RopeArc {
  mesh: THREE.InstancedMesh; private tex = makeRopeTexture();
  constructor(parent: THREE.Object3D, private x: number) {
    this.mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), ropeMat(this.tex), MAX_ROPES); this.mesh.frustumCulled = false; this.mesh.castShadow = true; parent.add(this.mesh);
  }
  build(zs: number, ys: number, rs: number, zd: number, yd: number, rd: number, yStart: number, yEnd: number) {
    const R = rs + ROPE_R, Q = rd + ROPE_R, dz = zd - zs, dy = yd - ys, D = Math.hypot(dz, dy), phi = Math.atan2(dy, dz), beta = Math.acos((R - Q) / D);
    let n = phi - beta; if (Math.cos(n) > Math.cos(phi + beta)) n = phi + beta;
    n = ((n % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const pts: THREE.Vector3[] = [new THREE.Vector3(0, yStart, zs + R)];
    for (let i = 0; i <= 28; i++) { const a = (n * i) / 28; pts.push(new THREE.Vector3(0, ys + Math.sin(a) * R, zs + Math.cos(a) * R)); }
    for (let i = 0; i <= 8; i++) { const a = n + ((Math.PI - n) * i) / 8; pts.push(new THREE.Vector3(0, yd + Math.sin(a) * Q, zd + Math.cos(a) * Q)); }
    pts.push(new THREE.Vector3(0, yEnd, zd - Q));
    const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), len = c.getLength(), g = new THREE.TubeGeometry(c, 90, ROPE_R, 7);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) { const u = uv.getX(i); uv.setXY(i, uv.getY(i), (u * len) / LAY); }
    this.mesh.geometry.dispose(); this.mesh.geometry = g;
  }
  layout(n: number) { const m = new THREE.Matrix4(); this.mesh.count = n; for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, m.makeTranslation(this.x + (i - (n - 1) / 2) * ROPE_GAP, 0, 0)); this.mesh.instanceMatrix.needsUpdate = true; }
  scroll(travel: number) { this.tex.offset.y = (((-travel) / LAY) % 1 + 1) % 1; }
}

/** Grooved pulley or sheave with spokes, axis along x. */
export function pulley(r: number, width: number, grooves: number, spokes = 6, mat: THREE.Material = M.castIron): THREE.Group {
  const g = new THREE.Group(), pts: THREE.Vector2[] = [new THREE.Vector2(r * 0.8, -width / 2), new THREE.Vector2(r + 0.018, -width / 2)];
  const w0 = ((grooves - 1) * ROPE_GAP) / 2;
  for (let i = 0; i < grooves; i++) { const c = -w0 + i * ROPE_GAP; pts.push(new THREE.Vector2(r + 0.012, c - ROPE_GAP * 0.42), new THREE.Vector2(r - 0.004, c - 0.004), new THREE.Vector2(r - 0.004, c + 0.004), new THREE.Vector2(r + 0.012, c + ROPE_GAP * 0.42)); }
  pts.push(new THREE.Vector2(r + 0.018, width / 2), new THREE.Vector2(r * 0.8, width / 2), new THREE.Vector2(r * 0.8, -width / 2));
  const rim = new THREE.Mesh(new THREE.LatheGeometry(pts, 48).rotateZ(Math.PI / 2), M.machined); rim.castShadow = rim.receiveShadow = true; g.add(rim);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.27, r * 0.27, width * 1.1, 20).rotateZ(Math.PI / 2), mat); g.add(hub);
  for (let i = 0; i < spokes; i++) { const a = (i / spokes) * Math.PI * 2, s = new THREE.Mesh(new THREE.BoxGeometry(width * 0.42, r * 0.62, r * 0.17), mat); s.position.set(0, Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52); s.rotation.x = a; s.castShadow = true; g.add(s); }
  // a painted witness mark makes slow rotation readable
  const mark = new THREE.Mesh(new THREE.BoxGeometry(width * 1.02, 0.022, r * 0.1), M.yellow); mark.position.set(0, r * 0.88, 0); g.add(mark);
  return g;
}
