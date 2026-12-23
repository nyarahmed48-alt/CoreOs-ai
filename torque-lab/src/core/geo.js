// Geometry kit: small primitives with real chamfers, plus a builder that merges
// everything sharing a material so each machine costs only a few draw calls.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAT } from './materials.js';

export const PI = Math.PI;
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
export function rbox(w, h, d, r = 0.004) {
  return new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w * 0.49, h * 0.49, d * 0.49));
}
export const cyl = (r, h, seg = 24, r2 = r) => new THREE.CylinderGeometry(r, r2, h, seg);
export const tubeWall = (r, h, seg = 32) => new THREE.CylinderGeometry(r, r, h, seg, 1, true);
export const torus = (R, r, seg = 40, tube = 10, arc = PI * 2) => new THREE.TorusGeometry(R, r, tube, seg, arc);
export const ball = (r, a = 20, b = 14) => new THREE.SphereGeometry(r, a, b);
export function pipe(points, r, radial = 10, steps = 0, closed = false) {
  const c = new THREE.CatmullRomCurve3(points.map((p) => V(...p)), closed, 'centripetal');
  return new THREE.TubeGeometry(c, steps || points.length * 8, r, radial, closed);
}

// Turned part: profile of [radius, y] points revolved about y, crisp at every corner.
export function turned(profile, seg = 32) {
  const pos = [], nor = [], uv = [], idx = [];
  for (let k = 0; k < profile.length - 1; k++) {
    const [r0, y0] = profile[k], [r1, y1] = profile[k + 1];
    const dr = r1 - r0, dy = y1 - y0, L = Math.hypot(dr, dy);
    if (L < 1e-7) continue;
    const nr = dy / L, ny = -dr / L, base = pos.length / 3;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * PI * 2, c = Math.cos(a), s = Math.sin(a);
      pos.push(r0 * s, y0, r0 * c, r1 * s, y1, r1 * c);
      nor.push(nr * s, ny, nr * c, nr * s, ny, nr * c);
      uv.push(i / seg, 0, i / seg, 1);
    }
    for (let i = 0; i < seg; i++) {
      const a = base + i * 2;
      if (r0 > 1e-7) idx.push(a, a + 2, a + 1);
      if (r1 > 1e-7) idx.push(a + 1, a + 2, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// Extruded shape centred on its own thickness (along z).
export function ext(shape, depth, bevel = 0, curve = 12) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel,
    bevelOffset: -bevel, bevelSegments: 2, curveSegments: curve,
  });
  g.translate(0, 0, -depth / 2 + bevel);
  return g;
}
export function poly(points, holes = []) {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const h of holes) s.holes.push(h);
  return s;
}
export function hole(x, y, r) {
  const p = new THREE.Path();
  p.absarc(x, y, r, 0, PI * 2, true);
  return p;
}
export function roundRect(w, h, r, cx = 0, cy = 0) {
  const s = new THREE.Shape(), x = cx - w / 2, y = cy - h / 2;
  s.moveTo(x + r, y).lineTo(x + w - r, y).absarc(x + w - r, y + r, r, -PI / 2, 0)
    .lineTo(x + w, y + h - r).absarc(x + w - r, y + h - r, r, 0, PI / 2)
    .lineTo(x + r, y + h).absarc(x + r, y + h - r, r, PI / 2, PI)
    .lineTo(x, y + r).absarc(x + r, y + r, r, PI, PI * 1.5);
  return s;
}

// World-scale UVs: project each vertex along its dominant normal axis.
function boxUV(g, tile) {
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); }
    else if (ax >= az) { u = p.getZ(i); v = p.getY(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u / tile; uv[i * 2 + 1] = v / tile;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

// Unit fasteners: head sits on y = 0, one unit across the flats.
let FAST = null;
function fasteners() {
  if (FAST) return FAST;
  const flange = turned([[0, 0.02], [0.72, 0.02], [0.72, 0.1], [0.6, 0.16], [0, 0.16]].map(([r, y]) => [r, y]), 20);
  const head = new THREE.CylinderGeometry(0.577, 0.577, 0.62, 6); head.translate(0, 0.42, 0);
  const crown = new THREE.CylinderGeometry(0.44, 0.52, 0.06, 18); crown.translate(0, 0.76, 0);
  const strip = (g) => { const h = g.index ? g : g; return h; };
  FAST = {
    hex: mergeGeometries([strip(flange), strip(head), strip(crown)]),
    cap: turned([[0.75, 0], [0.75, 0.88], [0.68, 0.95], [0.4, 0.95], [0.34, 0.4], [0, 0.4]], 18),
    rivet: turned([[0.5, 0], [0.46, 0.16], [0.3, 0.27], [0, 0.31]], 12),
  };
  return FAST;
}

const _m = new THREE.Matrix4(), _e = new THREE.Euler(), _q = new THREE.Quaternion(), _p = V(), _s = V(1, 1, 1), _up = V(0, 1, 0);

export class Builder {
  constructor() { this.parts = new Map(); this.fast = new Map(); }

  add(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(1, 1, 1));
    return this.addM(geo, mat, _m);
  }
  addM(geo, mat, matrix) {
    const m = typeof mat === 'string' ? MAT[mat] : mat;
    if (!m) throw new Error('Unknown material ' + mat);
    geo.applyMatrix4(matrix);
    if (m.userData.tile) boxUV(geo, m.userData.tile);
    if (!geo.index) {
      const n = geo.attributes.position.count, a = new Uint32Array(n);
      for (let i = 0; i < n; i++) a[i] = i;
      geo.setIndex(new THREE.BufferAttribute(a, 1));
    }
    if (!this.parts.has(m)) this.parts.set(m, []);
    this.parts.get(m).push(geo);
    return this;
  }
  // Bar of rectangular or round section between two points.
  beam(a, b, w, h, mat) {
    const A = V(...a), B = V(...b), d = B.clone().sub(A), L = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize());
    return this.addM(rbox(w, L, h, 0.003), mat, new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), q, V(1, 1, 1)));
  }
  rod(a, b, r, mat, seg = 14) {
    const A = V(...a), B = V(...b), d = B.clone().sub(A), L = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize());
    return this.addM(cyl(r, L, seg), mat, new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), q, V(1, 1, 1)));
  }
  // Instanced fastener. dir is the direction the head points; size is across flats in metres.
  bolt(type, x, y, z, dir, size, mat = 'steel', spin = 0) {
    const key = type + '|' + mat;
    if (!this.fast.has(key)) this.fast.set(key, []);
    const q = new THREE.Quaternion().setFromUnitVectors(_up, V(...dir).normalize());
    if (spin) q.multiply(new THREE.Quaternion().setFromAxisAngle(_up, spin));
    this.fast.get(key).push(new THREE.Matrix4().compose(V(x, y, z), q, V(size, size, size)));
    return this;
  }
  build(into = new THREE.Group(), shadow = true) {
    for (const [mat, list] of this.parts) {
      const g = list.length > 1 ? mergeGeometries(list) : list[0];
      if (!g) throw new Error('Merge failed for ' + mat.name);
      if (list.length > 1) list.forEach((x) => x.dispose());
      const mesh = new THREE.Mesh(g, mat);
      const flat = mat.transparent;
      mesh.castShadow = shadow && !flat;
      mesh.receiveShadow = !flat;
      into.add(mesh);
    }
    for (const [key, list] of this.fast) {
      const [type, mat] = key.split('|');
      const im = new THREE.InstancedMesh(fasteners()[type], MAT[mat], list.length);
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.castShadow = shadow; im.receiveShadow = true;
      im.computeBoundingSphere(); im.computeBoundingBox();
      into.add(im);
    }
    this.parts.clear(); this.fast.clear();
    return into;
  }
}

// Soft dark patch that grounds an object on the floor (works at every quality level).
export function contactPatch(w, d, x = 0, z = 0, y = 0.0025) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), MAT.contact);
  m.rotation.x = -PI / 2; m.position.set(x, y, z); m.renderOrder = 1;
  m.userData.noPick = true;
  return m;
}
