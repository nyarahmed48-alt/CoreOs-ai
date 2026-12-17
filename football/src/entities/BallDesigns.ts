import * as THREE from 'three';
import { clamp, smoothstep, valueNoise2D } from '../core/math';

export type BallDesignId = 'classic' | 'pro' | 'final' | 'winter';

export interface BallDesignInfo {
  id: BallDesignId;
  name: string;
  description: string;
}

export const BALL_DESIGNS: BallDesignInfo[] = [
  { id: 'classic', name: 'Classic 32-Panel', description: 'Black & white buckyball leather with stitched seams.' },
  { id: 'pro', name: 'Thermo Pro', description: 'Thermally-bonded curved panels, cyan/crimson star graphics.' },
  { id: 'final', name: 'Championship Final', description: 'Pearl white with metallic gold embossed star motif.' },
  { id: 'winter', name: 'High-Vis Winter', description: 'Neon yellow/orange split panels for rain and night.' },
];

export interface BallTextures {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
  preview: HTMLCanvasElement;
}

interface Px { r: number; g: number; b: number; h: number; rough: number; metal: number }

type V3 = [number, number, number];
const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
};
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const PHI = (1 + Math.sqrt(5)) / 2;
/** 12 icosahedron vertices (pentagon centres of a truncated icosahedron). */
const ICO_V: V3[] = [
  [-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
  [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
  [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1],
].map((v) => norm(v as V3));
const ICO_F: [number, number, number][] = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
];
/** 20 face centres (hexagon centres). */
const ICO_FC: V3[] = ICO_F.map(([a, b, c]) => norm([
  ICO_V[a]![0] + ICO_V[b]![0] + ICO_V[c]![0],
  ICO_V[a]![1] + ICO_V[b]![1] + ICO_V[c]![1],
  ICO_V[a]![2] + ICO_V[b]![2] + ICO_V[c]![2],
]));

/** 3D-ish noise built from 2D value noise for sphere textures. */
const n3 = (d: V3, f: number, seed: number): number =>
  (valueNoise2D(d[0] * f + d[2] * 1.7, d[1] * f - d[2] * 0.9, seed) + valueNoise2D(d[2] * f + 3.1, d[0] * f * 0.8 + d[1] * 1.3, seed + 7)) * 0.5;

/** Local polar coordinates of d around a panel centre c. */
function polar(d: V3, c: V3): { rho: number; theta: number } {
  const up: V3 = Math.abs(c[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let t: V3 = [up[1] * c[2] - up[2] * c[1], up[2] * c[0] - up[0] * c[2], up[0] * c[1] - up[1] * c[0]];
  t = norm(t);
  const b: V3 = [c[1] * t[2] - c[2] * t[1], c[2] * t[0] - c[0] * t[2], c[0] * t[1] - c[1] * t[0]];
  const x = dot(d, t), y = dot(d, b);
  return { rho: Math.hypot(x, y), theta: Math.atan2(y, x) };
}

/** 5-point star radius function. */
const starR = (theta: number, outer: number, inner: number): number => {
  const k = Math.PI / 5;
  const a = ((theta % (2 * k)) + 2 * k) % (2 * k);
  const t = Math.abs(a - k) / k; // 1 at tips, 0 between
  return inner + (outer - inner) * t * t;
};

function shadeClassic(d: V3, o: Px): void {
  let best = -1e9, second = -1e9, bestIsPent = false;
  for (const c of ICO_V) {
    const s = dot(d, c) / 2.32744;
    if (s > best) { second = best; best = s; bestIsPent = true; } else if (s > second) second = s;
  }
  for (const c of ICO_FC) {
    const s = dot(d, c) / 2.26728;
    if (s > best) { second = best; best = s; bestIsPent = false; } else if (s > second) second = s;
  }
  const gap = (best - second) / best;
  const seam = 1 - smoothstep(0.004, 0.014, gap);
  const grain = n3(d, 140, 3) * 0.5 + n3(d, 60, 5) * 0.5;
  const scuff = smoothstep(0.62, 0.8, n3(d, 9, 11));
  const base = bestIsPent ? 0.045 : 0.9;
  const tint = bestIsPent ? 0 : -scuff * 0.18;
  const stitch = seam > 0.3 && Math.sin((d[0] * 37 + d[1] * 53 + d[2] * 41) * 6) > 0.4 ? 1 : 0;
  const v = clamp(base + tint + (grain - 0.5) * 0.04 - seam * (bestIsPent ? 0 : 0.35), 0, 1);
  o.r = v + (bestIsPent ? 0 : 0.015);
  o.g = v + (bestIsPent ? 0 : 0.01);
  o.b = v;
  if (stitch) { o.r = o.g = o.b = bestIsPent ? 0.25 : 0.55; }
  o.h = 1 - seam * 0.9 + grain * 0.08 - stitch * 0.15;
  o.rough = 0.52 + scuff * 0.3 + grain * 0.08;
  o.metal = 0;
}

function shadePro(d: V3, o: Px): void {
  // twisted octahedral panels → curved propeller shapes
  const tw = 0.95 * d[1];
  const c0 = Math.cos(tw), s0 = Math.sin(tw);
  const q: V3 = [d[0] * c0 - d[2] * s0, d[1], d[0] * s0 + d[2] * c0];
  const axes: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  let best = -2, second = -2, bi = 0;
  axes.forEach((a, i) => {
    const s = dot(q, a);
    if (s > best) { second = best; best = s; bi = i; } else if (s > second) second = s;
  });
  const gap = best - second;
  const seam = 1 - smoothstep(0.006, 0.02, gap);
  const { rho, theta } = polar(q, axes[bi]!);
  const sr = starR(theta + bi, 0.42, 0.2);
  const inStar = rho < sr ? 1 : 0;
  const ring = rho > sr + 0.03 && rho < sr + 0.08 ? 1 : 0;
  const band = gap > 0.02 && gap < 0.07 ? 1 : 0;
  const tri = Math.sin(theta * 3 + rho * 18) > 0.85 && rho > 0.5 ? 1 : 0;
  let r = 0.95, g = 0.96, b = 0.97;
  if (band || tri) { r = 0.0; g = 0.78; b = 0.92; }
  if (ring) { r = 0.05; g = 0.1; b = 0.18; }
  if (inStar) { r = 0.86; g = 0.05; b = 0.18; }
  if (bi % 2 === 1 && inStar) { r = 0.0; g = 0.72; b = 0.9; }
  const micro = n3(d, 220, 9);
  o.r = r; o.g = g; o.b = b;
  o.h = 1 - seam * 0.6 + micro * 0.05 + (Math.sin(d[0] * 300) * Math.sin(d[1] * 300) > 0.6 ? 0.03 : 0);
  o.rough = 0.36 + micro * 0.08 - inStar * 0.08;
  o.metal = 0;
}

function shadeFinal(d: V3, o: Px): void {
  let best = -2, second = -2, bi = 0;
  ICO_V.forEach((c, i) => {
    const s = dot(d, c);
    if (s > best) { second = best; best = s; bi = i; } else if (s > second) second = s;
  });
  const gap = best - second;
  const seam = 1 - smoothstep(0.005, 0.016, gap);
  const border = gap > 0.016 && gap < 0.045 ? 1 : 0;
  const { rho, theta } = polar(d, ICO_V[bi]!);
  const sr = starR(theta + bi * 0.7, 0.24, 0.1);
  const star = rho < sr ? 1 : 0;
  const starEdge = Math.abs(rho - sr) < 0.012 ? 1 : 0;
  const pearl = 0.92 + n3(d, 30, 13) * 0.05;
  let r = pearl, g = pearl * 0.985, b = pearl * 0.96;
  let metal = 0, rough = 0.32;
  if (border || star) { r = 0.95; g = 0.74; b = 0.28; metal = 1; rough = 0.22; }
  if (starEdge) { r = 0.6; g = 0.42; b = 0.12; metal = 1; }
  o.r = r; o.g = g; o.b = b;
  o.h = 1 - seam * 0.85 + star * 0.35 + border * 0.12 + n3(d, 180, 2) * 0.04;
  o.rough = rough + n3(d, 90, 4) * 0.06;
  o.metal = metal;
}

function shadeWinter(d: V3, o: Px): void {
  const phi = Math.atan2(d[2], d[0]);
  const lat = Math.sqrt(Math.max(0, 1 - d[1] * d[1]));
  const f = d[1] - 0.62 * Math.sin(2 * phi) * lat;
  const seam = 1 - smoothstep(0.008, 0.025, Math.abs(f));
  const navy = Math.abs(f) > 0.06 && Math.abs(f) < 0.13 ? 1 : 0;
  const chevron = Math.sin(phi * 9 + d[1] * 6) > 0.92 && Math.abs(f) > 0.25 ? 1 : 0;
  let r: number, g: number, b: number;
  if (f > 0) { r = 0.92; g = 1.0; b = 0.05; } else { r = 1.0; g = 0.42; b = 0.02; }
  if (navy || chevron) { r = 0.04; g = 0.07; b = 0.22; }
  const grain = n3(d, 160, 21);
  o.r = r; o.g = g; o.b = b;
  o.h = 1 - seam * 0.9 + grain * 0.06 + navy * 0.05;
  o.rough = 0.42 + grain * 0.1;
  o.metal = 0;
}

const SHADERS: Record<BallDesignId, (d: V3, o: Px) => void> = {
  classic: shadeClassic, pro: shadePro, final: shadeFinal, winter: shadeWinter,
};

const cache = new Map<BallDesignId, BallTextures>();

/** Generate (and cache) equirectangular PBR maps for a ball design. */
export function getBallTextures(id: BallDesignId, width = 1536): BallTextures {
  const hit = cache.get(id);
  if (hit) return hit;
  const W = width, H = width / 2;
  const mk = (): [HTMLCanvasElement, CanvasRenderingContext2D, ImageData] => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d')!;
    return [c, ctx, ctx.createImageData(W, H)];
  };
  const [cc, cctx, cimg] = mk();
  const [rc, rctx, rimg] = mk();
  const [mc, mctx, mimg] = mk();
  const [nc, nctx, nimg] = mk();
  const height = new Float32Array(W * H);
  const shade = SHADERS[id];
  const px: Px = { r: 0, g: 0, b: 0, h: 0, rough: 0, metal: 0 };
  const d: V3 = [0, 0, 0];
  for (let y = 0; y < H; y++) {
    const theta = ((y + 0.5) / H) * Math.PI;
    const st = Math.sin(theta), ct = Math.cos(theta);
    for (let x = 0; x < W; x++) {
      const phi = ((x + 0.5) / W) * Math.PI * 2;
      d[0] = -Math.cos(phi) * st;
      d[1] = ct;
      d[2] = Math.sin(phi) * st;
      shade(d, px);
      const i = y * W + x, o = i * 4;
      cimg.data[o] = clamp(px.r, 0, 1) * 255;
      cimg.data[o + 1] = clamp(px.g, 0, 1) * 255;
      cimg.data[o + 2] = clamp(px.b, 0, 1) * 255;
      cimg.data[o + 3] = 255;
      const rv = clamp(px.rough, 0, 1) * 255;
      rimg.data[o] = rv; rimg.data[o + 1] = rv; rimg.data[o + 2] = rv; rimg.data[o + 3] = 255;
      const mv = clamp(px.metal, 0, 1) * 255;
      mimg.data[o] = mv; mimg.data[o + 1] = mv; mimg.data[o + 2] = mv; mimg.data[o + 3] = 255;
      height[i] = px.h;
    }
  }
  // height → tangent-space normal map (Sobel)
  const strength = 2.2;
  for (let y = 0; y < H; y++) {
    const ym = Math.max(0, y - 1), yp = Math.min(H - 1, y + 1);
    for (let x = 0; x < W; x++) {
      const xm = (x - 1 + W) % W, xp = (x + 1) % W;
      const dx = (height[y * W + xp]! - height[y * W + xm]!) * strength;
      const dy = (height[yp * W + x]! - height[ym * W + x]!) * strength;
      const l = Math.hypot(dx, dy, 1);
      const o = (y * W + x) * 4;
      nimg.data[o] = ((-dx / l) * 0.5 + 0.5) * 255;
      nimg.data[o + 1] = ((dy / l) * 0.5 + 0.5) * 255;
      nimg.data[o + 2] = ((1 / l) * 0.5 + 0.5) * 255;
      nimg.data[o + 3] = 255;
    }
  }
  cctx.putImageData(cimg, 0, 0);
  rctx.putImageData(rimg, 0, 0);
  mctx.putImageData(mimg, 0, 0);
  nctx.putImageData(nimg, 0, 0);

  const tex = (c: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    t.wrapS = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    return t;
  };
  const preview = renderSpherePreview(cimg, W, H, 128);
  const result: BallTextures = {
    map: tex(cc, true), normalMap: tex(nc, false), roughnessMap: tex(rc, false), metalnessMap: tex(mc, false), preview,
  };
  cache.set(id, result);
  return result;
}

/** Orthographic sphere render of an equirect image (for menu ball cards). */
function renderSpherePreview(img: ImageData, W: number, H: number, S: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const out = g.createImageData(S, S);
  const tilt = 0.5;
  const ct = Math.cos(tilt), st = Math.sin(tilt);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const nx = (x + 0.5) / S * 2 - 1, ny = 1 - (y + 0.5) / S * 2;
      const r2 = nx * nx + ny * ny;
      const o = (y * S + x) * 4;
      if (r2 > 1) { out.data[o + 3] = 0; continue; }
      const nz = Math.sqrt(1 - r2);
      // tilt around x so the top of the ball shows
      const dy = ny * ct - nz * st, dz = ny * st + nz * ct, dx = nx;
      const theta = Math.acos(Math.max(-1, Math.min(1, dy)));
      let phi = Math.atan2(dz, -dx);
      if (phi < 0) phi += Math.PI * 2;
      const u = Math.min(W - 1, Math.floor((phi / (Math.PI * 2)) * W));
      const v = Math.min(H - 1, Math.floor((theta / Math.PI) * H));
      const si = (v * W + u) * 4;
      const light = 0.35 + 0.75 * Math.max(0, nx * -0.4 + ny * 0.55 + nz * 0.73);
      const spec = Math.pow(Math.max(0, nx * -0.3 + ny * 0.4 + nz * 0.86), 40) * 120;
      out.data[o] = Math.min(255, img.data[si]! * light + spec);
      out.data[o + 1] = Math.min(255, img.data[si + 1]! * light + spec);
      out.data[o + 2] = Math.min(255, img.data[si + 2]! * light + spec);
      out.data[o + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  return c;
}

/** Physical material for a design. */
export function createBallMaterial(id: BallDesignId): THREE.MeshPhysicalMaterial {
  const t = getBallTextures(id);
  return new THREE.MeshPhysicalMaterial({
    map: t.map,
    normalMap: t.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: t.roughnessMap,
    roughness: 1,
    metalnessMap: t.metalnessMap,
    metalness: 1,
    clearcoat: id === 'classic' ? 0.25 : 0.7,
    clearcoatRoughness: 0.28,
    envMapIntensity: 1.0,
  });
}
