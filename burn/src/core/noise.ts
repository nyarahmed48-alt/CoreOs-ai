import * as THREE from 'three/webgpu';

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Smooth 1D value noise, used for flicker. Never repeats within a session. */
export function noise1(x: number, seed = 0) {
  const i = Math.floor(x), f = x - i, h = (n: number) => {
    let v = Math.imul(n ^ (seed * 374761393), 668265263);
    v = Math.imul(v ^ (v >>> 13), 1274126177);
    return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
  };
  const u = f * f * (3 - 2 * f);
  return h(i) + (h(i + 1) - h(i)) * u;
}

/** Tileable 2D gradient-ish value noise on a lattice of `per` cells. */
export function tileNoise2(seed: number) {
  const r = rng(seed), P = new Float32Array(65536);
  for (let i = 0; i < P.length; i++) P[i] = r();
  const at = (x: number, y: number, px: number, py: number) => P[((((y % py) + py) % py) * 257 + (((x % px) + px) % px)) & 65535];
  const n = (x: number, y: number, px: number, py: number) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = at(ix, iy, px, py), b = at(ix + 1, iy, px, py), c = at(ix, iy + 1, px, py), d = at(ix + 1, iy + 1, px, py);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  return (u: number, v: number, fx: number, fy = fx, oct = 4, gain = 0.5) => {
    let s = 0, a = 1, w = 0;
    for (let o = 0; o < oct; o++) {
      s += a * n(u * fx + o * 17, v * fy + o * 31, fx, fy); w += a; a *= gain; fx *= 2; fy *= 2;
    }
    return s / w;
  };
}

/**
 * Tileable 3D noise volume. rgb = divergence-free curl noise (turbulence and detail
 * warping), a = fbm value (erosion of flame and smoke edges).
 */
export function makeNoiseVolume(size = 48): THREE.Data3DTexture {
  const r = rng(4242), lat = (n: number) => { const a = new Float32Array(n * n * n); for (let i = 0; i < a.length; i++) a[i] = r() * 2 - 1; return a; };
  const field = (per: number) => {
    const L = lat(per), f = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
    return (x: number, y: number, z: number) => {
      const X = x * per, Y = y * per, Z = z * per, i = Math.floor(X), j = Math.floor(Y), k = Math.floor(Z);
      const u = f(X - i), v = f(Y - j), w = f(Z - k);
      const g = (a: number, b: number, c: number) => L[(((c % per) + per) % per) * per * per + (((b % per) + per) % per) * per + (((a % per) + per) % per)];
      const l = (a: number, b: number, t: number) => a + (b - a) * t;
      return l(l(l(g(i, j, k), g(i + 1, j, k), u), l(g(i, j + 1, k), g(i + 1, j + 1, k), u), v),
        l(l(g(i, j, k + 1), g(i + 1, j, k + 1), u), l(g(i, j + 1, k + 1), g(i + 1, j + 1, k + 1), u), v), w);
    };
  };
  const oct = () => { const a = field(6), b = field(12), c = field(24); return (x: number, y: number, z: number) => a(x, y, z) + 0.5 * b(x, y, z) + 0.25 * c(x, y, z); };
  const n3 = size ** 3, pots = [oct(), oct(), oct(), oct()].map((fn) => {
    const o = new Float32Array(n3);
    for (let z = 0, q = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) o[q++] = fn(x / size, y / size, z / size);
    return o;
  });
  const at = (a: Float32Array, x: number, y: number, z: number) => a[((z + size) % size) * size * size + ((y + size) % size) * size + ((x + size) % size)];
  const cx = new Float32Array(n3 * 3); let m = 0;
  for (let z = 0, q = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++, q++) {
    const dx = (a: Float32Array) => at(a, x + 1, y, z) - at(a, x - 1, y, z), dy = (a: Float32Array) => at(a, x, y + 1, z) - at(a, x, y - 1, z), dz = (a: Float32Array) => at(a, x, y, z + 1) - at(a, x, y, z - 1);
    const [A, B, C] = pots;
    cx[q * 3] = dy(C) - dz(B); cx[q * 3 + 1] = dz(A) - dx(C); cx[q * 3 + 2] = dx(B) - dy(A);
    m = Math.max(m, Math.abs(cx[q * 3]), Math.abs(cx[q * 3 + 1]), Math.abs(cx[q * 3 + 2]));
  }
  const d = new Uint8Array(n3 * 4), sc = 1.6 / m, b8 = (v: number) => Math.max(0, Math.min(255, Math.round((v * 0.5 + 0.5) * 255)));
  for (let q = 0; q < n3; q++) {
    for (let c = 0; c < 3; c++) d[q * 4 + c] = b8(cx[q * 3 + c] * sc);
    d[q * 4 + 3] = b8(pots[3][q] * 0.95);
  }
  const t = new THREE.Data3DTexture(d, size, size, size);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}
