// Every surface texture is generated here, in code. Nothing is downloaded.
import * as THREE from 'three';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export { rng };

// Tileable value noise on an n x n grid with cx by cy cells.
function valueNoise(n, cx, cy, seed) {
  const r = rng(seed);
  const g = new Float32Array(cx * cy).map(() => r());
  const out = new Float32Array(n * n);
  const s = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < n; y++) {
    const fy = (y / n) * cy, y0 = Math.floor(fy), ty = s(fy - y0);
    const a = (y0 % cy) * cx, b = ((y0 + 1) % cy) * cx;
    for (let x = 0; x < n; x++) {
      const fx = (x / n) * cx, x0 = Math.floor(fx), tx = s(fx - x0);
      const i = x0 % cx, j = (x0 + 1) % cx;
      const top = g[a + i] + (g[a + j] - g[a + i]) * tx;
      const bot = g[b + i] + (g[b + j] - g[b + i]) * tx;
      out[y * n + x] = top + (bot - top) * ty;
    }
  }
  return out;
}

function fbm(n, cx, cy, octaves, seed, gain = 0.5) {
  const out = new Float32Array(n * n);
  let amp = 1, sum = 0;
  for (let o = 0; o < octaves; o++) {
    const k = 1 << o;
    if (cx * k > n || cy * k > n) break;
    const v = valueNoise(n, cx * k, cy * k, seed + o * 101);
    for (let i = 0; i < out.length; i++) out[i] += v[i] * amp;
    sum += amp;
    amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= sum;
  return out;
}

function pack(n, fn, srgb) {
  const d = new Uint8Array(n * n * 4);
  const c = [0, 0, 0];
  for (let i = 0; i < n * n; i++) {
    fn(i, c, i % n, (i / n) | 0);
    d[i * 4] = Math.max(0, Math.min(255, c[0] * 255));
    d[i * 4 + 1] = Math.max(0, Math.min(255, c[1] * 255));
    d[i * 4 + 2] = Math.max(0, Math.min(255, c[2] * 255));
    d[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function normalFrom(h, n, strength) {
  return pack(n, (i, c, x, y) => {
    const l = h[y * n + ((x + n - 1) % n)], r = h[y * n + ((x + 1) % n)];
    const d = h[((y + n - 1) % n) * n + x], u = h[((y + 1) % n) * n + x];
    const nx = (l - r) * strength, ny = (d - u) * strength;
    const k = 1 / Math.hypot(nx, ny, 1);
    c[0] = nx * k * 0.5 + 0.5; c[1] = ny * k * 0.5 + 0.5; c[2] = k * 0.5 + 0.5;
  });
}
// Three reads roughness from green and metalness from blue.
const rough = (n, fn) => pack(n, (i, c, x, y) => { c[0] = 1; c[1] = fn(i, x, y); c[2] = 1; });

export function makeTextures() {
  const T = {};
  {
    // Epoxy-sealed concrete: mottled colour, polished lanes, tyre scuffs.
    const n = 1024, big = fbm(n, 5, 5, 6, 11, 0.55), fine = fbm(n, 90, 90, 3, 27), wear = fbm(n, 9, 4, 5, 53);
    T.floorMap = pack(n, (i, c) => {
      const m = 0.60 + (big[i] - 0.5) * 0.20 + (fine[i] - 0.5) * 0.07;
      const stain = Math.max(0, wear[i] - 0.60) * 0.55;
      c[0] = m * 1.0 - stain; c[1] = m * 0.995 - stain; c[2] = m * 0.965 - stain * 0.95;
    }, true);
    T.floorRough = rough(n, (i) => 0.24 + big[i] * 0.26 + Math.max(0, wear[i] - 0.52) * 0.8 + (fine[i] - 0.5) * 0.14);
    T.floorNormal = normalFrom(big.map((v, i) => v * 3 + fine[i] * 0.6), n, 0.7);
  }
  {
    // Painted 440 x 215 mm blockwork, two blocks by four courses per tile.
    const n = 512, grain = fbm(n, 60, 60, 3, 71), h = new Float32Array(n * n);
    const mortar = new Float32Array(n * n);
    for (let y = 0; y < n; y++) {
      const row = Math.floor((y / n) * 4), fy = (y / n) * 4 - row;
      for (let x = 0; x < n; x++) {
        const u = (x / n) * 2 + (row % 2) * 0.5, fx = u - Math.floor(u);
        const e = Math.min(Math.min(fx, 1 - fx) * 2.05, Math.min(fy, 1 - fy));
        const m = Math.max(0, 1 - e / 0.035);
        mortar[y * n + x] = m;
        h[y * n + x] = -m * m * 5 + grain[y * n + x] * 1.5;
      }
    }
    T.blockNormal = normalFrom(h, n, 0.55);
    T.blockMap = pack(n, (i, c) => { const v = 0.95 + (grain[i] - 0.5) * 0.06 - mortar[i] * 0.10; c[0] = c[1] = c[2] = v; }, true);
  }
  {
    // Brushed steel: noise stretched hard along one axis.
    const n = 512, a = valueNoise(n, 4, 256, 5), b = valueNoise(n, 9, 512, 6), cl = fbm(n, 4, 4, 4, 8);
    const h = a.map((v, i) => v * 0.6 + b[i] * 0.8);
    T.brushNormal = normalFrom(h, n, 0.55);
    T.brushRough = rough(n, (i) => 0.62 + (h[i] - 0.7) * 0.42 + (cl[i] - 0.5) * 0.35);
  }
  {
    // Honed bore: fine scratches crossing at a shallow angle, which hold the oil film.
    const n = 256, r = rng(17), a = Array.from({ length: n }, () => r()), b = Array.from({ length: n }, () => r()), h = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) h[y * n + x] = Math.max(a[(y * 2 + x) % n], b[(y * 2 - x + n) % n]);
    T.honeNormal = normalFrom(h, n, 0.35);
    T.honeNormal.repeat.set(5, 3);
  }
  {
    // Sand-cast surface for iron and rough aluminium.
    const n = 512, f = fbm(n, 70, 70, 3, 31, 0.7), l = fbm(n, 6, 6, 4, 32);
    T.castNormal = normalFrom(f.map((v, i) => v * 2.6 + l[i]), n, 0.85);
    T.castMap = pack(n, (i, c) => { const v = 0.80 + (l[i] - 0.5) * 0.42 + (f[i] - 0.5) * 0.22; c[0] = v; c[1] = v * 0.985; c[2] = v * 0.965; }, true);
    T.castRough = rough(n, (i) => 0.78 + (f[i] - 0.5) * 0.3 + (l[i] - 0.5) * 0.3);
  }
  {
    // Sprayed enamel: faint orange peel plus handling marks.
    const n = 512, p = fbm(n, 40, 40, 2, 41), s = fbm(n, 5, 7, 5, 42);
    T.paintNormal = normalFrom(p, n, 0.5);
    T.paintRough = rough(n, (i) => 0.80 + (s[i] - 0.5) * 0.75);
  }
  {
    // Edge-laminated maple.
    const n = 1024, r = rng(9), grain = fbm(n, 6, 150, 3, 61, 0.6), fig = fbm(n, 5, 22, 4, 62), strips = 14;
    const tone = Array.from({ length: strips * 4 }, () => 0.86 + r() * 0.2);
    const cut = Array.from({ length: strips }, () => r());
    const joint = new Float32Array(n * n);
    T.woodMap = pack(n, (i, c, x, y) => {
      const f = (y / n) * strips, s = Math.floor(f), u = (x / n + cut[s]) % 1;
      const seg = u < 0.45 ? 0 : 1;
      const v = tone[s * 4 + seg] * (0.80 + grain[i] * 0.22 + (fig[i] - 0.5) * 0.24);
      const e = Math.min(f - s, 1 - (f - s)), k = e < 0.03 ? 0.62 : 1;
      joint[i] = k;
      c[0] = 0.80 * v * k; c[1] = 0.615 * v * k; c[2] = 0.405 * v * k;
    }, true);
    T.woodRough = rough(n, (i) => 0.42 + grain[i] * 0.3 + (1 - joint[i]) * 0.5);
    T.woodNormal = normalFrom(grain.map((v, i) => v * 0.8 + joint[i] * 1.6), n, 0.7);
  }
  {
    // Perforated tool panel, one 25 mm pitch hole per tile.
    const n = 64, h = new Float32Array(n * n);
    const hole = (x, y) => Math.max(0, Math.min(1, (13 - Math.hypot(x - 31.5, y - 31.5)) / 1.5));
    for (let i = 0; i < h.length; i++) h[i] = -hole(i % n, (i / n) | 0) * 2;
    T.pegMap = pack(n, (i, c, x, y) => { const v = 1 - hole(x, y) * 0.93; c[0] = c[1] = c[2] = v; }, true);
    T.pegNormal = normalFrom(h, n, 0.8);
  }
  {
    // Anti-fatigue rubber: raised round studs.
    const n = 128, h = new Float32Array(n * n), g = fbm(n, 30, 30, 2, 91);
    for (let i = 0; i < h.length; i++) {
      const x = i % n, y = (i / n) | 0, d = Math.hypot((x % 64) - 31.5, (y % 64) - 31.5);
      h[i] = Math.max(0, Math.min(1, (20 - d) / 4)) * 2.5 + g[i] * 0.6;
    }
    T.studNormal = normalFrom(h, n, 0.8);
  }
  {
    // Soft contact shadow used under anything that stands on the floor.
    const n = 128;
    const d = new Uint8Array(n * n * 4);
    for (let i = 0; i < n * n; i++) {
      const x = Math.abs(((i % n) + 0.5) / n * 2 - 1), y = Math.abs((((i / n) | 0) + 0.5) / n * 2 - 1);
      const f = (t) => { const k = Math.max(0, Math.min(1, (1 - t) / 0.42)); return k * k * (3 - 2 * k); };
      d[i * 4 + 3] = 255 * f(x) * f(y);
    }
    const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    T.contact = t;
  }
  return T;
}

// Draws text or artwork onto a canvas texture (labels, displays, floor stencils).
export function canvasTexture(w, h, draw) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.redraw = (fn) => { fn(g, w, h); t.needsUpdate = true; };
  return t;
}
