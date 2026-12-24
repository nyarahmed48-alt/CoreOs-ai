import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Shared PBR material library. Every material is created once and shared, so the renderer
// compiles a handful of shader programs regardless of how many objects are on screen.
import { isLite, lightenSet, std } from '../core/materials';
export const MAT = {
  steel: std({ color: 0x8a9096, metalness: 0.85, roughness: 0.35 }),
  darkSteel: std({ color: 0x3b4046, metalness: 0.8, roughness: 0.45 }),
  gunmetal: std({ color: 0x2a2e33, metalness: 0.7, roughness: 0.5 }),
  white: std({ color: 0xd4d4cf, metalness: 0.1, roughness: 0.6 }),
  offwhite: std({ color: 0xb9bcb6, metalness: 0.2, roughness: 0.6 }),
  grey: std({ color: 0x8c8f8c, metalness: 0.1, roughness: 0.8 }),
  concrete: std({ color: 0x8d8b84, metalness: 0, roughness: 0.92 }),
  darkConcrete: std({ color: 0x6d6c67, metalness: 0, roughness: 0.95 }),
  red: std({ color: 0xb3201c, metalness: 0.3, roughness: 0.45 }),
  fireRed: std({ color: 0xc41a14, metalness: 0.35, roughness: 0.35 }),
  navy: std({ color: 0x1c2a44, metalness: 0.3, roughness: 0.45 }),
  policeWhite: std({ color: 0xf1f1ee, metalness: 0.3, roughness: 0.35 }),
  amberPaint: std({ color: 0xe6a21a, metalness: 0.25, roughness: 0.5 }),
  olive: std({ color: 0x4f5638, metalness: 0.2, roughness: 0.75 }),
  desertCamo: std({ color: 0xa48f68, metalness: 0.15, roughness: 0.8 }),
  droneGrey: std({ color: 0x7e8580, metalness: 0.35, roughness: 0.6 }),
  ram: std({ color: 0x1d2024, metalness: 0.05, roughness: 0.95 }), // radar-absorbent matte
  glass: std({ color: 0x111a22, metalness: 0.9, roughness: 0.08 }),
  rubber: std({ color: 0x151515, metalness: 0, roughness: 0.9 }),
  rust: std({ color: 0x7a4a2c, metalness: 0.4, roughness: 0.8 }),
  copperDome: std({ color: 0x5f9c88, metalness: 0.6, roughness: 0.45 }),
  gold: std({ color: 0xc9a54a, metalness: 1, roughness: 0.3 }),
  tankWhite: std({ color: 0xdedfd9, metalness: 0.4, roughness: 0.4 }),
  water: std({ color: 0x2b4b55, metalness: 0.2, roughness: 0.12 }),
  leaf: std({ color: 0x3d5a2a, metalness: 0, roughness: 0.85 }),
  palm: std({ color: 0x4f6b2c, metalness: 0, roughness: 0.8, side: THREE.DoubleSide }),
  bark: std({ color: 0x4a3a2b, metalness: 0, roughness: 0.95 }),
  asphaltPatch: std({ color: 0x1f2022, metalness: 0, roughness: 0.95 }),
  cone: std({ color: 0xf2600c, metalness: 0, roughness: 0.6 }),
  jersey: std({ color: 0xbdb8ad, metalness: 0, roughness: 0.9 }),
  rubble: std({ color: 0x77736b, metalness: 0, roughness: 0.97, vertexColors: true }),
};
export const EMIT = {
  red: new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff1a10, emissiveIntensity: 4 }),
  blue: new THREE.MeshStandardMaterial({ color: 0x000022, emissive: 0x1a40ff, emissiveIntensity: 4 }),
  amber: new THREE.MeshStandardMaterial({ color: 0x221100, emissive: 0xffa010, emissiveIntensity: 4 }),
  white: new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffffff, emissiveIntensity: 3 }),
  green: new THREE.MeshStandardMaterial({ color: 0x002200, emissive: 0x20ff40, emissiveIntensity: 3 }),
  exhaust: new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
  plasma: new THREE.MeshBasicMaterial({ color: 0xffd8c0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
  propBlur: new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide }),
  lamp: new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0xffd7a0, emissiveIntensity: 3 }),
  dim: new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x000000 }),
};
for (const m of Object.values(MAT)) (m as any).userData.shared = true;
/** Call once the graphics mode is known and before any model is built. */
export function applyModeToMaterials() { lightenSet(MAT); lightenSet(EMIT); }
let body: THREE.Material | undefined; // light path: one vertex-coloured material for every plain painted part, so a vehicle body is a single draw

type Part = { g: THREE.BufferGeometry; m: THREE.Material };

/** Accumulates transformed primitives, then merges them per material into as few meshes as possible. */
export class Kit {
  parts: Part[] = [];
  private tmp = new THREE.Object3D();
  add(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    this.tmp.position.set(x, y, z); this.tmp.rotation.set(rx, ry, rz); this.tmp.scale.set(sx, sy, sz); this.tmp.updateMatrix();
    const gg = g.index ? g.toNonIndexed() : g.clone();
    gg.applyMatrix4(this.tmp.matrix);
    for (const k of Object.keys(gg.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') gg.deleteAttribute(k);
    if (!gg.attributes.uv) gg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((gg.attributes.position.count) * 2), 2));
    this.parts.push({ g: gg, m });
    return this;
  }
  box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { return this.add(new THREE.BoxGeometry(w, h, d), m, x, y, z, rx, ry, rz); }
  cyl(rt: number, rb: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, seg = 12) { return this.add(new THREE.CylinderGeometry(rt, rb, h, seg), m, x, y, z, rx, ry, rz); }
  sphere(r: number, m: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, seg = 12) { return this.add(new THREE.SphereGeometry(r, seg, Math.max(6, seg * 0.6 | 0)), m, x, y, z, 0, 0, 0, sx, sy, sz); }
  cone(r: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, seg = 12) { return this.add(new THREE.ConeGeometry(r, h, seg), m, x, y, z, rx, ry, rz); }
  /** Wing / fin as a flat swept trapezoid (root chord, tip chord, span, sweep). Nose points +z, span along +x. */
  wing(root: number, tip: number, span: number, sweep: number, thick: number, m: THREE.Material, x = 0, y = 0, z = 0, mirror = true, dihedral = 0) {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0); shape.lineTo(span, -sweep); shape.lineTo(span, -sweep - tip); shape.lineTo(0, -root); shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
    // shape lies in XY with chord along -y; map y->z (chord along -z) and extrusion to y
    g.rotateX(Math.PI / 2); g.translate(0, thick / 2, root / 2);
    g.rotateZ(dihedral);
    this.add(g, m, x, y, z);
    if (mirror) this.add(mirrorX(g), m, -x, y, z);
    return this;
  }
  lathe(points: [number, number][], m: THREE.Material, x = 0, y = 0, z = 0, seg = 16) {
    return this.add(new THREE.LatheGeometry(points.map(([r, h]) => new THREE.Vector2(r, h)), seg), m, x, y, z);
  }
  build(castShadow = true): THREE.Group {
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
    for (const p of this.parts) { let m = p.m; const sm = m as THREE.MeshStandardMaterial;
      if (isLite() && sm.userData.shared && !sm.vertexColors && sm.side === THREE.FrontSide) { const n = p.g.attributes.position.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) { c[i * 3] = sm.color.r; c[i * 3 + 1] = sm.color.g; c[i * 3 + 2] = sm.color.b; } p.g.setAttribute('color', new THREE.BufferAttribute(c, 3)); m = body ??= std({ vertexColors: true }); }
      if (!byMat.has(m)) byMat.set(m, []); byMat.get(m)!.push(p.g); }
    const grp = new THREE.Group();
    for (const [m, gs] of byMat) {
      const merged = mergeGeometries(gs, false)!;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, m);
      mesh.castShadow = castShadow && !(m as any).transparent; mesh.receiveShadow = true;
      grp.add(mesh);
    }
    return grp;
  }
  /** Merge everything into one geometry (material ignored) – used for instanced meshes. */
  buildGeometry(): THREE.BufferGeometry { const g = mergeGeometries(this.parts.map(p => p.g), false)!; g.computeBoundingSphere(); return g; }
}

export function mirrorX(src: THREE.BufferGeometry) {
  const g = (src.index ? src.toNonIndexed() : src.clone());
  g.scale(-1, 1, 1);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 3) { // reverse winding so faces stay outward
    const ax = pos.getX(i), ay = pos.getY(i), az = pos.getZ(i);
    pos.setXYZ(i, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2)); pos.setXYZ(i + 2, ax, ay, az);
  }
  g.computeVertexNormals();
  return g;
}

/** Clone a built group, sharing geometry and materials (cheap). */
export function instance(src: THREE.Group): THREE.Group {
  const g = new THREE.Group();
  for (const c of src.children) { const m = c as THREE.Mesh; const n = new THREE.Mesh(m.geometry, m.material); n.castShadow = m.castShadow; n.receiveShadow = m.receiveShadow; n.position.copy(m.position); n.rotation.copy(m.rotation); n.scale.copy(m.scale); n.name = m.name; g.add(n); }
  return g;
}
