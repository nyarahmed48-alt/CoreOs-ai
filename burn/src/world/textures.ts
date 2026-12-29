import * as THREE from 'three/webgpu';
import { tileNoise2, smooth, lerp, clamp01, rng } from '../core/noise';

export interface PBR { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture; }
type RGB = [number, number, number];

/** Scanned CC0 surfaces from Poly Haven, stored in public/textures. The baked ones below stand in if a file is missing. */
const photos: Partial<Record<'bark' | 'ground' | 'rock', PBR>> = {};
export async function loadPhotos(r: { getMaxAnisotropy(): number }) {
  const L = new THREE.TextureLoader(), aniso = Math.min(8, r.getMaxAnisotropy());
  await Promise.all((['bark', 'ground', 'rock'] as const).map(async (n) => {
    try {
      const [map, normalMap, roughnessMap] = await Promise.all(['map', 'normal', 'rough'].map((k) => L.loadAsync(`${import.meta.env.BASE_URL}textures/${n}_${k}.jpg`))); map.colorSpace = THREE.SRGBColorSpace;
      for (const t of [map, normalMap, roughnessMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; } photos[n] = { map, normalMap, roughnessMap };
    } catch { console.info(`${n} texture not found, using the generated one`); }
  }));
}

/** Bakes a tileable PBR set from a height function and a colour function (sRGB 0..1). */
function bake(size: number, strength: number, height: (u: number, v: number) => number, color: (u: number, v: number, h: number) => RGB, rough: (h: number, u: number, v: number) => number): PBR {
  const H = new Float32Array(size * size), c = new Uint8Array(size * size * 4), n = new Uint8Array(size * size * 4), r = new Uint8Array(size * size * 4);
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) H[i] = height(x / size, y / size);
  const at = (x: number, y: number) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const h = H[i], u = x / size, v = y / size, k = color(u, v, h), o = i * 4;
    // cavity darkening stands in for baked occlusion
    const ao = clamp01(1 - (at(x + 3, y) + at(x - 3, y) + at(x, y + 3) + at(x, y - 3) - 4 * h) * 0.9);
    for (let q = 0; q < 3; q++) c[o + q] = clamp01(k[q] * (0.45 + 0.55 * ao)) * 255; c[o + 3] = 255;
    const dx = (at(x - 1, y) - at(x + 1, y)) * strength, dy = (at(x, y - 1) - at(x, y + 1)) * strength, l = Math.hypot(dx, dy, 1);
    n[o] = (dx / l * 0.5 + 0.5) * 255; n[o + 1] = (dy / l * 0.5 + 0.5) * 255; n[o + 2] = (1 / l * 0.5 + 0.5) * 255; n[o + 3] = 255;
    r[o] = r[o + 1] = r[o + 2] = clamp01(rough(h, u, v)) * 255; r[o + 3] = 255;
  }
  const mk = (d: Uint8Array, srgb: boolean) => {
    const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
  };
  return { map: mk(c, true), normalMap: mk(n, false), roughnessMap: mk(r, false) };
}
const mix3 = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

export function barkTexture(size = 512): PBR {
  if (photos.bark) return photos.bark;
  const a = tileNoise2(1), b = tileNoise2(2), c = tileNoise2(3);
  // plates split by long wandering furrows (v runs along the trunk)
  const h = (u: number, v: number) => {
    const wu = u + (a(u, v, 3, 5, 3) - 0.5) * 0.16;
    const f1 = Math.abs(b(wu, v, 9, 3, 2) - 0.5) * 2, f2 = Math.abs(c(wu, v, 18, 7, 3) - 0.5) * 2, x = Math.abs(a(u, v + wu * 0.2, 5, 16, 2) - 0.5) * 2;
    const plate = smooth(0.02, 0.36, f1) * 0.62 + smooth(0.0, 0.3, f2) * 0.24 + smooth(0, 0.12, x) * 0.14;
    return plate * 0.85 + a(u, v, 48, 32, 3) * 0.2;
  };
  return bake(size, 5.5, h, (u, v, k) => {
    const m = c(u, v, 5, 4, 4), g = smooth(0.58, 0.75, b(u, v, 7, 5, 4)) * smooth(0.55, 0.8, k);
    let col = mix3([0.13, 0.095, 0.07], [0.44, 0.355, 0.275], smooth(0.1, 0.95, k) * (0.65 + m * 0.6));
    col = mix3(col, [0.36, 0.4, 0.3], g * 0.4); return col;
  }, (k) => 0.95 - k * 0.12);
}

export function woodEndTexture(size = 256): PBR {
  const a = tileNoise2(11), b = tileNoise2(12);
  const ring = (u: number, v: number) => { const x = u - 0.49, y = v - 0.52, r = Math.hypot(x, y) + (a(u, v, 4, 4, 3) - 0.5) * 0.06; return { r, k: Math.sin(r * 150 + a(u, v, 3) * 3) * 0.5 + 0.5, th: Math.atan2(y, x) }; };
  return bake(size, 2.4, (u, v) => { const q = ring(u, v), cr = Math.abs(Math.sin(q.th * 2.5 + b(u, v, 4) * 1.4)); return q.k * 0.25 + 0.6 - (cr < 0.035 && q.r > 0.06 ? 0.5 : 0) + b(u, v, 40) * 0.12; },
    (u, v, h) => { const q = ring(u, v); return mix3(mix3([0.42, 0.29, 0.18], [0.72, 0.56, 0.38], q.k * 0.5 + h * 0.4), [0.2, 0.14, 0.1], smooth(0.42, 0.49, q.r)); }, () => 0.86);
}

export function groundTexture(size = 1024): PBR {
  if (photos.ground) return photos.ground;
  const a = tileNoise2(21), b = tileNoise2(22), c = tileNoise2(23), r = rng(77);
  // scattered pine needles and crumbs drawn straight into the height field
  const N = new Float32Array(size * size), tint = new Float32Array(size * size);
  for (let i = 0; i < size * 7; i++) {
    let x = r() * size, y = r() * size; const an = r() * 6.283, l = 14 + r() * 24, k = 0.35 + r() * 0.55, bend = (r() - 0.5) * 0.03; let q = an;
    for (let s = 0; s < l; s++) { q += bend; x += Math.cos(q); y += Math.sin(q); const o = (((y | 0) + size) % size) * size + (((x | 0) + size) % size); N[o] = Math.max(N[o], k); tint[o] = 0.3 + r() * 0.1 + k * 0.6; }
  }
  return bake(size, 3.2, (u, v) => { const o = ((v * size) | 0) * size + ((u * size) | 0); const st = smooth(0.8, 0.86, c(u, v, 40, 40, 2)); return a(u, v, 8, 8, 5) * 0.55 + b(u, v, 64, 64, 2) * 0.22 + N[o] * 0.32 + st * 0.3; },
    (u, v, h) => {
      const o = ((v * size) | 0) * size + ((u * size) | 0), m = b(u, v, 5, 5, 4), st = smooth(0.8, 0.86, c(u, v, 40, 40, 2));
      let col = mix3([0.17, 0.13, 0.095], [0.36, 0.29, 0.21], clamp01(h * 0.9 + (m - 0.5) * 0.6));
      col = mix3(col, [0.25, 0.27, 0.14], smooth(0.55, 0.75, m) * 0.5); if (N[o]) col = mix3(col, [0.5, 0.36, 0.2], tint[o] * 0.75); return mix3(col, [0.42, 0.4, 0.37], st * 0.7);
    }, (h) => 0.98 - h * 0.1);
}

export function rockTexture(size = 512): PBR {
  if (photos.rock) return photos.rock;
  const a = tileNoise2(31), b = tileNoise2(32), c = tileNoise2(33);
  return bake(size, 4.5, (u, v) => a(u, v, 5, 5, 6, 0.55) * 0.8 + (1 - Math.abs(b(u, v, 7, 7, 4) - 0.5) * 2) * 0.3, (u, v, h) => {
    const m = b(u, v, 4, 4, 5), l = smooth(0.62, 0.72, c(u, v, 12, 12, 4)); return mix3(mix3([0.2, 0.195, 0.19], [0.5, 0.48, 0.45], h * 0.8 + (m - 0.5) * 0.5), [0.42, 0.44, 0.32], l * 0.45);
  }, (h) => 0.92 - h * 0.12);
}

export function paintTexture(size = 512, base: RGB = [0.1, 0.23, 0.33]): PBR {
  const a = tileNoise2(41), b = tileNoise2(42), c = tileNoise2(43);
  const rust = (u: number, v: number) => smooth(0.6, 0.68, a(u, v, 6, 6, 5) + (c(u, v, 40, 6, 2) - 0.5) * 0.12);
  return bake(size, 2.2, (u, v) => { const r = rust(u, v); return 0.6 - r * 0.18 + r * b(u, v, 60, 60, 3) * 0.3 + b(u, v, 7, 7, 3) * 0.1; }, (u, v) => {
    const r = rust(u, v), w = b(u, v, 9, 9, 5), str = smooth(0.6, 0.8, c(u, v, 34, 3, 3)); let col = mix3(base, [base[0] * 1.5 + 0.06, base[1] * 1.35 + 0.06, base[2] * 1.25 + 0.06], w * 0.8); col = mix3(col, [0.2, 0.13, 0.09], str * 0.35);
    return mix3(col, mix3([0.17, 0.085, 0.05], [0.36, 0.21, 0.125], b(u, v, 22, 22, 4)), r);
  }, (_h, u, v) => lerp(0.42 + b(u, v, 12) * 0.2, 0.93, rust(u, v)));
}

/** Canvas alpha card of a pine branch: many needles on a drooping twig. */
export function pineBranchTexture(size = 512): THREE.Texture {
  const c = document.createElement('canvas'); c.width = size; c.height = size; const g = c.getContext('2d')!, r = rng(5), S = size / 512;
  g.scale(S, S); g.lineCap = 'round';
  const needles = (x: number, y: number, an: number, len: number, dens: number) => {
    for (let t = 0; t < 1; t += dens) {
      const px = x + Math.cos(an) * len * t, py = y + Math.sin(an) * len * t;
      for (const s of [-1, 1]) {
        const a = an + s * (0.5 + r() * 0.75), l = (15 + r() * 13) * (1 - t * 0.45), v = r();
        g.strokeStyle = `rgb(${26 + v * 44},${44 + v * 52},${24 + v * 26})`; g.lineWidth = 1.5 + r() * 1.1;
        g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo(px + Math.cos(a) * l * 0.5, py + Math.sin(a) * l * 0.5 + 1, px + Math.cos(a) * l, py + Math.sin(a) * l + 3); g.stroke();
      }
    }
  };
  // stem runs up the card from bottom centre
  g.strokeStyle = '#33261b'; g.lineWidth = 6; g.beginPath(); g.moveTo(256, 512); g.lineTo(256, 60); g.stroke();
  for (let y = 500; y > 40; y -= 33) {
    const k = (y - 20) / 490, L = 30 + 190 * Math.pow(k, 0.75) * (0.75 + r() * 0.35);
    for (const s of [-1, 1]) {
      const a = -Math.PI / 2 + s * (0.72 + r() * 0.34), yy = y + r() * 12; g.strokeStyle = '#3a2b1e'; g.lineWidth = 2.6;
      g.beginPath(); g.moveTo(256, yy); g.lineTo(256 + Math.cos(a) * L, yy + Math.sin(a) * L); g.stroke(); needles(256, yy, a, L, 0.05);
      if (L > 80) needles(256 + Math.cos(a) * L * 0.45, yy + Math.sin(a) * L * 0.45, a + s * -0.55, L * 0.4, 0.09);
    }
  }
  needles(256, 90, -Math.PI / 2, 76, 0.03);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}

/** Whole pine for the far tree line. */
export function pineTreeTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 512; const g = c.getContext('2d')!, r = rng(15); g.lineCap = 'round';
  g.strokeStyle = '#2a2018'; g.lineWidth = 7; g.beginPath(); g.moveTo(128, 512); g.lineTo(128, 60); g.stroke();
  for (let y = 474; y > 12; y -= 10 + 5 * (y / 480)) {
    const k = (y - 8) / 470;
    for (const s of [-1, 1]) {
      const L = 5 + 100 * Math.pow(k, 0.9) * (0.45 + r() * 0.65), y0 = y + (r() - 0.5) * 8, drop = (6 + 16 * k) * (0.6 + r() * 0.7);
      for (let i = 0, n = 5 + L * 0.22; i < n; i++) {
        const t = i / n, x = 128 + s * L * t, yy = y0 + t * t * drop, v = r() * 0.8 + t * 0.4; g.strokeStyle = `rgb(${20 + v * 26},${34 + v * 34},${22 + v * 18})`; g.lineWidth = 1.6 + r() * 1.8;
        g.beginPath(); g.moveTo(x, yy); g.lineTo(x + s * (5 + r() * 8), yy + 2 + r() * 5 * (1.3 - t)); g.stroke();
      }
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}
