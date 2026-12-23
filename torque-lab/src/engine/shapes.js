// Solid-modelling helpers for parts that will be cut open. A solid is any closed surface; a cavity is a
// closed surface facing inwards. Slicing through either leaves back faces, which the skin paints as cut metal.
import * as THREE from 'three';
import { PI, V, turned, ext, hole } from '../core/geo.js';

export const M4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1));

export function inward(g) {
  const n = g.attributes.normal, i = g.index;
  for (let k = 0; k < n.count; k++) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k));
  if (i) for (let k = 0; k < i.count; k += 3) { const t = i.getX(k); i.setX(k, i.getX(k + 1)); i.setX(k + 1, t); }
  else for (const at of Object.values(g.attributes)) { const s = at.itemSize; for (let k = 0; k < at.count; k += 3) for (let c = 0; c < s; c++) { const a = at.array[k * s + c]; at.array[k * s + c] = at.array[(k + 1) * s + c]; at.array[(k + 1) * s + c] = a; } }
  return g;
}
// Box whose faces can carry round holes: holes = { px: [[u, v, r]], ... } in face coordinates (z,y), (x,z) or (x,y).
export function drilledBox(b, mat, [x0, x1], [y0, y1], [z0, z1], holes = {}) {
  const face = (w0, w1, h0, h1, list, m) => {
    const s = new THREE.Shape(); s.moveTo(w0, h0).lineTo(w1, h0).lineTo(w1, h1).lineTo(w0, h1).closePath();
    for (const [u, v, r] of list || []) s.holes.push(hole(u, v, r));
    b.addM(new THREE.ShapeGeometry(s, 20), mat, m);
  };
  const flip = (l) => (l || []).map(([u, v, r]) => [-u, v, r]);
  face(x0, x1, y0, y1, holes.pz, M4(0, 0, z1));
  face(-x1, -x0, y0, y1, flip(holes.nz), M4(0, 0, z0, 0, PI));
  face(-z1, -z0, y0, y1, flip(holes.px), M4(x1, 0, 0, 0, PI / 2));
  face(z0, z1, y0, y1, holes.nx, M4(x0, 0, 0, 0, -PI / 2));
  face(x0, x1, -z1, -z0, (holes.py || []).map(([x, z, r]) => [x, -z, r]), M4(0, y1, 0, -PI / 2));
  face(x0, x1, z0, z1, holes.ny, M4(0, y0, 0, PI / 2));
}
// Parametric surface with regions left out, for ports and pin holes in curved walls.
export function patchSurface(fn, nu, nv, skip = () => false) {
  const pos = [], nor = [], uv = [], idx = [], p = V(), a = V(), c = V(), e = 1e-4;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv; fn(u, v, p); pos.push(p.x, p.y, p.z);
    fn(u + e, v, a); fn(u, v + (v > 0.5 ? -e : e), c); a.sub(p); c.sub(p); if (v > 0.5) c.negate(); a.cross(c).normalize(); nor.push(a.x, a.y, a.z); uv.push(u, v);
  }
  const at = (i, j) => j * (nu + 1) + i, mid = V();
  const tri = (x, y, z) => { mid.set(0, 0, 0); for (const k of [x, y, z]) { mid.x += pos[k * 3] / 3; mid.y += pos[k * 3 + 1] / 3; mid.z += pos[k * 3 + 2] / 3; } if (!skip(mid)) idx.push(x, y, z); };
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { tri(at(i, j), at(i + 1, j), at(i + 1, j + 1)); tri(at(i, j), at(i + 1, j + 1), at(i, j + 1)); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
// Closed ring or sleeve between two radii.
export const sleeve = (r0, r1, y0, y1, seg = 40) => turned([[r0, y0], [r1, y0], [r1, y1], [r0, y1], [r0, y0]], seg);
// Length of tube with a wall: outside, inside and both end faces.
export function duct(points, r1, r0, seg = 20, steps = 36) {
  const c = new THREE.CatmullRomCurve3(points.map((p) => V(...p)), false, 'centripetal');
  const out = new THREE.TubeGeometry(c, steps, r1, seg), inn = inward(new THREE.TubeGeometry(c, steps, r0, seg)), caps = [];
  for (const [t, s] of [[0, -1], [1, 1]]) { const g = new THREE.RingGeometry(r0, r1, seg); g.applyMatrix4(new THREE.Matrix4().compose(c.getPoint(t), new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), c.getTangent(t).multiplyScalar(s)), V(1, 1, 1))); caps.push(g); }
  return [out, inn, ...caps];
}
export function inset(pts, d) { // moves every edge of a counter-clockwise outline inwards by d
  const n = pts.length, line = pts.map((p, i) => { const q = pts[(i + 1) % n], L = Math.hypot(q[0] - p[0], q[1] - p[1]), nx = -(q[1] - p[1]) / L, ny = (q[0] - p[0]) / L; return [nx, ny, nx * p[0] + ny * p[1] + d]; });
  return pts.map((_, i) => { const a = line[(i + n - 1) % n], b = line[i], D = a[0] * b[1] - b[0] * a[1]; return Math.abs(D) < 1e-9 ? [pts[i][0] + a[0] * d, pts[i][1] + a[1] * d] : [(a[2] * b[1] - b[2] * a[1]) / D, (a[0] * b[2] - b[0] * a[2]) / D]; });
}
export function gear(N, tip, root, bore, depth, extra = []) {
  const p = []; for (let i = 0; i < N; i++) for (const [f, r] of [[0, root], [0.24, root], [0.40, tip], [0.60, tip], [0.76, root]]) { const a = ((i + f - 0.5) / N) * PI * 2; p.push([Math.sin(a) * r, Math.cos(a) * r]); }
  const s = new THREE.Shape(p.reverse().map(([x, y]) => new THREE.Vector2(x, y))); if (bore) s.holes.push(hole(0, 0, bore)); s.holes.push(...extra); return ext(s, depth, 0);
}
// Shortest loop round a set of pulleys, all on the inside. Circles are listed clockwise seen from the front.
export function loopPath(circles) {
  const n = circles.length, tan = [];
  for (let i = 0; i < n; i++) {
    const [x0, y0, r0] = circles[i], [x1, y1, r1] = circles[(i + 1) % n], dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
    const base = Math.atan2(dy, dx), a = base + Math.acos((r0 - r1) / L);   // contact normal, on the left of travel
    tan.push([a, [x0 + r0 * Math.cos(a), y0 + r0 * Math.sin(a)], [x1 + r1 * Math.cos(a), y1 + r1 * Math.sin(a)]]);
  }
  const seg = [];
  for (let i = 0; i < n; i++) {
    const [a0, p, q] = tan[i], next = tan[(i + 1) % n][0], [cx, cy, r] = circles[(i + 1) % n];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]); seg.push({ L, at: (s) => [p[0] + ((q[0] - p[0]) * s) / L, p[1] + ((q[1] - p[1]) * s) / L, a0] });
    let sweep = a0 - next; while (sweep < 0) sweep += PI * 2; while (sweep >= PI * 2) sweep -= PI * 2;
    seg.push({ L: sweep * r, at: (s) => { const a = a0 - s / r; return [cx + r * Math.cos(a), cy + r * Math.sin(a), a]; } });
  }
  const total = seg.reduce((s, q) => s + q.L, 0);
  return { length: total, at: (s) => { s = ((s % total) + total) % total; for (const q of seg) { if (s <= q.L) return q.at(s); s -= q.L; } return seg[0].at(0); } }; // x, y, angle of the outward normal
}
