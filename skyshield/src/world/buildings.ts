import * as THREE from 'three';
import { std, isLite } from '../core/materials';
import { facade, FacadeStyle } from './textures';
import { RNG } from '../core/rng';

export type Shape = 'box' | 'tiered' | 'round' | 'house' | 'dome' | 'minaret' | 'slab';
export interface BuildingDef { id: number; x: number; z: number; w: number; d: number; h: number; style: FacadeStyle; shape: Shape; district: number; seed: number; roof: RoofKey; civic?: boolean }
export type RoofKey = 'roofDark' | 'roofLight' | 'roofTile' | 'domeCopper' | 'domeWhite' | 'domeGold';

export const MAX_DISTRICTS = 8;
/** Shared uniforms: district power (0..1) drives window emissive so blackouts are visible per district. */
export const cityUniforms = {
  uPower: { value: new Array(MAX_DISTRICTS).fill(1) as number[] },
  uNight: { value: 1 },
  uEmergency: { value: 0 },
};

function patch(m: THREE.MeshStandardMaterial, windows: boolean) {
  m.onBeforeCompile = sh => {
    sh.uniforms.uPower = cityUniforms.uPower; sh.uniforms.uNight = cityUniforms.uNight;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute float aDistrict; uniform float uPower[${MAX_DISTRICTS}]; varying float vPower;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vPower = uPower[int(aDistrict + 0.5)];`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying float vPower; uniform float uNight;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      ${windows ? 'totalEmissiveRadiance *= vPower * uNight * smoothstep(0.55, 0.92, vColor.g);' : 'totalEmissiveRadiance *= 0.0;'}`);
  };
  m.customProgramCacheKey = () => 'city' + (windows ? 'W' : 'R');
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();
export function facadeMaterial(style: FacadeStyle): THREE.MeshStandardMaterial {
  const k = 'f' + style; if (matCache.has(k)) return matCache.get(k)!;
  const set = facade(style, 1);
  const m = std({
    map: set.map, emissiveMap: set.emissive, emissive: 0xffffff, emissiveIntensity: 1.6,
    roughnessMap: set.rm, metalnessMap: set.rm, roughness: 1, metalness: 1, vertexColors: true, envMapIntensity: 1.1,
  });
  patch(m, true); matCache.set(k, m); return m;
}
export function roofMaterial(key: RoofKey): THREE.MeshStandardMaterial {
  if (matCache.has(key)) return matCache.get(key)!;
  const o: Record<RoofKey, THREE.MeshStandardMaterialParameters> = {
    roofDark: { color: 0x4a4b4f, roughness: 0.92 }, roofLight: { color: 0x8f8c85, roughness: 0.9 },
    roofTile: { color: 0x9a4a32, roughness: 0.75 }, domeCopper: { color: 0x5f9c88, metalness: 0.55, roughness: 0.4 },
    domeWhite: { color: 0xece6d8, roughness: 0.5 }, domeGold: { color: 0xc9a54a, metalness: 1, roughness: 0.28 },
  };
  const m = std({ ...o[key], vertexColors: true }); patch(m, false); matCache.set(key, m); return m;
}
export function facadeUV(style: FacadeStyle) { const s = facade(style, 1); return { u: 1 / (s.bayW * 4), v: 1 / (s.floorH * 4) }; }

/** Growable vertex stream for one material in one chunk. */
export class Stream {
  private cap = 768; count = 0;
  private pos = new Float32Array(this.cap * 3); private nrm = new Float32Array(this.cap * 3); private uv = new Float32Array(this.cap * 2); private col = new Float32Array(this.cap * 3); private dis = new Float32Array(this.cap);
  private grow() { this.cap *= 2; const up = (a: Float32Array<ArrayBuffer>, n: number) => { const b = new Float32Array(this.cap * n); b.set(a); return b; }; this.pos = up(this.pos, 3); this.nrm = up(this.nrm, 3); this.uv = up(this.uv, 2); this.col = up(this.col, 3); this.dis = up(this.dis, 1); }
  private v(p: number[], n: number[], u: number, w: number, d: number, s: number) {
    if (this.count >= this.cap) this.grow(); const i = this.count++, k = i * 3, P = this.pos, N = this.nrm, C = this.col;
    P[k] = p[0]; P[k + 1] = p[1]; P[k + 2] = p[2]; N[k] = n[0]; N[k + 1] = n[1]; N[k + 2] = n[2]; C[k] = s; C[k + 1] = s; C[k + 2] = s * 0.985; this.uv[i * 2] = u; this.uv[i * 2 + 1] = w; this.dis[i] = d;
  }
  tri(a: number[], b: number[], c: number[], n: number[], ua: number[], ub: number[], uc: number[], d: number) { this.v(a, n, ua[0], ua[1], d, 1); this.v(b, n, ub[0], ub[1], d, 1); this.v(c, n, uc[0], uc[1], d, 1); }
  quad(p0: number[], p1: number[], p2: number[], p3: number[], n: number[], u0: number, v0: number, u1: number, v1: number, d: number, shade = 1) {
    // p0 bottom-left, p1 bottom-right, p2 top-right, p3 top-left (CCW seen from outside)
    const sb = ao(p0[1]) * shade, st = ao(p2[1]) * shade;
    this.v(p0, n, u0, v0, d, sb); this.v(p1, n, u1, v0, d, sb); this.v(p2, n, u1, v1, d, st); this.v(p0, n, u0, v0, d, sb); this.v(p2, n, u1, v1, d, st); this.v(p3, n, u0, v1, d, st);
  }
  toGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(); const n = this.count; const at = (a: Float32Array<ArrayBuffer>, k: number) => new THREE.BufferAttribute(a.slice(0, n * k), k);
    g.setAttribute('position', at(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', at(this.nrm, 3)); g.setAttribute('uv', at(this.uv, 2));
    g.setAttribute('color', at(this.col, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aDistrict', at(this.dis, 1));
    g.computeBoundingSphere(); return g;
  }
}
/** Ground-contact ambient occlusion + darker storefront level, brightening up the facade. */
function ao(y: number) { return y < 0.5 ? 0.6 : y < 4.5 ? 0.74 : 0.8 + 0.2 * Math.min(1, (y - 4.5) / 30); }
export type StreamKey = string; // 'f:<style>' or 'r:<roof>'
export type Streams = Map<StreamKey, Stream>;
const S = (m: Streams, k: string) => { let s = m.get(k); if (!s) { s = new Stream(); m.set(k, s); } return s; };

/** Wall between ground points (x0,z0)->(x1,z1), heights y0..y1, subdivided for local damage colouring. */
function wall(st: Stream, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, uvs: { u: number; v: number }, uOff: number, d: number, detail: boolean) {
  const len = Math.hypot(x1 - x0, z1 - z0); const nx = -(z1 - z0) / len, nz = (x1 - x0) / len; const n = [nx, 0, nz];
  const cols = detail ? Math.max(1, Math.min(isLite() ? 3 : 6, Math.round(len / (isLite() ? 18 : 12)))) : 1;
  const rows = detail ? Math.max(1, Math.min(isLite() ? 8 : 14, Math.round((y1 - y0) / (isLite() ? 15 : 9)))) : 1;
  const ys: number[] = []; for (let r = 0; r <= rows; r++) ys.push(y0 + (y1 - y0) * r / rows);
  if (y0 < 4.5 && y1 > 6) { ys.splice(1, 0, 4.5); ys.sort((a, b) => a - b); }
  for (let c = 0; c < cols; c++) for (let r = 0; r < ys.length - 1; r++) {
    const t0 = c / cols, t1 = (c + 1) / cols; const ya = ys[r], yb = ys[r + 1]; if (yb - ya < 0.01) continue;
    const ax = x0 + (x1 - x0) * t0, az = z0 + (z1 - z0) * t0, bx = x0 + (x1 - x0) * t1, bz = z0 + (z1 - z0) * t1;
    st.quad([ax, ya, az], [bx, ya, bz], [bx, yb, bz], [ax, yb, az], n, uOff + t0 * len * uvs.u, ya * uvs.v, uOff + t1 * len * uvs.u, yb * uvs.v, d);
  }
  return len * uvs.u;
}
function prism(m: Streams, style: string, roof: RoofKey, pts: [number, number][], y0: number, y1: number, d: number, detail: boolean, uOff: number, cap = true) {
  const st = S(m, 'f:' + style); const uvs = facadeUV(style as FacadeStyle);
  let u = uOff;
  for (let i = 0; i < pts.length; i++) { const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length]; u += wall(st, ax, az, bx, bz, y0, y1, uvs, u, d, detail); }
  if (cap) { const r = S(m, 'r:' + roof); const c = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
    for (let i = 0; i < pts.length; i++) { const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length]; r.tri([c[0], y1, c[1]], [ax, y1, az], [bx, y1, bz], [0, 1, 0], [c[0] / 8, c[1] / 8], [ax / 8, az / 8], [bx / 8, bz / 8], d); } }
}
/** Low parapet wall around a flat roof: outer + inner faces and a light coping. */
function parapet(m: Streams, roof: RoofKey, pts: [number, number][], h: number, d: number) {
  const st = S(m, 'r:roofLight'); const ph = 1.2, t = 0.35; const c = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
  const inner = pts.map(([x, z]) => { const dx = c[0] - x, dz = c[1] - z, l = Math.hypot(dx, dz) || 1; return [x + dx / l * t * 1.41, z + dz / l * t * 1.41] as [number, number]; });
  for (let i = 0; i < pts.length; i++) { const j = (i + 1) % pts.length; const [ax, az] = pts[i], [bx, bz] = pts[j], [ix, iz] = inner[i], [jx, jz] = inner[j];
    const l = Math.hypot(bx - ax, bz - az) || 1; const n = [-(bz - az) / l, 0, (bx - ax) / l];
    st.quad([ax, h, az], [bx, h, bz], [bx, h + ph, bz], [ax, h + ph, az], n, 0, 0, 1, 1, d, 0.95);
    st.quad([jx, h, jz], [ix, h, iz], [ix, h + ph, iz], [jx, h + ph, jz], [-n[0], 0, -n[2]], 0, 0, 1, 1, d, 0.8);
    st.quad([ix, h + ph, iz], [jx, h + ph, jz], [bx, h + ph, bz], [ax, h + ph, az], [0, 1, 0], 0, 0, 1, 1, d, 1.05); }
  void roof;
}
const rect = (x: number, z: number, w: number, dd: number): [number, number][] => [[x - w / 2, z + dd / 2], [x + w / 2, z + dd / 2], [x + w / 2, z - dd / 2], [x - w / 2, z - dd / 2]];
const circle = (x: number, z: number, r: number, n: number, rz = r): [number, number][] => Array.from({ length: n }, (_, i) => { const a = -i / n * Math.PI * 2; return [x + Math.cos(a) * r, z + Math.sin(a) * rz] as [number, number]; });

function boxProp(r: Stream, x: number, y: number, z: number, w: number, h: number, dd: number, d: number) {
  const p = rect(x, z, w, dd);
  for (let i = 0; i < 4; i++) { const [ax, az] = p[i], [bx, bz] = p[(i + 1) % 4]; const len = Math.hypot(bx - ax, bz - az); r.quad([ax, y, az], [bx, y, bz], [bx, y + h, bz], [ax, y + h, az], [-(bz - az) / len, 0, (bx - ax) / len], 0, 0, 1, 1, d, 0.85); }
  r.quad([p[0][0], y + h, p[0][1]], [p[1][0], y + h, p[1][1]], [p[2][0], y + h, p[2][1]], [p[3][0], y + h, p[3][1]], [0, 1, 0], 0, 0, 1, 1, d, 0.95);
}
function dome(r: Stream, x: number, y: number, z: number, rad: number, d: number, hScale = 1, seg = 12) {
  const rings = 6;
  for (let i = 0; i < rings; i++) for (let s = 0; s < seg; s++) {
    const p = (a: number, b: number) => { const th = a / rings * Math.PI / 2, ph = -b / seg * Math.PI * 2; return [x + Math.cos(th) * Math.cos(ph) * rad, y + Math.sin(th) * rad * hScale, z + Math.cos(th) * Math.sin(ph) * rad]; };
    const a = p(i, s), b = p(i, s + 1), c = p(i + 1, s + 1), e = p(i + 1, s);
    const nrm = (q: number[]) => { const v = new THREE.Vector3(q[0] - x, (q[1] - y) / hScale, q[2] - z).normalize(); return [v.x, v.y, v.z]; };
    const n = nrm([(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2]);
    r.tri(a, b, c, n, [0, 0], [1, 0], [1, 1], d); r.tri(a, c, e, n, [0, 0], [1, 1], [0, 1], d);
  }
}

/** Generate building geometry into material streams. detail=false gives the cheap far LOD. */
export function genBuilding(b: BuildingDef, m: Streams, detail: boolean) {
  const rng = new RNG(b.seed); const d = b.district; const uOff = rng.int(0, 3) * 0.25;
  const roofS = () => S(m, 'r:' + b.roof);
  switch (b.shape) {
    case 'box': case 'slab': {
      prism(m, b.style, b.roof, rect(b.x, b.z, b.w, b.d), 0, b.h, d, detail, uOff);
      if (detail) { // parapet + rooftop plant
        parapet(m, b.roof, rect(b.x, b.z, b.w, b.d), b.h, d);
        const r = roofS();
        for (let i = 0; i < rng.int(1, 4); i++) boxProp(r, b.x + rng.range(-b.w / 3, b.w / 3), b.h, b.z + rng.range(-b.d / 3, b.d / 3), rng.range(2, 5), rng.range(1.2, 3), rng.range(2, 5), d);
        if (rng.chance(0.4)) { const pts = circle(b.x + b.w * 0.25, b.z - b.d * 0.2, 1.6, 8); const st = S(m, 'r:roofLight'); for (let i = 0; i < 8; i++) { const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % 8]; const l = Math.hypot(bx - ax, bz - az); st.quad([ax, b.h, az], [bx, b.h, bz], [bx, b.h + 3.5, bz], [ax, b.h + 3.5, az], [-(bz - az) / l, 0, (bx - ax) / l], 0, 0, 1, 1, d); } }
      }
      break;
    }
    case 'tiered': {
      let w = b.w, dd = b.d, y = 0; const tiers = rng.int(2, 4); const tierH = b.h / tiers;
      for (let t = 0; t < tiers; t++) {
        prism(m, b.style, b.roof, rect(b.x, b.z, w, dd), y, y + tierH, d, detail, uOff); if (detail) parapet(m, b.roof, rect(b.x, b.z, w, dd), y + tierH, d);
        y += tierH; w *= rng.range(0.68, 0.85); dd *= rng.range(0.68, 0.85);
      }
      if (detail) { const r = roofS(); boxProp(r, b.x, y, b.z, w * 0.5, 4, dd * 0.5, d); boxProp(r, b.x, y + 4, b.z, 0.6, rng.range(12, 30), 0.6, d); }
      break;
    }
    case 'round': {
      const rad = Math.min(b.w, b.d) / 2; const n = detail ? 16 : 8;
      prism(m, b.style, b.roof, circle(b.x, b.z, rad, n), 0, b.h, d, detail, uOff);
      if (detail) { prism(m, b.style, b.roof, circle(b.x, b.z, rad * 0.7, n), b.h, b.h + 6, d, false, uOff); boxProp(roofS(), b.x, b.h + 6, b.z, 0.5, 18, 0.5, d); }
      break;
    }
    case 'house': {
      prism(m, b.style, b.roof, rect(b.x, b.z, b.w, b.d), 0, b.h, d, false, uOff, false);
      const r = roofS(); const rh = b.w * 0.35; const x0 = b.x - b.w / 2 - 0.5, x1 = b.x + b.w / 2 + 0.5, z0 = b.z - b.d / 2 - 0.5, z1 = b.z + b.d / 2 + 0.5, y = b.h;
      const sl = Math.hypot(b.w / 2, rh); const ny = (b.w / 2) / sl, nx = rh / sl;
      r.quad([x0, y, z0], [x0, y, z1], [b.x, y + rh, z1], [b.x, y + rh, z0], [-nx, ny, 0], 0, 0, 1, 1, d);
      r.quad([x1, y, z1], [x1, y, z0], [b.x, y + rh, z0], [b.x, y + rh, z1], [nx, ny, 0], 0, 0, 1, 1, d);
      const f = S(m, 'f:' + b.style);
      f.tri([b.x - b.w / 2, y, b.z + b.d / 2], [b.x + b.w / 2, y, b.z + b.d / 2], [b.x, y + rh, b.z + b.d / 2], [0, 0, 1], [0, 0], [0.3, 0], [0.15, 0.1], d);
      f.tri([b.x + b.w / 2, y, b.z - b.d / 2], [b.x - b.w / 2, y, b.z - b.d / 2], [b.x, y + rh, b.z - b.d / 2], [0, 0, -1], [0, 0], [0.3, 0], [0.15, 0.1], d);
      break;
    }
    case 'dome': {
      prism(m, b.style, 'roofLight', rect(b.x, b.z, b.w, b.d), 0, b.h, d, detail, uOff);
      const rad = Math.min(b.w, b.d) * 0.32;
      prism(m, b.style, 'roofLight', circle(b.x, b.z, rad, detail ? 16 : 8), b.h, b.h + rad * 0.5, d, false, uOff); // drum
      dome(roofS(), b.x, b.h + rad * 0.5, b.z, rad, d, 1.15, detail ? 16 : 8);
      if (detail) for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) dome(roofS(), b.x + sx * b.w * 0.35, b.h, b.z + sz * b.d * 0.35, rad * 0.3, d, 1, 8);
      break;
    }
    case 'minaret': {
      const rad = Math.min(b.w, b.d) / 2; const n = detail ? 10 : 6;
      prism(m, b.style, b.roof, circle(b.x, b.z, rad, n), 0, b.h * 0.8, d, detail, uOff);
      prism(m, b.style, b.roof, circle(b.x, b.z, rad * 1.5, n), b.h * 0.8, b.h * 0.83, d, false, uOff); // balcony
      prism(m, b.style, b.roof, circle(b.x, b.z, rad * 0.75, n), b.h * 0.83, b.h * 0.95, d, false, uOff);
      dome(roofS(), b.x, b.h * 0.95, b.z, rad * 0.8, d, 2.2, n);
      break;
    }
  }
}
