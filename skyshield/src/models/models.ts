import * as THREE from 'three';
import { isLite } from '../core/materials';
import { Kit, MAT, EMIT, instance } from './kit';
import { overrides } from './assets';

// Procedural model library (the runtime counterpart of blender/build_assets.py).
// Convention: +Z is forward, +Y up, metres.

export interface Model { root: THREE.Group; spin?: THREE.Object3D[]; yaw?: THREE.Object3D; pitch?: THREE.Object3D; lights?: THREE.Mesh[]; flame?: THREE.Object3D }

const cache = new Map<string, () => Model>();
function cached(key: string, make: () => Model): Model {
  const o = overrides.get(key);
  if (o) { // Blender-authored GLB takes precedence; joints are found by naming convention
    const root = o.clone(true) as THREE.Group; const spin: THREE.Object3D[] = []; let flame: THREE.Object3D | undefined, yaw: THREE.Object3D | undefined, pitch: THREE.Object3D | undefined;
    root.traverse(c => { if (c.name.startsWith('prop')) spin.push(c); if (c.name === 'flame') flame = c; if (c.name === 'yaw') yaw = c; if (c.name === 'pitch') pitch = c; });
    return { root, spin, flame, yaw, pitch };
  }
  if (!cache.has(key)) { const proto = make(); cache.set(key, () => cloneModel(proto)); return cloneModel(proto); }
  return cache.get(key)!();
}
function cloneModel(m: Model): Model {
  const root = m.root.clone(true); // shares geometry & materials
  const find = (o?: THREE.Object3D) => (o ? root.getObjectByName(o.name)! : undefined);
  return { root, spin: m.spin?.map(s => find(s)!), yaw: find(m.yaw), pitch: find(m.pitch), lights: m.lights?.map(l => find(l) as THREE.Mesh), flame: find(m.flame) };
}
let uid = 0; const nm = (o: THREE.Object3D, p: string) => { o.name = p + (uid++); return o; };

function propeller(r: number) {
  const k = new Kit(); k.box(r * 2, 0.02, r * 0.18, MAT.gunmetal); k.cyl(r * 0.12, r * 0.12, 0.08, MAT.gunmetal);
  const g = k.build(false);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 20), EMIT.propBlur); disc.rotation.x = -Math.PI / 2; g.add(disc);
  return g;
}

// ---------------- DRONES ----------------
export function microDrone(): Model { return cached('micro', () => {
  const k = new Kit();
  k.box(0.35, 0.12, 0.45, MAT.gunmetal); k.sphere(0.07, MAT.glass, 0, -0.07, 0.2);
  for (const [x, z] of [[0.45, 0.45], [-0.45, 0.45], [0.45, -0.45], [-0.45, -0.45]]) k.box(0.05, 0.04, 0.7, MAT.gunmetal, x / 2, 0, z / 2, 0, Math.atan2(x, z), 0);
  k.box(0.1, 0.1, 0.25, MAT.olive, 0, -0.12, 0); // payload
  const root = k.build(); const spin: THREE.Object3D[] = [];
  for (const [x, z] of [[0.45, 0.45], [-0.45, 0.45], [0.45, -0.45], [-0.45, -0.45]]) { const p = propeller(0.22); p.position.set(x, 0.08, z); nm(p, 'prop'); root.add(p); spin.push(p); }
  const l = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 4), EMIT.red); l.position.set(0, 0.07, -0.25); nm(l, 'nav'); root.add(l);
  root.scale.setScalar(2.2); // exaggerate slightly for readability at distance
  return { root, spin, lights: [l] };
}); }

export function loiterDrone(): Model { return cached('loiter', () => {
  // delta-wing pusher-prop loitering munition
  const k = new Kit();
  k.cyl(0.18, 0.22, 2.6, MAT.droneGrey, 0, 0, 0, Math.PI / 2); k.cone(0.18, 0.5, MAT.droneGrey, 0, 0, 1.55, Math.PI / 2);
  k.wing(2.1, 0.25, 1.25, 1.5, 0.05, MAT.droneGrey, 0.15, 0, 0.9);
  k.box(0.05, 0.45, 0.4, MAT.droneGrey, 1.38, 0.2, -0.85); k.box(0.05, 0.45, 0.4, MAT.droneGrey, -1.38, 0.2, -0.85);
  k.cyl(0.13, 0.15, 0.3, MAT.gunmetal, 0, 0, -1.4, Math.PI / 2);
  const root = k.build();
  const p = propeller(0.42); p.rotation.x = Math.PI / 2; p.position.set(0, 0, -1.6); nm(p, 'prop'); root.add(p);
  root.scale.setScalar(1.6);
  return { root, spin: [p] };
}); }

export function heavyUAV(): Model { return cached('heavy', () => {
  const k = new Kit();
  k.lathe([[0, -4], [0.45, -3.6], [0.55, -1], [0.62, 1.5], [0.55, 3], [0.3, 3.8], [0, 4]], MAT.offwhite);
  // rotate lathe (built along y) to z axis
  k.parts[k.parts.length - 1].g.rotateX(Math.PI / 2);
  k.sphere(0.55, MAT.offwhite, 0, 0.2, 3, 1, 0.8, 1.2); // satcom bulge
  k.wing(1.3, 0.6, 8.5, 0.4, 0.12, MAT.offwhite, 0.4, 0.15, 0.6);
  k.wing(0.9, 0.4, 1.6, 0.6, 0.06, MAT.offwhite, 0.2, 0.3, -3.2, true, 0.7); // V-tail
  k.sphere(0.25, MAT.glass, 0, -0.45, 3.1); // EO turret
  for (const x of [-3, 3]) { k.cyl(0.12, 0.12, 1.6, MAT.olive, x, -0.35, 0.4, Math.PI / 2); k.cone(0.12, 0.3, MAT.olive, x, -0.35, 1.35, Math.PI / 2); }
  const root = k.build();
  const p = propeller(0.9); p.rotation.x = Math.PI / 2; p.position.set(0, 0, -4.1); nm(p, 'prop'); root.add(p);
  return { root, spin: [p] };
}); }

export function jetDrone(): Model { return cached('jet', () => {
  const k = new Kit();
  k.lathe([[0, -3.2], [0.32, -3], [0.42, 0], [0.38, 1.8], [0, 3.2]], MAT.darkSteel); k.parts[0].g.rotateX(Math.PI / 2);
  k.wing(1.6, 0.4, 2.2, 1.6, 0.06, MAT.darkSteel, 0.3, 0, 0.6);
  k.wing(0.8, 0.3, 0.8, 0.6, 0.04, MAT.darkSteel, 0.1, 0.3, -2.2, true, 0.9);
  k.cyl(0.28, 0.3, 1.6, MAT.gunmetal, 0, 0.45, -1.6, Math.PI / 2); // turbojet nacelle on top
  const root = k.build();
  const fl = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.4, 10), EMIT.exhaust); fl.rotation.x = -Math.PI / 2; fl.position.set(0, 0.45, -3.1); nm(fl, 'flame'); root.add(fl);
  return { root, flame: fl };
}); }

export function stealthUCAV(): Model { return cached('stealth', () => {
  // flying wing with faceted planform
  const s = new THREE.Shape();
  s.moveTo(0, 6); s.lineTo(7.5, -1.5); s.lineTo(6, -2.5); s.lineTo(3.5, -1); s.lineTo(2, -3); s.lineTo(0, -1.8); s.lineTo(-2, -3); s.lineTo(-3.5, -1); s.lineTo(-6, -2.5); s.lineTo(-7.5, -1.5); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.35, bevelSegments: 1 });
  g.rotateX(-Math.PI / 2);
  const k = new Kit(); k.add(g, MAT.ram, 0, 0, 0);
  k.sphere(1.2, MAT.ram, 0, 0.3, 1.2, 1, 0.4, 2.2);
  k.box(1.6, 0.25, 0.8, MAT.gunmetal, 0, 0.45, -1.5); // shielded intake
  const root = k.build();
  return { root };
}); }

// ---------------- MISSILES ----------------
function missileBody(len: number, rad: number, mat: THREE.Material, finMat: THREE.Material, nose = 0.18, fins = true, wings = false) {
  const k = new Kit();
  const n = len * nose;
  k.cyl(rad, rad, len - n, mat, 0, 0, -n / 2, Math.PI / 2, 0, 0, 14);
  k.lathe([[rad, 0], [rad * 0.8, n * 0.4], [rad * 0.45, n * 0.75], [0, n]], mat, 0, 0, 0, 14);
  k.parts[k.parts.length - 1].g.rotateX(Math.PI / 2); k.parts[k.parts.length - 1].g.translate(0, 0, len / 2 - n);
  if (fins) for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; k.box(0.02 + rad * 0.05, rad * 2.2, len * 0.12, finMat, Math.cos(a) * rad * 1.6, Math.sin(a) * rad * 1.6, -len / 2 + len * 0.08, 0, 0, a + Math.PI / 2); }
  if (wings) k.wing(len * 0.1, len * 0.06, rad * 6, len * 0.03, 0.04, finMat, rad, 0, 0);
  return k;
}
function withFlame(k: Kit, len: number, rad: number, scale = 1): Model {
  const root = k.build();
  const fl = new THREE.Mesh(new THREE.ConeGeometry(rad * 0.9, len * 0.5 * scale, 10), EMIT.exhaust); fl.rotation.x = -Math.PI / 2; fl.position.z = -len / 2 - len * 0.25 * scale; nm(fl, 'flame'); root.add(fl);
  return { root, flame: fl };
}
export function rocket(): Model { return cached('rocket', () => withFlame(missileBody(3, 0.06, MAT.olive, MAT.darkSteel, 0.12), 3, 0.06, 0.8)); }
export function cruiseMissile(): Model { return cached('cruise', () => {
  const k = missileBody(6.2, 0.26, MAT.offwhite, MAT.offwhite, 0.1, true, true);
  k.box(0.3, 0.15, 0.8, MAT.gunmetal, 0, -0.28, -1.8); // belly intake
  return withFlame(k, 6.2, 0.15, 0.4);
}); }
export function supersonicMissile(): Model { return cached('super', () => withFlame(missileBody(8, 0.3, MAT.white, MAT.darkSteel, 0.25), 8, 0.28, 0.9)); }
export function ballisticMissile(): Model { return cached('ballistic', () => {
  const k = missileBody(11, 0.45, MAT.olive, MAT.olive, 0.22);
  k.box(0.92, 0.05, 1, MAT.gunmetal, 0, 0, 0.8); // stage ring
  return withFlame(k, 11, 0.42, 1.3);
}); }
export function reentryVehicle(): Model { return cached('rv', () => {
  const k = new Kit(); k.lathe([[0.5, 0], [0.4, 1], [0.15, 2.4], [0, 2.6]], MAT.darkSteel, 0, 0, 0, 16); k.parts[0].g.rotateX(Math.PI / 2); k.parts[0].g.translate(0, 0, -1.2);
  const root = k.build(); return { root };
}); }
export function glideVehicle(): Model { return cached('hgv', () => {
  const s = new THREE.Shape(); s.moveTo(0, 3); s.lineTo(1.1, -2); s.lineTo(-1.1, -2); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.4, bevelEnabled: true, bevelSize: 0.15, bevelThickness: 0.15, bevelSegments: 1 }); g.rotateX(-Math.PI / 2);
  const k = new Kit(); k.add(g, MAT.darkSteel); k.box(0.05, 0.5, 1, MAT.darkSteel, 0.8, 0.35, -1.6, 0, 0, -0.4); k.box(0.05, 0.5, 1, MAT.darkSteel, -0.8, 0.35, -1.6, 0, 0, 0.4);
  return { root: k.build() };
}); }
export function booster(): Model { return cached('booster', () => { const k = missileBody(6, 0.45, MAT.olive, MAT.olive, 0.02, true); return { root: k.build() }; }); }
export function glideBomb(): Model { return cached('bomb', () => withFlame(missileBody(1.8, 0.12, MAT.olive, MAT.darkSteel, 0.25, true, true), 1.8, 0.01, 0.01)); }

// ---------------- INTERCEPTORS ----------------
export function interceptor(kind: 'shorad' | 'mrsam' | 'abm'): Model { return cached('int' + kind, () => {
  const spec = { shorad: [2.9, 0.06], mrsam: [5.3, 0.2], abm: [6.5, 0.26] }[kind];
  return withFlame(missileBody(spec[0], spec[1], MAT.white, MAT.white, 0.2), spec[0], spec[1], 1.1);
}); }

// ---------------- AIR DEFENCE ASSETS ----------------
export function radarStation(): Model { return cached('radar', () => {
  const k = new Kit();
  k.box(8, 3, 6, MAT.olive, 0, 1.5, 0); k.cyl(1.2, 1.6, 6, MAT.concrete, 0, 6, 0);
  for (const x of [-3, 3]) k.box(1.2, 1.2, 1.2, MAT.gunmetal, x, 3.6, 2);
  const root = k.build();
  const head = new THREE.Group(); nm(head, 'radarHead'); head.position.y = 9.2; root.add(head);
  const h = new Kit(); h.box(7, 5, 0.5, MAT.offwhite, 0, 2.2, 0, -0.35, 0, 0); h.box(1, 1.5, 2, MAT.gunmetal, 0, 0.2, -0.8);
  for (let i = -3; i <= 3; i++) h.box(0.05, 4.8, 0.05, MAT.gunmetal, i, 2.2, 0.28, -0.35);
  head.add(h.build());
  const l = new THREE.Mesh(new THREE.SphereGeometry(0.2, 6, 4), EMIT.red); l.position.set(0, 4.9, 0); head.add(l); nm(l, 'beacon');
  return { root, yaw: head, lights: [l] };
}); }

export function ciws(): Model { return cached('ciws', () => {
  const k = new Kit(); k.cyl(2.2, 2.6, 1.2, MAT.concrete, 0, 0.6, 0); k.cyl(1.1, 1.3, 1.4, MAT.offwhite, 0, 1.9, 0);
  const root = k.build();
  const yaw = new THREE.Group(); nm(yaw, 'yaw'); yaw.position.y = 2.6; root.add(yaw);
  const y = new Kit(); y.box(1.8, 1.2, 1.6, MAT.offwhite, 0, 0.3, 0); y.sphere(0.95, MAT.white, 0, 1.6, 0, 1, 1.25, 1); y.box(0.5, 0.8, 0.5, MAT.offwhite, 0.9, 0.4, 0.2);
  yaw.add(y.build());
  const pitch = new THREE.Group(); nm(pitch, 'pitch'); pitch.position.set(0, 0.5, 0.3); yaw.add(pitch);
  const p = new Kit(); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; p.cyl(0.035, 0.035, 2.4, MAT.gunmetal, Math.cos(a) * 0.12, Math.sin(a) * 0.12, 1.3, Math.PI / 2); }
  p.cyl(0.22, 0.22, 0.5, MAT.gunmetal, 0, 0, 0.2, Math.PI / 2); p.cyl(0.18, 0.18, 0.12, MAT.gunmetal, 0, 0, 2.3, Math.PI / 2);
  pitch.add(p.build());
  const barrels = pitch.children[0]; nm(barrels, 'barrels');
  return { root, yaw, pitch, spin: [barrels] };
}); }

export function shoradLauncher(): Model { return cached('shorad', () => {
  const k = vehicleChassis(2.6, 7.5, MAT.olive);
  k.box(2.5, 1.9, 2.2, MAT.olive, 0, 2.0, 2.4); k.box(2.2, 0.8, 2, MAT.glass, 0, 2.6, 3.0);
  const root = k.build(); wheels(root, 7.5, 2.6, 4);
  const yaw = new THREE.Group(); nm(yaw, 'yaw'); yaw.position.set(0, 2.2, -1.4); root.add(yaw);
  const pitch = new THREE.Group(); nm(pitch, 'pitch'); pitch.position.y = 0.8; yaw.add(pitch);
  const p = new Kit(); for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) p.cyl(0.14, 0.14, 3.2, MAT.olive, -0.5 + c * 0.33, r * 0.34, 0, Math.PI / 2);
  p.box(1.5, 0.9, 0.3, MAT.olive, 0, 0.17, -1.6); pitch.add(p.build()); pitch.rotation.x = -0.6;
  return { root, yaw, pitch };
}); }

export function vlsBattery(abm = false): Model { return cached('vls' + abm, () => {
  const k = new Kit();
  if (!abm) {
    k.box(9, 2.2, 4.5, MAT.olive, 0, 1.1, 0);
    for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) { k.box(1.6, 0.12, 1.6, MAT.gunmetal, -3 + c * 2, 2.26, -1 + r * 2); }
    k.box(2, 3, 2.2, MAT.olive, -6, 1.5, 0); // generator
  } else {
    const k2 = vehicleChassis(3, 12, MAT.desertCamo); k.parts.push(...k2.parts);
    for (let i = 0; i < 4; i++) k.cyl(0.55, 0.55, 8, MAT.desertCamo, -0.6 + (i % 2) * 1.2, 2.8 + Math.floor(i / 2) * 1.15, -1, 0.95, 0, 0, 12);
    k.box(3, 0.4, 2, MAT.gunmetal, 0, 1.8, -4.2);
  }
  const root = k.build(); if (abm) wheels(root, 12, 3, 5);
  return { root };
}); }

// ---------------- GROUND VEHICLES ----------------
function vehicleChassis(w: number, l: number, paint: THREE.Material) {
  const k = new Kit(); k.box(w * 0.92, 0.5, l, MAT.gunmetal, 0, 0.9, 0); void paint; return k;
}
function wheels(root: THREE.Group, l: number, w: number, axles: number) {
  const k = new Kit();
  for (let i = 0; i < axles; i++) { const z = -l / 2 + 0.9 + i * (l - 1.8) / Math.max(1, axles - 1); for (const x of [-w / 2 + 0.25, w / 2 - 0.25]) k.cyl(0.55, 0.55, 0.45, MAT.rubber, x, 0.55, z, 0, 0, Math.PI / 2, 12); }
  root.add(k.build());
}

/** Civilian car geometry for instancing: body + cabin. Instance colour tints it. */
export function carGeometry(kind: 'sedan' | 'suv' | 'bus' | 'truck'): THREE.BufferGeometry {
  const k = new Kit(); const m = MAT.white;
  if (kind === 'sedan') { k.box(1.8, 0.65, 4.5, m, 0, 0.55, 0); k.box(1.6, 0.55, 2.2, m, 0, 1.12, -0.2); }
  else if (kind === 'suv') { k.box(1.95, 0.85, 4.8, m, 0, 0.65, 0); k.box(1.85, 0.7, 3, m, 0, 1.4, -0.4); }
  else if (kind === 'bus') { k.box(2.5, 2.8, 12, m, 0, 1.75, 0); }
  else { k.box(2.4, 2.3, 2.2, m, 0, 1.45, 3.4); k.box(2.5, 3, 6.8, m, 0, 1.9, -1.2); }
  return k.buildGeometry();
}
export function carGlassGeometry(kind: 'sedan' | 'suv' | 'bus' | 'truck'): THREE.BufferGeometry {
  const k = new Kit(); const m = MAT.glass;
  if (kind === 'sedan') k.box(1.62, 0.45, 2.25, m, 0, 1.13, -0.2);
  else if (kind === 'suv') k.box(1.87, 0.5, 3.05, m, 0, 1.4, -0.4);
  else if (kind === 'bus') k.box(2.52, 0.9, 11.6, m, 0, 2.3, 0);
  else k.box(2.42, 0.8, 0.5, m, 0, 2.0, 4.35);
  // wheels as dark band
  k.box(1.85, 0.5, 0.7, MAT.rubber, 0, 0.32, kind === 'bus' ? 4.5 : 1.4); k.box(1.85, 0.5, 0.7, MAT.rubber, 0, 0.32, kind === 'bus' ? -4.5 : -1.4);
  return k.buildGeometry();
}

export type ServiceKind = 'fire' | 'ladder' | 'police' | 'ems' | 'dot' | 'utility' | 'engineer';
export function serviceVehicle(kind: ServiceKind): Model { return cached('svc' + kind, () => {
  const k = new Kit(); const lights: THREE.Mesh[] = [];
  let L = 5, W = 2.2, cabH = 2.4;
  const bar = (z: number, y: number, w: number, c1: THREE.Material, c2: THREE.Material) => {
    const a = new THREE.Mesh(new THREE.BoxGeometry(w / 2, 0.18, 0.3), c1); a.position.set(-w / 4, y, z); nm(a, 'lbA');
    const b = new THREE.Mesh(new THREE.BoxGeometry(w / 2, 0.18, 0.3), c2); b.position.set(w / 4, y, z); nm(b, 'lbB');
    lights.push(a, b);
  };
  switch (kind) {
    case 'fire': L = 10; W = 2.5; k.box(W, 2.1, 2.6, MAT.fireRed, 0, 1.75, L / 2 - 1.3); k.box(W - 0.1, 0.9, 0.4, MAT.glass, 0, 2.3, L / 2 - 0.1);
      k.box(W, 2.4, L - 2.8, MAT.fireRed, 0, 1.9, -1.4); k.box(W + 0.05, 0.25, L - 2.8, MAT.steel, 0, 1.2, -1.4);
      k.box(0.5, 0.5, L - 3, MAT.steel, 0, 3.4, -1.4); bar(L / 2 - 1.2, 2.95, 2, EMIT.red, EMIT.red); cabH = 2.9; break;
    case 'ladder': L = 12; W = 2.5; k.box(W, 2.1, 2.6, MAT.fireRed, 0, 1.75, L / 2 - 1.3); k.box(W - 0.1, 0.9, 0.4, MAT.glass, 0, 2.3, L / 2 - 0.1);
      k.box(W, 1.6, L - 2.8, MAT.fireRed, 0, 1.5, -1.4); k.box(0.8, 0.4, L - 1, MAT.steel, 0, 2.6, -0.8, -0.05);
      for (let i = 0; i < 12; i++) k.box(0.8, 0.05, 0.08, MAT.steel, 0, 2.85, -6 + i); bar(L / 2 - 1.2, 2.95, 2, EMIT.red, EMIT.white); break;
    case 'police': L = 4.9; W = 1.9; k.box(W, 0.7, L, MAT.policeWhite, 0, 0.6, 0); k.box(W, 0.35, L - 0.05, MAT.navy, 0, 0.75, 0.02);
      k.box(1.7, 0.55, 2.3, MAT.policeWhite, 0, 1.2, -0.2); k.box(1.72, 0.45, 2.33, MAT.glass, 0, 1.22, -0.2); bar(-0.2, 1.6, 1.3, EMIT.red, EMIT.blue); cabH = 1.6; break;
    case 'ems': L = 7; W = 2.3; k.box(W, 1.9, 2, MAT.white, 0, 1.4, L / 2 - 1); k.box(W - 0.1, 0.8, 0.3, MAT.glass, 0, 1.9, L / 2 - 0.05);
      k.box(W + 0.1, 2.7, L - 2, MAT.white, 0, 1.85, -1); k.box(W + 0.12, 0.3, L - 2, MAT.red, 0, 1.6, -1); bar(L / 2 - 1.8, 3.25, 2, EMIT.red, EMIT.white); break;
    case 'dot': L = 7.5; W = 2.4; k.box(W, 2, 2.4, MAT.amberPaint, 0, 1.6, L / 2 - 1.2); k.box(W - 0.1, 0.8, 0.3, MAT.glass, 0, 2.1, L / 2 - 0.05);
      k.box(W, 0.9, L - 2.6, MAT.amberPaint, 0, 1.2, -1.3); k.box(2.2, 1.3, 0.15, MAT.gunmetal, 0, 2.6, -L / 2 + 0.4);
      for (let i = 0; i < 5; i++) { const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.14, 8), EMIT.amber); lamp.position.set(-0.8 + i * 0.4, 2.6, -L / 2 + 0.31); lamp.rotation.y = Math.PI; nm(lamp, 'arrow'); lights.push(lamp); }
      bar(L / 2 - 1.2, 2.7, 2, EMIT.amber, EMIT.amber); break;
    case 'engineer': L = 9.5; W = 2.5; // heavy engineering rig: cab, crane boom, tool lockers, cable drum
      k.box(W, 2.2, 2.6, MAT.amberPaint, 0, 1.75, L / 2 - 1.3); k.box(W - 0.1, 0.9, 0.3, MAT.glass, 0, 2.3, L / 2 - 0.05);
      k.box(W, 1.4, L - 2.8, MAT.white, 0, 1.4, -1.4); for (let i = 0; i < 3; i++) k.box(0.05, 1.1, 1.6, MAT.amberPaint, W / 2 + 0.01, 1.4, -3.4 + i * 1.9);
      k.cyl(0.9, 0.9, 1.6, MAT.gunmetal, 0, 2.9, -3.2, 0, 0, Math.PI / 2, 14); k.box(0.5, 0.5, 6.5, MAT.amberPaint, 0, 3.4, 0.2, -0.35); k.box(0.4, 1.4, 0.4, MAT.gunmetal, 0, 2.4, -1.4);
      bar(L / 2 - 1.2, 2.95, 2.1, EMIT.amber, EMIT.white); break;
    case 'utility': L = 7; W = 2.3; k.box(W, 2, 2.4, MAT.white, 0, 1.6, L / 2 - 1.2); k.box(W, 1.8, L - 2.6, MAT.white, 0, 1.6, -1.3);
      k.cyl(0.25, 0.25, 4, MAT.amberPaint, 0, 3, -1.5, 0.9); bar(L / 2 - 1.2, 2.7, 1.8, EMIT.amber, EMIT.amber); break;
  }
  void cabH;
  const root = k.build(); wheels(root, L, W, L > 8 ? 3 : 2);
  for (const l of lights) root.add(l);
  return { root, lights };
}); }

export function pedestrianGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.cyl(0.17, 0.14, 0.85, MAT.white, 0, 1.12, 0, 0, 0, 0, 6); // torso
  k.cyl(0.08, 0.07, 0.85, MAT.white, -0.09, 0.42, 0, 0, 0, 0, 5); k.cyl(0.08, 0.07, 0.85, MAT.white, 0.09, 0.42, 0, 0, 0, 0, 5);
  k.sphere(0.12, MAT.white, 0, 1.68, 0, 1, 1.1, 1, 6);
  return k.buildGeometry();
}

// ---------------- STREET FURNITURE ----------------
export function treeGeometry(): { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry } {
  if (isLite()) { const t = new Kit().cyl(0.2, 0.28, 4, MAT.bark, 0, 2, 0, 0, 0, 0, 3), c = new Kit().add(new THREE.IcosahedronGeometry(2.9, 0), MAT.leaf, 0.2, 5.9, 0); return { trunk: t.buildGeometry(), crown: c.buildGeometry() }; }
  const t = new Kit(); t.cyl(0.18, 0.28, 4, MAT.bark, 0, 2, 0, 0, 0, 0, 6);
  const c = new Kit(); c.add(new THREE.IcosahedronGeometry(2.6, 1), MAT.leaf, 0, 5.6, 0, 0, 0, 0, 1, 0.85, 1); c.add(new THREE.IcosahedronGeometry(1.8, 1), MAT.leaf, 0.9, 6.6, 0.4);
  return { trunk: t.buildGeometry(), crown: c.buildGeometry() };
}
export function palmGeometry(): { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry } {
  const t = new Kit(); t.cyl(0.18, 0.3, 9, MAT.bark, 0, 4.5, 0, 0.05, 0, 0, isLite() ? 3 : 6);
  const c = new Kit();
  for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; const g = new THREE.PlaneGeometry(0.9, 4.2, 1, isLite() ? 2 : 3); const p = g.attributes.position as THREE.BufferAttribute; for (let v = 0; v < p.count; v++) { const y = p.getY(v); p.setZ(v, -Math.pow((y + 2.1) / 4.2, 2) * 1.6); } c.add(g, MAT.palm, Math.cos(a) * 1.7, 9.2, Math.sin(a) * 1.7, -1.2, -a + Math.PI / 2, 0); }
  return { trunk: t.buildGeometry(), crown: c.buildGeometry() };
}
export function streetlightGeometry(): { pole: THREE.BufferGeometry; lamp: THREE.BufferGeometry } {
  const p = new Kit(); p.cyl(0.09, 0.13, 9, MAT.darkSteel, 0, 4.5, 0, 0, 0, 0, isLite() ? 3 : 6); p.box(0.1, 0.1, 2.2, MAT.darkSteel, 0, 8.9, 1.0);
  const l = new Kit(); l.box(0.5, 0.14, 0.9, MAT.white, 0, 8.8, 2.0);
  return { pole: p.buildGeometry(), lamp: l.buildGeometry() };
}
export function trafficLightGeometry(): { pole: THREE.BufferGeometry; head: THREE.BufferGeometry } {
  const p = new Kit(); p.cyl(0.1, 0.12, 6, MAT.darkSteel, 0, 3, 0, 0, 0, 0, isLite() ? 3 : 6); p.box(0.1, 0.1, 5, MAT.darkSteel, 0, 5.9, 2.5); p.box(0.4, 1.1, 0.35, MAT.gunmetal, 0, 5.3, 4.6);
  const h = new Kit(); if (isLite()) h.box(0.24, 0.24, 0.12, MAT.white, 0, 5.3, 4.8); else h.sphere(0.13, MAT.white, 0, 5.3, 4.8, 1, 1, 0.5, 6);
  return { pole: p.buildGeometry(), head: h.buildGeometry() };
}
export function jerseyBarrier(): THREE.Group { return cachedGroup('jersey', () => { const k = new Kit(); k.box(0.6, 0.3, 3.5, MAT.jersey, 0, 0.15, 0); k.box(0.22, 0.6, 3.5, MAT.jersey, 0, 0.6, 0); return k.build(); }); }
export function trafficCone(): THREE.Group { return cachedGroup('cone', () => { const k = new Kit(); k.cone(0.2, 0.75, MAT.cone, 0, 0.38, 0, 0, 0, 0, 8); k.box(0.45, 0.04, 0.45, MAT.rubber, 0, 0.02, 0); return k.build(false); }); }
export function roadClosedSign(): THREE.Group { return cachedGroup('sign', () => { const k = new Kit(); k.box(0.08, 1.6, 0.08, MAT.darkSteel, -1.1, 0.8, 0); k.box(0.08, 1.6, 0.08, MAT.darkSteel, 1.1, 0.8, 0); k.box(2.6, 0.9, 0.08, EMIT.amber, 0, 1.6, 0); return k.build(false); }); }
const gcache = new Map<string, THREE.Group>();
function cachedGroup(key: string, make: () => THREE.Group) { if (!gcache.has(key)) gcache.set(key, make()); return instance(gcache.get(key)!); }

// ---------------- ADDITIONAL AIRFRAMES ----------------
/** FPV racing kamikaze quad: X-frame, camera pod, strapped warhead. */
export function fpvDrone(): Model { return cached('fpv', () => {
  const k = new Kit();
  k.box(0.22, 0.06, 0.3, MAT.gunmetal); k.box(0.12, 0.1, 0.14, MAT.glass, 0, 0.04, 0.16, -0.4); k.cyl(0.07, 0.07, 0.32, MAT.olive, 0, -0.09, -0.02, Math.PI / 2, 0, 0, 8);
  for (const a of [0.785, -0.785, 2.356, -2.356]) k.box(0.035, 0.025, 0.42, MAT.gunmetal, Math.sin(a) * 0.15, 0, Math.cos(a) * 0.15, 0, a, 0);
  const root = k.build(); const spin: THREE.Object3D[] = [];
  for (const a of [0.785, -0.785, 2.356, -2.356]) { const p = propeller(0.13); p.position.set(Math.sin(a) * 0.29, 0.05, Math.cos(a) * 0.29); nm(p, 'prop'); root.add(p); spin.push(p); }
  const l = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 4), EMIT.green); l.position.set(0, 0.05, -0.16); root.add(l);
  root.scale.setScalar(3);
  return { root, spin };
}); }

/** VTOL quadplane: fixed wing, four lift rotors on booms, pusher prop, belly bombs. */
export function vtolDrone(): Model { return cached('vtol', () => {
  const k = new Kit();
  k.lathe([[0, -1.4], [0.22, -1.2], [0.3, 0], [0.25, 1.1], [0, 1.5]], MAT.droneGrey); k.parts[0].g.rotateX(Math.PI / 2);
  k.wing(0.55, 0.35, 2.4, 0.15, 0.05, MAT.droneGrey, 0.2, 0.15, 0.3);
  for (const x of [-0.9, 0.9]) k.box(0.08, 0.08, 2.4, MAT.gunmetal, x, 0.15, 0);
  k.wing(0.35, 0.25, 0.5, 0.1, 0.04, MAT.droneGrey, 0.9, 0.35, -1.1, false, 1.3); k.wing(0.35, 0.25, 0.5, 0.1, 0.04, MAT.droneGrey, -0.9, 0.35, -1.1, false, 1.3);
  k.cyl(0.07, 0.07, 0.5, MAT.olive, 0, -0.3, 0.2, Math.PI / 2, 0, 0, 8);
  const root = k.build(); const spin: THREE.Object3D[] = [];
  for (const [x, z] of [[-0.9, 1.1], [0.9, 1.1], [-0.9, -1.1], [0.9, -1.1]]) { const p = propeller(0.42); p.position.set(x, 0.24, z); nm(p, 'prop'); root.add(p); spin.push(p); }
  const pp = propeller(0.32); pp.rotation.x = Math.PI / 2; pp.position.set(0, 0, -1.5); nm(pp, 'prop'); root.add(pp); spin.push(pp);
  root.scale.setScalar(1.8);
  return { root, spin };
}); }

/** Incendiary loitering munition: red-striped delta with thermite canisters under the wings. */
export function fireDrone(): Model { return cached('firedrone', () => {
  const k = new Kit(); const red = MAT.fireRed;
  k.cyl(0.2, 0.24, 2.6, MAT.olive, 0, 0, 0, Math.PI / 2); k.cone(0.2, 0.5, red, 0, 0, 1.55, Math.PI / 2);
  k.wing(2.1, 0.25, 1.3, 1.5, 0.05, MAT.olive, 0.15, 0, 0.9);
  for (const x of [-0.75, 0.75]) { k.cyl(0.11, 0.11, 0.9, red, x, -0.14, 0.1, Math.PI / 2, 0, 0, 10); k.cone(0.11, 0.22, red, x, -0.14, 0.66, Math.PI / 2, 0, 0, 10); }
  for (const z of [0.6, -0.2]) k.cyl(0.215, 0.215, 0.14, MAT.amberPaint, 0, 0, z, Math.PI / 2);
  k.cyl(0.13, 0.15, 0.3, MAT.gunmetal, 0, 0, -1.4, Math.PI / 2);
  const root = k.build();
  const p = propeller(0.42); p.rotation.x = Math.PI / 2; p.position.set(0, 0, -1.6); nm(p, 'prop'); root.add(p);
  root.scale.setScalar(1.6);
  return { root, spin: [p] };
}); }

/** Cluster-munition rocket: segmented dispenser casing. */
export function clusterRocket(): Model { return cached('cluster', () => {
  const k = missileBody(5.2, 0.15, MAT.olive, MAT.darkSteel, 0.14);
  for (let i = 0; i < 5; i++) k.cyl(0.158, 0.158, 0.06, MAT.amberPaint, 0, 0, 1.6 - i * 0.45, Math.PI / 2, 0, 0, 12);
  return withFlame(k, 5.2, 0.13, 0.8);
}); }
/** Anti-radiation missile: slim body, mid-body delta wings, seeker band. */
export function antiRadMissile(): Model { return cached('arm', () => {
  const k = missileBody(4.2, 0.13, MAT.white, MAT.white, 0.2, true, false);
  k.wing(0.9, 0.2, 0.35, 0.55, 0.03, MAT.white, 0.13, 0, 0.6); k.wing(0.9, 0.2, 0.35, 0.55, 0.03, MAT.white, 0.0, 0.13, 0.6, false, Math.PI / 2);
  k.cyl(0.135, 0.135, 0.12, MAT.amberPaint, 0, 0, 1.2, Math.PI / 2, 0, 0, 12);
  return withFlame(k, 4.2, 0.12, 0.9);
}); }
/** Incendiary missile: bulbous thermite payload with red bands. */
export function fireMissile(): Model { return cached('firemissile', () => {
  const k = missileBody(5.6, 0.22, MAT.olive, MAT.darkSteel, 0.12);
  k.sphere(0.32, MAT.fireRed, 0, 0, 1.9, 1, 1, 1.6, 14);
  for (const z of [1.2, 0.8]) k.cyl(0.225, 0.225, 0.1, MAT.fireRed, 0, 0, z, Math.PI / 2, 0, 0, 12);
  return withFlame(k, 5.6, 0.2, 0.9);
}); }

// ---------------- AIRCRAFT (emergency, defence, enemy) ----------------
export type HeliKind = 'firehelo' | 'medevac' | 'policeheli' | 'gunship' | 'enemyheli';
/** Helicopter: pod fuselage, tail boom, spinning main + tail rotor; kit varies by role. */
export function helicopter(kind: HeliKind): Model { return cached('heli' + kind, () => {
  const paint = { firehelo: MAT.fireRed, medevac: MAT.white, policeheli: MAT.navy, gunship: MAT.olive, enemyheli: MAT.desertCamo }[kind];
  const k = new Kit(); const big = kind === 'firehelo' ? 1.25 : 1;
  k.sphere(1.6 * big, paint, 0, 0, 0.6, 1, 0.9, 1.9, 14); k.sphere(1.1 * big, MAT.glass, 0, 0.25, 2.3 * big, 0.95, 0.75, 0.9, 12);
  k.cyl(0.35, 0.55, 6.5 * big, paint, 0, 0.35, -3.8 * big, Math.PI / 2 - 0.05, 0, 0, 10); k.box(0.12, 1.6, 1.2, paint, 0, 1.1, -7 * big, 0.3);
  k.box(2.2, 0.12, 0.7, paint, 0, 0.5, -6.6 * big); for (const x of [-1, 1]) k.box(0.12, 0.12, 3.6, MAT.gunmetal, x * 1.1, -1.55, 0.6);
  k.cyl(0.25, 0.3, 0.7, MAT.gunmetal, 0, 1.6, 0.4);
  if (kind === 'gunship' || kind === 'enemyheli') { for (const x of [-1, 1]) { k.box(1.8, 0.15, 0.6, paint, x * 1.6, -0.2, 0.6); k.cyl(0.32, 0.32, 1.6, MAT.gunmetal, x * 2.4, -0.45, 0.6, Math.PI / 2, 0, 0, 8); } k.cyl(0.12, 0.12, 1.6, MAT.gunmetal, 0, -1.2, 3.2, Math.PI / 2); }
  if (kind === 'medevac') { k.box(0.05, 1, 1, MAT.red, 1.62, 0.1, 0.4); k.box(0.05, 1, 1, MAT.red, -1.62, 0.1, 0.4); }
  if (kind === 'policeheli') k.box(0.5, 0.4, 0.5, MAT.gunmetal, 0, -1.3, 2.2);
  const root = k.build(); const spin: THREE.Object3D[] = [];
  const rotor = new Kit(); rotor.box(13 * big, 0.08, 0.5, MAT.gunmetal); rotor.box(0.5, 0.08, 13 * big, MAT.gunmetal); const r = rotor.build(false);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(6.5 * big, 24), EMIT.propBlur); disc.rotation.x = -Math.PI / 2; r.add(disc); r.position.y = 2; nm(r, 'prop'); root.add(r); spin.push(r);
  const tr = new Kit(); tr.box(0.06, 2, 0.25, MAT.gunmetal); const t = tr.build(false); t.position.set(0.25, 1.1, -7.2 * big); t.rotation.z = Math.PI / 2; nm(t, 'tailrotor'); root.add(t);
  let flame: THREE.Object3D | undefined;
  if (kind === 'firehelo') { const b = new Kit(); b.cyl(0.03, 0.03, 18, MAT.gunmetal, 0, -9, 0); b.cyl(1.1, 0.8, 1.4, MAT.fireRed, 0, -18.5, 0, 0, 0, 0, 12); const bucket = b.build(); bucket.position.y = -1.5; nm(bucket, 'bucket'); root.add(bucket); flame = bucket; }
  if (kind === 'policeheli') { const beam = new THREE.Mesh(new THREE.ConeGeometry(14, 120, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff6d8, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); beam.position.set(0, -61, 2.2); nm(beam, 'beam'); root.add(beam); flame = beam; }
  const l = new THREE.Mesh(new THREE.SphereGeometry(0.25, 6, 4), kind === 'enemyheli' ? EMIT.red : EMIT.white); l.position.set(0, -1.7, 0); root.add(l);
  return { root, spin, flame };
}); }

/** Jet aircraft: fighter (twin tails, delta wing), air tanker (high-wing turbofan tanker) or enemy strike jet. */
export function jet(kind: 'fighter' | 'airtanker' | 'strikejet'): Model { return cached('jet' + kind, () => {
  const k = new Kit();
  if (kind === 'airtanker') {
    const p = MAT.fireRed; k.cyl(2.2, 2.2, 26, MAT.white, 0, 0, 0, Math.PI / 2, 0, 0, 14); k.sphere(2.2, MAT.white, 0, 0, 13, 1, 1, 1.6, 14); k.cone(2.2, 6, MAT.white, 0, 0.4, -16, -Math.PI / 2, 0, 0, 14);
    k.box(4.5, 0.4, 26, p, 0, -1.4, 0); k.wing(6, 2.5, 18, 3, 0.5, MAT.white, 1.6, 1.4, 2); k.wing(3.5, 1.8, 6, 2, 0.3, MAT.white, 0.6, 1.4, -14); k.box(0.4, 6, 4, p, 0, 4, -15);
    for (const x of [-7, 7]) k.cyl(1, 1, 4.5, MAT.gunmetal, x, -0.2, 2.8, Math.PI / 2, 0, 0, 12);
    k.box(3, 1.2, 10, p, 0, -2.4, 0); // retardant tank
  } else {
    const p = kind === 'fighter' ? MAT.droneGrey : MAT.desertCamo;
    k.lathe([[0, -8], [0.7, -7], [1.1, -2], [1, 3], [0.6, 6], [0, 8.5]], p); k.parts[0].g.rotateX(Math.PI / 2);
    k.sphere(0.75, MAT.glass, 0, 0.75, 3.8, 0.8, 0.7, 2.2, 10); k.wing(6.5, 1.2, 5.5, 4.2, 0.18, p, 0.6, 0, 1.5); k.wing(2.6, 0.9, 2.4, 1.4, 0.12, p, 0.5, 0, -5.5);
    for (const x of [-1, 1]) k.box(0.12, 2.6, 2.4, p, x * 1.2, 1.4, -5.8, 0, 0, x * 0.25);
    for (const x of [-3, 3]) k.cyl(0.15, 0.15, 3, MAT.white, x, -0.3, 1, Math.PI / 2, 0, 0, 6);
  }
  const root = k.build(); root.scale.setScalar(kind === 'airtanker' ? 1 : 1.1);
  const fl = new THREE.Mesh(new THREE.ConeGeometry(kind === 'airtanker' ? 0.8 : 0.7, 4, 10), EMIT.exhaust); fl.rotation.x = -Math.PI / 2; fl.position.set(0, 0, kind === 'airtanker' ? -19 : -10); nm(fl, 'flame'); root.add(fl);
  return { root, flame: fl };
}); }

// ---------------- GROUND COMBAT VEHICLES ----------------
export type ArmorKind = 'tank' | 'ifv' | 'truck' | 'spg';
/** Armoured vehicles: tank (turret + long gun), 8×8 IFV, troop truck, rocket artillery truck. Friendly = olive, enemy = sand. */
export function armor(kind: ArmorKind, enemy: boolean): Model { return cached('armor' + kind + enemy, () => {
  const p = enemy ? MAT.desertCamo : MAT.olive; const k = new Kit(); let yaw: THREE.Object3D | undefined;
  switch (kind) {
    case 'tank': k.box(3.6, 1.2, 7.4, p, 0, 1.1, 0); k.box(3.7, 0.9, 7.6, MAT.rubber, 0, 0.55, 0); k.box(3.4, 0.4, 1.2, p, 0, 1.4, 3.6, -0.4); break;
    case 'ifv': k.box(3, 1.6, 7.2, p, 0, 1.6, 0); k.box(3, 0.8, 1.6, p, 0, 1.4, 3.8, -0.6); break;
    case 'truck': k.box(2.5, 2.2, 2.4, p, 0, 1.7, 3); k.box(2.6, 2.6, 5.6, MAT.olive, 0, 2.1, -1.4); k.box(2.6, 0.2, 5.6, enemy ? MAT.desertCamo : MAT.olive, 0, 3.5, -1.4); break;
    case 'spg': k.box(2.5, 2.2, 2.4, p, 0, 1.7, 3.2); k.box(2.6, 0.9, 6, p, 0, 1.3, -1.2); break;
  }
  const root = k.build();
  const w = new Kit(); const L = kind === 'tank' ? 0 : 7, ax = kind === 'ifv' ? 4 : 3;
  if (L) for (let i = 0; i < ax; i++) { const z = -L / 2 + 1 + i * (L - 2) / (ax - 1); for (const x of [-1.3, 1.3]) w.cyl(0.6, 0.6, 0.5, MAT.rubber, x, 0.6, z, 0, 0, Math.PI / 2, 12); }
  if (L) root.add(w.build());
  const t = new Kit();
  if (kind === 'tank') { t.box(2.8, 1, 3.4, p, 0, 0.5, -0.3); t.cyl(0.13, 0.18, 6, MAT.gunmetal, 0, 0.6, 3.6, Math.PI / 2, 0, 0, 8); t.cyl(0.35, 0.35, 0.6, MAT.gunmetal, 0.8, 1.1, -0.8); }
  if (kind === 'ifv') { t.box(1.8, 0.8, 2, p, 0, 0.4, -0.3); t.cyl(0.07, 0.07, 3, MAT.gunmetal, 0, 0.5, 2, Math.PI / 2, 0, 0, 6); }
  if (kind === 'spg') { t.box(2.2, 1.4, 4, p, 0, 0.7, 0); for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) t.cyl(0.14, 0.14, 0.1, MAT.gunmetal, -0.75 + c * 0.5, 0.25 + r * 0.45, 2.02, Math.PI / 2, 0, 0, 6); }
  if (kind !== 'truck') { const tg = t.build(); tg.position.set(0, kind === 'tank' ? 1.7 : kind === 'ifv' ? 2.4 : 1.8, kind === 'spg' ? -1.5 : 0); nm(tg, 'turret'); root.add(tg); yaw = tg; if (kind === 'spg') tg.rotation.x = -0.5; }
  root.scale.setScalar(1.15);
  return { root, yaw };
}); }

/** Airbase: runway with markings, apron, hangars, control tower, helipads. */
export function airbase(): THREE.Group {
  const k = new Kit(); k.box(1400, 0.3, 60, MAT.asphaltPatch, 0, 0.15, 0); k.box(500, 0.3, 160, MAT.darkConcrete, 0, 0.15, 140);
  for (let x = -640; x < 640; x += 60) k.box(30, 0.05, 1.2, MAT.white, x, 0.32, 0);
  for (let i = 0; i < 4; i++) { k.box(60, 18, 44, MAT.grey, -180 + i * 80, 9, 230); k.cyl(30, 30, 44, MAT.offwhite, -180 + i * 80, 18, 230, Math.PI / 2, 0, 0, 16); }
  k.box(10, 28, 10, MAT.offwhite, 240, 14, 200); k.box(16, 6, 16, MAT.glass, 240, 30, 200);
  for (let i = 0; i < 6; i++) { k.cyl(9, 9, 0.4, MAT.darkConcrete, -200 + i * 70, 0.35, 110, 0, 0, 0, 20); k.box(8, 0.05, 1.2, MAT.amberPaint, -200 + i * 70, 0.6, 110); k.box(1.2, 0.05, 8, MAT.amberPaint, -200 + i * 70, 0.6, 110); }
  for (let i = 0; i < 6; i++) k.box(14, 3.2, 8, MAT.olive, -60 + (i % 3) * 30, 1.6, 180 + Math.floor(i / 3) * 14); // motor pool
  return k.build();
}
