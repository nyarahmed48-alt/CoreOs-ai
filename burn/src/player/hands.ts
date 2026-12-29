import * as THREE from 'three/webgpu';
import { T, type N } from '../core/tsl';
import { bumpField } from '../burn/burnShader';
const { positionLocal, normalView, vec3, vec4, texture3D, mix, smoothstep, attribute, float, sin, fract } = T;

type P3 = [number, number, number];
interface Bone { a: P3; b: P3; ra: number; rb: number; k: number; sleeve?: boolean }

/** Distance to a tapered capsule. */
const bone = (x: number, y: number, z: number, o: Bone) => {
  const bx = o.b[0] - o.a[0], by = o.b[1] - o.a[1], bz = o.b[2] - o.a[2], px = x - o.a[0], py = y - o.a[1], pz = z - o.a[2];
  const t = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (o.ra + (o.rb - o.ra) * t);
};
const blend = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

/** Meshes a smooth blend of bones with surface nets, so fingers grow out of the palm without seams. */
function skin(bones: Bone[], h = 0.0029): THREE.BufferGeometry {
  const lo = [9, 9, 9], hi = [-9, -9, -9];
  for (const o of bones) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], o.a[i] - o.ra, o.b[i] - o.rb); hi[i] = Math.max(hi[i], o.a[i] + o.ra, o.b[i] + o.rb); }
  for (let i = 0; i < 3; i++) { lo[i] -= h * 2.5; hi[i] += h * 2.5; }
  const n = lo.map((l, i) => Math.ceil((hi[i] - l) / h) + 1), [nx, ny, nz] = n;
  const f = (x: number, y: number, z: number) => { let d = 9, s = 9; for (const o of bones) { const q = bone(x, y, z, o); if (o.sleeve) s = Math.min(s, q); else d = d > 8 ? q : blend(d, q, o.k); } return Math.min(d, s); };
  const D = new Float32Array(nx * ny * nz), id = (x: number, y: number, z: number) => x + y * nx + z * nx * ny;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) D[id(x, y, z)] = f(lo[0] + x * h, lo[1] + y * h, lo[2] + z * h);
  const pos: number[] = [], nor: number[] = [], slv: number[] = [], idx: number[] = [], at = new Int32Array(D.length).fill(-1), e = 0.0008;
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    let sx = 0, sy = 0, sz = 0, c = 0;
    for (let a = 0; a < 8; a++) for (let q = 0; q < 3; q++) { if (a >> q & 1) continue; const b = a | (1 << q), da = D[id(x + (a & 1), y + (a >> 1 & 1), z + (a >> 2))], db = D[id(x + (b & 1), y + (b >> 1 & 1), z + (b >> 2))]; if (da < 0 === db < 0) continue; const t = da / (da - db); sx += (a & 1) + (q === 0 ? t : 0); sy += (a >> 1 & 1) + (q === 1 ? t : 0); sz += (a >> 2) + (q === 2 ? t : 0); c++; }
    if (!c) continue;
    const X = lo[0] + (x + sx / c) * h, Y = lo[1] + (y + sy / c) * h, Z = lo[2] + (z + sz / c) * h; at[id(x, y, z)] = pos.length / 3; pos.push(X, Y, Z);
    const g = new THREE.Vector3(f(X + e, Y, Z) - f(X - e, Y, Z), f(X, Y + e, Z) - f(X, Y - e, Z), f(X, Y, Z + e) - f(X, Y, Z - e)).normalize(); nor.push(g.x, g.y, g.z);
    let ds = 9, dh = 9; for (const o of bones) { const q = bone(X, Y, Z, o); if (o.sleeve) ds = Math.min(ds, q); else dh = Math.min(dh, q); } slv.push(ds < dh ? 1 : 0);
  }
  const step = [1, nx, nx * ny];
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) { const i = id(x, y, z); for (let q = 0; q < 3; q++) { const a = D[i] < 0, b = D[i + step[q]] < 0; if (a === b) continue; const u = step[(q + 1) % 3], v = step[(q + 2) % 3], A = at[i - u - v], B = at[i - v], C = at[i], E = at[i - u]; a ? idx.push(A, B, C, A, C, E) : idx.push(A, C, B, A, E, C); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aSleeve', new THREE.Float32BufferAttribute(slv, 1)); g.setIndex(idx); return g;
}

const chain = (p: P3[], r: number[], k: number): Bone[] => p.slice(1).map((b, i) => ({ a: p[i], b, ra: r[i], rb: r[i + 1], k }));

/** Right hand: thumb and forefinger pinch at the origin, the other fingers curl away. */
export function pinchHand() {
  const W: P3 = [0.064, -0.082, 0.088], K: P3[] = [[0.036, -0.013, 0.030], [0.047, -0.030, 0.021], [0.055, -0.046, 0.018], [0.061, -0.060, 0.020]];
  return skin([
    ...K.map((k): Bone => ({ a: W, b: k, ra: 0.0195, rb: 0.0125, k: 0.02 })), { a: [0.05, -0.05, 0.058], b: [0.062, -0.07, 0.056], ra: 0.018, rb: 0.018, k: 0.02 },
    ...chain([K[0], [0.013, 0.017, 0.002], [-0.001, 0.0125, -0.0085], [-0.002, 0.0015, -0.0082]], [0.0118, 0.0102, 0.0088, 0.0076], 0.006),
    ...chain([K[1], [0.018, -0.011, -0.013], [0.007, -0.024, -0.002], [0.017, -0.031, 0.012]], [0.0118, 0.0104, 0.0092, 0.008], 0.004),
    ...chain([K[2], [0.028, -0.032, -0.013], [0.016, -0.042, 0.001], [0.027, -0.048, 0.013]], [0.0112, 0.0099, 0.0088, 0.0077], 0.004),
    ...chain([K[3], [0.039, -0.051, -0.007], [0.028, -0.059, 0.005], [0.037, -0.062, 0.015]], [0.0101, 0.0088, 0.0078, 0.0068], 0.004),
    ...chain([[0.05, -0.052, 0.062], [0.033, -0.034, 0.046], [0.012, -0.016, 0.026], [0.0005, -0.0015, 0.0098]], [0.0165, 0.0132, 0.0112, 0.0086], 0.007),
    { a: W, b: [0.088, -0.135, 0.15], ra: 0.025, rb: 0.028, k: 0.02 }, { a: [0.077, -0.112, 0.122], b: [0.15, -0.27, 0.31], ra: 0.036, rb: 0.052, k: 0.01, sleeve: true },
  ]);
}

/** Left hand around a matchbox centred at the origin: fingers behind it, thumb on the label. */
export function boxHand() {
  const W: P3 = [-0.052, -0.108, 0.052], K: P3[] = [[-0.036, -0.043, -0.014], [-0.017, -0.050, -0.020], [0.002, -0.054, -0.019], [0.018, -0.056, -0.013]];
  return skin([
    ...K.map((k): Bone => ({ a: W, b: k, ra: 0.0195, rb: 0.0125, k: 0.02 })), { a: [-0.03, -0.07, 0.012], b: [-0.012, -0.075, 0.01], ra: 0.018, rb: 0.017, k: 0.02 },
    ...chain([K[0], [-0.03, -0.012, -0.026], [-0.024, 0.008, -0.0185]], [0.0116, 0.0102, 0.0082], 0.004), ...chain([K[1], [-0.009, -0.012, -0.029], [-0.004, 0.012, -0.0185]], [0.0118, 0.0104, 0.0084], 0.004),
    ...chain([K[2], [0.013, -0.018, -0.028], [0.0165, 0.006, -0.0182]], [0.0112, 0.01, 0.008], 0.004), ...chain([K[3], [0.031, -0.028, -0.022], [0.035, -0.006, -0.0172]], [0.01, 0.0088, 0.0072], 0.004),
    ...chain([[-0.046, -0.078, 0.034], [-0.043, -0.045, 0.034], [-0.029, -0.016, 0.0255], [-0.015, -0.002, 0.0185]], [0.0165, 0.0134, 0.0113, 0.0088], 0.007),
    { a: W, b: [-0.08, -0.17, 0.11], ra: 0.025, rb: 0.028, k: 0.02 }, { a: [-0.066, -0.14, 0.082], b: [-0.15, -0.31, 0.27], ra: 0.036, rb: 0.052, k: 0.01, sleeve: true },
  ]);
}

/** Worn leather glove and a wool sleeve. */
export function gloveMaterial(noise: THREE.Data3DTexture) {
  const m = new THREE.MeshStandardNodeMaterial(), p = positionLocal, s = attribute('aSleeve', 'float');
  const n = (k: number) => texture3D(noise, p.mul(k), 0).a, wear = n(9), fine = (q: N) => texture3D(noise, q.mul(62), 0).a;
  const leather = mix(vec3(0.115, 0.078, 0.052), vec3(0.2, 0.142, 0.096), smoothstep(0.3, 0.75, wear.mul(0.6).add(n(38).mul(0.4))));
  const rib = sin(p.x.add(p.y.mul(0.35)).mul(1500)).mul(sin(p.z.sub(p.y).mul(900))).mul(0.5).add(0.5), wool = mix(vec3(0.028, 0.036, 0.034), vec3(0.075, 0.09, 0.08), rib.mul(0.5).add(fract(n(90).mul(3)).mul(0.5)));
  m.colorNode = vec4(mix(leather, wool, s), 1); m.roughnessNode = mix(mix(0.74, 0.56, wear), float(0.97), s); m.metalnessNode = float(0);
  m.normalNode = bumpField((q: N) => fine(q).mul(0.00016).add(texture3D(noise, q.mul(vec3(11, 26, 11)), 0).a.mul(0.0007)), p, normalView);
  return m;
}
