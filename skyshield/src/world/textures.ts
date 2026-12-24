import * as THREE from 'three';
import { isLite } from '../core/materials';
import { RNG } from '../core/rng';

// All textures are generated procedurally on canvases (no external downloads), then uploaded with mipmaps
// and anisotropy. Each facade style yields an albedo map, an emissive (lit window) map and a combined
// roughness(G)/metalness(B) map so that glass is glossy and metallic while walls stay rough.

export type FacadeStyle = 'glass' | 'glassGreen' | 'concrete' | 'sandstone' | 'stone' | 'brick' | 'industrial' | 'house' | 'whiteRender';

export interface FacadeSet { map: THREE.Texture; emissive: THREE.Texture; rm: THREE.Texture; bayW: number; floorH: number; }

const S = 512;
/** Light mode paints the same pictures at half size: a quarter of the pixels to draw and upload. */
function canvas(w = S, h = S) { const k = isLite() ? 0.5 : 1; const c = document.createElement('canvas'); c.width = w * k; c.height = h * k; if (k !== 1) c.getContext('2d', { willReadFrequently: true })!.scale(k, k); return c; }
let ANISO = 4;
export function setAnisotropy(a: number) { ANISO = a; }

function tex(c: HTMLCanvasElement, srgb: boolean) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = ANISO;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

function noise(ctx: CanvasRenderingContext2D, w: number, h: number, amt: number, rng: RNG, dark = true) {
  const img = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height); const d = img.data; let r = rng.int(1, 0x7fffffff);
  for (let i = 0; i < d.length; i += 4) {
    r ^= r << 13; r ^= r >>> 17; r ^= r << 5; const n = r * 2.3283064365386963e-10 * amt; // xorshift: one cheap step per pixel
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
  if (dark) {
    // streaks / weathering
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(0,0,0,${rng.range(0.02, 0.07)})`;
      const x = rng.range(0, w); ctx.fillRect(x, rng.range(0, h), rng.range(1, 4), rng.range(20, 160));
    }
  }
}

const cache = new Map<string, FacadeSet>();

export function facade(style: FacadeStyle, seed: number): FacadeSet {
  const key = style + seed; const hit = cache.get(key); if (hit) return hit;
  const rng = new RNG(seed * 7919 + style.length * 31);
  const cA = canvas(), cE = canvas(), cR = canvas();
  const a = cA.getContext('2d')!, e = cE.getContext('2d')!, r = cR.getContext('2d')!;
  const bays = 4, floors = 4; const bw = S / bays, fh = S / floors;
  e.fillStyle = '#000'; e.fillRect(0, 0, S, S);
  const rm = (rough: number, metal: number) => `rgb(0,${Math.round(rough * 255)},${Math.round(metal * 255)})`;
  const litColor = () => rng.weighted<string>([['#ffd9a0', 5], ['#fff1d6', 3], ['#cfe6ff', 2], ['#ffc48a', 2]]);
  const lit = () => rng.chance(style === 'industrial' ? 0.2 : 0.55);
  let bayW = 4, floorH = 3.6;

  const glassy = (tint: string, frame: string) => {
    a.fillStyle = tint; a.fillRect(0, 0, S, S);
    r.fillStyle = rm(0.08, 0.9); r.fillRect(0, 0, S, S);
    for (let f = 0; f < floors; f++) for (let b = 0; b < bays; b++) {
      const x = b * bw, y = f * fh;
      const g = a.createLinearGradient(x, y, x + bw, y + fh);
      g.addColorStop(0, shade(tint, rng.range(-18, 12))); g.addColorStop(1, shade(tint, rng.range(-25, 5)));
      a.fillStyle = g; a.fillRect(x + 3, y + 3, bw - 6, fh - 10);
      const sky = a.createLinearGradient(x, y, x, y + fh); sky.addColorStop(0, 'rgba(190,215,235,0.32)'); sky.addColorStop(0.55, 'rgba(160,185,205,0.06)'); sky.addColorStop(1, 'rgba(20,25,30,0.15)'); a.fillStyle = sky; a.fillRect(x + 3, y + 3, bw - 6, fh - 10);
      if (rng.chance(0.25)) { a.fillStyle = 'rgba(230,225,210,0.5)'; a.fillRect(x + 5, y + 5, (bw - 10) * rng.range(0.2, 0.9), 6); } // blinds
      if (lit()) { e.fillStyle = litColor(); e.globalAlpha = rng.range(0.35, 0.9); e.fillRect(x + 5, y + 5, bw - 10, fh - 14); e.globalAlpha = 1; }
    }
    a.fillStyle = frame; r.fillStyle = rm(0.35, 0.95);
    for (let b = 0; b <= bays; b++) { a.fillRect(b * bw - 3, 0, 6, S); r.fillRect(b * bw - 3, 0, 6, S); }
    for (let f = 0; f <= floors; f++) { a.fillRect(0, f * fh - 6, S, 10); r.fillRect(0, f * fh - 6, S, 10); }
    bayW = 3.2; floorH = 4.0;
  };

  const punched = (wall: string, win: string, opts: { arch?: boolean; ww?: number; wh?: number; rough?: number; shutters?: boolean }) => {
    a.fillStyle = wall; a.fillRect(0, 0, S, S); noise(a, S, S, 22, rng);
    r.fillStyle = rm(opts.rough ?? 0.85, 0); r.fillRect(0, 0, S, S);
    const ww = bw * (opts.ww ?? 0.5), wh = fh * (opts.wh ?? 0.55);
    for (let f = 0; f < floors; f++) for (let b = 0; b < bays; b++) {
      const x = b * bw + (bw - ww) / 2, y = f * fh + fh * 0.2;
      a.fillStyle = shade(win, rng.range(-15, 15));
      r.fillStyle = rm(0.1, 0.6);
      const path = () => {
        a.beginPath(); r.beginPath(); e.beginPath();
        for (const c of [a, r, e]) {
          if (opts.arch) { c.moveTo(x, y + wh); c.lineTo(x, y + ww / 2); c.arc(x + ww / 2, y + ww / 2, ww / 2, Math.PI, 0); c.lineTo(x + ww, y + wh); c.closePath(); }
          else c.rect(x, y, ww, wh);
        }
      };
      path(); a.fill(); r.fill();
      { const gl = a.createLinearGradient(0, y, 0, y + wh); gl.addColorStop(0, 'rgba(190,210,230,0.28)'); gl.addColorStop(1, 'rgba(0,0,0,0.1)'); a.fillStyle = gl; a.fill(); }
      // sill + lintel shadow
      a.fillStyle = 'rgba(0,0,0,0.25)'; a.fillRect(x - 2, y + wh, ww + 4, 5);
      a.fillStyle = 'rgba(255,255,255,0.12)'; a.fillRect(x - 4, y + wh + 5, ww + 8, 4);
      if (opts.shutters) { a.fillStyle = shade('#4b6b5a', rng.range(-20, 20)); a.fillRect(x - ww * 0.3, y, ww * 0.28, wh); a.fillRect(x + ww * 1.02, y, ww * 0.28, wh); }
      if (lit()) { e.fillStyle = litColor(); e.globalAlpha = rng.range(0.4, 0.95); e.fill(); e.globalAlpha = 1; }
    }
  };

  switch (style) {
    case 'glass': glassy('#3d5466', '#22282e'); break;
    case 'glassGreen': glassy('#3f6a66', '#c8cdd2'); break;
    case 'concrete': punched('#9a9893', '#2a3540', { ww: 0.62, wh: 0.55 }); bayW = 3.6; break;
    case 'sandstone': punched('#c9a77a', '#3a2f25', { ww: 0.38, wh: 0.5, arch: rng.chance(0.5) }); bayW = 3.4; floorH = 3.4; break;
    case 'whiteRender': punched('#e4ded2', '#2e3a44', { ww: 0.45, wh: 0.5 }); bayW = 3.4; break;
    case 'stone': punched('#b4a98f', '#2a2a2c', { ww: 0.4, wh: 0.62, arch: true, shutters: rng.chance(0.6) }); bayW = 3.2; floorH = 3.8; break;
    case 'brick': {
      punched('#6a4034', '#20262c', { ww: 0.5, wh: 0.58 });
      a.strokeStyle = 'rgba(40,20,10,0.25)'; a.lineWidth = 1;
      for (let y = 0; y < S; y += 8) { a.beginPath(); a.moveTo(0, y); a.lineTo(S, y); a.stroke(); }
      bayW = 3.4; break;
    }
    case 'industrial': {
      a.fillStyle = '#7d8286'; a.fillRect(0, 0, S, S);
      for (let x = 0; x < S; x += 12) { a.fillStyle = x % 24 ? '#6f7478' : '#8b9094'; a.fillRect(x, 0, 6, S); }
      noise(a, S, S, 18, rng);
      r.fillStyle = rm(0.55, 0.7); r.fillRect(0, 0, S, S);
      a.fillStyle = '#2a3036'; r.fillStyle = rm(0.2, 0.6);
      for (let b = 0; b < bays; b++) { a.fillRect(b * bw + 10, fh * 0.2, bw - 20, fh * 0.25); r.fillRect(b * bw + 10, fh * 0.2, bw - 20, fh * 0.25); }
      bayW = 6; floorH = 6; break;
    }
    case 'house': {
      a.fillStyle = rng.pick(['#d8cbb3', '#c9d1d6', '#e5dccb', '#b9a58a', '#a9b7a3']); a.fillRect(0, 0, S, S);
      for (let y = 0; y < S; y += 10) { a.fillStyle = 'rgba(0,0,0,0.06)'; a.fillRect(0, y, S, 2); }
      noise(a, S, S, 10, rng, false);
      r.fillStyle = rm(0.8, 0); r.fillRect(0, 0, S, S);
      for (let f = 0; f < floors; f++) for (let b = 0; b < bays; b++) {
        if ((b + f) % 2) continue;
        const x = b * bw + bw * 0.25, y = f * fh + fh * 0.25;
        a.fillStyle = '#fff'; a.fillRect(x - 4, y - 4, bw * 0.5 + 8, fh * 0.45 + 8);
        a.fillStyle = '#2b3640'; a.fillRect(x, y, bw * 0.5, fh * 0.45);
        if (lit()) { e.fillStyle = litColor(); e.globalAlpha = 0.8; e.fillRect(x, y, bw * 0.5, fh * 0.45); e.globalAlpha = 1; }
      }
      bayW = 4; floorH = 3; break;
    }
  }
  const set: FacadeSet = { map: tex(cA, true), emissive: tex(cE, true), rm: tex(cR, false), bayW, floorH };
  cache.set(key, set);
  return set;
}

export function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, v + amt));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

export function groundTexture(base: string, variation: number, seed: number) {
  const rng = new RNG(seed); const c = canvas(1024, 1024); const g = c.getContext('2d')!;
  g.fillStyle = base; g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(${rng.next() < 0.5 ? '20,16,8' : '235,230,200'},${rng.range(0.015, 0.045) * variation})`;
    const s = rng.range(30, 160); g.beginPath(); g.arc(rng.range(0, 1024), rng.range(0, 1024), s, 0, 7); g.fill();
  }
  noise(g, 1024, 1024, 6 * variation, rng, false);
  return tex(c, true);
}

export function roadTexture(lanes: number, highway: boolean) {
  const rng = new RNG(lanes * 13 + (highway ? 7 : 0));
  const c = canvas(256, 512); const g = c.getContext('2d')!;
  g.fillStyle = highway ? '#2f3133' : '#34363a'; g.fillRect(0, 0, 256, 512);
  noise(g, 256, 512, 26, rng, false);
  // tire wear
  for (let l = 0; l < lanes; l++) {
    const cx = (l + 0.5) * 256 / lanes;
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(cx - 18, 0, 8, 512); g.fillRect(cx + 10, 0, 8, 512);
  }
  // markings
  g.fillStyle = '#d8d4c6';
  g.fillRect(4, 0, 4, 512); g.fillRect(248, 0, 4, 512);
  for (let l = 1; l < lanes; l++) {
    const x = l * 256 / lanes;
    if (l === lanes / 2) { g.fillStyle = '#d9b234'; g.fillRect(x - 5, 0, 3, 512); g.fillRect(x + 2, 0, 3, 512); g.fillStyle = '#d8d4c6'; }
    else for (let y = 0; y < 512; y += 64) g.fillRect(x - 2, y, 4, 34);
  }
  return tex(c, true);
}

export function softPuff(seed = 1) {
  const rng = new RNG(seed); const c = canvas(128, 128); const g = c.getContext('2d')!;
  for (let i = 0; i < 26; i++) {
    const x = 64 + rng.range(-26, 26), y = 64 + rng.range(-26, 26), rad = rng.range(14, 34);
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, `rgba(255,255,255,${rng.range(0.15, 0.3)})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function radialGlow() {
  const c = canvas(64, 64); const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function craterTexture() {
  const rng = new RNG(99); const c = canvas(256, 256); const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(128, 128, 10, 128, 128, 128);
  gr.addColorStop(0, 'rgba(10,8,6,0.95)'); gr.addColorStop(0.45, 'rgba(30,25,20,0.85)'); gr.addColorStop(0.7, 'rgba(40,35,30,0.45)'); gr.addColorStop(1, 'rgba(40,35,30,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 60; i++) { // ejecta rays
    const ang = rng.range(0, 7), len = rng.range(60, 125);
    g.strokeStyle = `rgba(20,18,15,${rng.range(0.1, 0.35)})`; g.lineWidth = rng.range(2, 6);
    g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(ang) * len, 128 + Math.sin(ang) * len); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function textTexture(text: string, fg: string, bg: string, w = 256, h = 64) {
  const c = canvas(w, h); const g = c.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = fg; g.font = `bold ${Math.floor(h * 0.55)}px monospace`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** Concrete paving slabs with joints and weathering (tiles every 6 m of sidewalk). */
export function pavingTexture() {
  const rng = new RNG(5); const c = canvas(256, 256); const g = c.getContext('2d')!;
  g.fillStyle = '#b8b5ae'; g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.fillStyle = shade('#b8b5ae', rng.range(-14, 8)); g.fillRect(x * 64 + 1, y * 64 + 1, 62, 62); }
  g.strokeStyle = 'rgba(40,38,34,0.55)'; g.lineWidth = 2; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, 256); g.moveTo(0, i * 64); g.lineTo(256, i * 64); g.stroke(); }
  noise(g, 256, 256, 18, rng, false);
  for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(0,0,0,${rng.range(0.03, 0.09)})`; g.beginPath(); g.arc(rng.range(0, 256), rng.range(0, 256), rng.range(4, 26), 0, 7); g.fill(); }
  return tex(c, true);
}

/** Turbulent flame / fireball sprite: hot core, ragged noisy edges (white alpha; colour comes from the particle). */
export function flameTexture() {
  const rng = new RNG(31); const N = 128; const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d')!;
  const img = g.createImageData(N, N); const d = img.data;
  const val = (x: number, y: number, f: number, seed: number) => { let s = 0, a = 1, n = 0; for (let o = 0; o < 4; o++) { s += a * (Math.sin(x * f * (o + 1) * 1.7 + seed * 3.1 + o) * Math.cos(y * f * (o + 1) * 1.3 - seed * 1.7 + o * 2.3)); n += a; a *= 0.5; } return s / n; };
  const seed = rng.range(0, 10);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x / N - 0.5) * 2, v = (y / N - 0.5) * 2; const r = Math.hypot(u, v * 0.92 + 0.05);
    const turb = val(u, v, 4.2, seed) * 0.32 + val(u * 2.1, v * 2.1, 6.0, seed + 5) * 0.14;
    const a = Math.max(0, Math.min(1, (1 - (r + turb)) * 1.6)); const core = Math.max(0, 1 - r * 1.8);
    const i = (y * N + x) * 4; const b = Math.min(255, 255 * (0.75 + core * 0.25));
    d[i] = b; d[i + 1] = b; d[i + 2] = b; d[i + 3] = Math.round(255 * Math.pow(a, 1.3));
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
/** Soot ring that surrounds a crater (dark, ragged, transparent centre). */
export function scorchTexture() {
  const rng = new RNG(77); const c = canvas(256, 256); const g = c.getContext('2d')!;
  for (let i = 0; i < 220; i++) { const a = rng.range(0, 6.28), r = rng.range(20, 118), s = rng.range(6, 30);
    const gr = g.createRadialGradient(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 0, 128 + Math.cos(a) * r, 128 + Math.sin(a) * r, s);
    gr.addColorStop(0, `rgba(12,10,8,${rng.range(0.15, 0.4) * (1 - r / 140)})`); gr.addColorStop(1, 'rgba(12,10,8,0)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
