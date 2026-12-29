import * as THREE from 'three/webgpu';
import { T, type N } from '../core/tsl';
import type { Burnable } from './Burnable';
import { BB_MIN, BB_MAX } from '../core/blackbody';

const { Fn, vec2, vec3, vec4, float, uniform, texture, texture3D, mix, smoothstep, clamp, max, positionLocal, positionView, normalView, normalWorld, cross, sign, abs, dot, normalize } = T;

export interface BurnShared { noise: THREE.Data3DTexture; worley: THREE.Data3DTexture; lut: THREE.DataTexture; time: N }

/** Bump from an arbitrary scalar height, using screen derivatives. */
export const bumpFrom = Fn(([h, scale, n]: N[]) => {
  const px = positionView.dFdx(), py = positionView.dFdy();
  const r1 = cross(py, n), r2 = cross(n, px), det = dot(px, r1);
  const g = r1.mul(h.dFdx()).add(r2.mul(h.dFdy())).mul(sign(det)).mul(scale);
  return normalize(n.mul(abs(det)).sub(g));
});

/** Same idea, but re-evaluates `h(p)` one pixel over, which avoids 2x2 block artefacts. */
export function bumpField(h: (p: N) => N, p: N, n: N): N {
  const dx = p.dFdx(), dy = p.dFdy(), px = positionView.dFdx(), py = positionView.dFdy();
  const h0 = h(p).toVar(), hx = h(p.add(dx)).sub(h0), hy = h(p.add(dy)).sub(h0);
  const r1 = cross(py, n), r2 = cross(n, px), det = dot(px, r1);
  // fade the relief once it is smaller than a pixel
  const fade = smoothstep(0.03, 0.004, T.length(dx).add(T.length(dy)));
  return normalize(n.mul(abs(det)).sub(r1.mul(hx).add(r2.mul(hy)).mul(sign(det)).mul(fade)));
}

export interface SurfaceIn { color: N; roughness: N; metalness?: N; normal?: N }

/**
 * Damage layer driven by the burn grid: browning, black alligator char, glowing cracks
 * that breathe with the air, then ash. `grain` is the axis the cracks run along.
 */
export function burnSurface(mat: THREE.MeshStandardNodeMaterial, b: Burnable, S: BurnShared, s: SurfaceIn, o: { grain?: 'x' | 'y' | 'z'; kind?: 'wood' | 'paint' | 'leaf'; scale?: number; center?: N; /** coordinates that move with the piece of wood, for grain and cracks */ coord?: N } = {}) {
  const uMin = uniform(b.min), uSize = uniform(b.size), kind = o.kind ?? 'wood', sc = o.scale ?? 1;
  const p = (o.center ?? positionLocal), uvw = p.sub(uMin).div(uSize);
  const lp = (o.coord ?? positionLocal).mul(sc);
  // wander off the cell grid so the burn front is ragged, never a row of cells
  const wv = texture3D(S.noise, lp.mul(0.9)).xyz.sub(0.5).mul(2.6).add(texture3D(S.noise, lp.mul(3.1)).xyz.sub(0.5).mul(1.3));
  const st = texture3D(b.texture, uvw.add(wv.mul(b.cell).div(uSize))).toVar('burnState');
  const g = o.grain ?? 'x', str = vec3(g === 'x' ? 0.55 : 1, g === 'y' ? 0.55 : 1, g === 'z' ? 0.55 : 1);
  const n1 = texture3D(S.noise, lp.mul(0.55)).a.toVar(), n2 = texture3D(S.noise, lp.mul(2.3)).a.toVar();
  const n = n1.mul(0.6).add(n2.mul(0.4)).sub(0.5).toVar();
  const K = st.r.mul(1100).add(291).toVar();
  const bb = (k: N) => texture(S.lut, vec2(clamp(k.sub(BB_MIN).div(BB_MAX - BB_MIN), 0.004, 0.996), 0.5)).rgb.mul(smoothstep(720, 980, k));
  // coals are exposed for the dark: same colour, gentler falloff in brightness
  const ember = (k: N) => bb(k).mul(T.pow(float(1900).div(clamp(k, 700, 1900)), 3.3));

  if (kind === 'paint') {
    const peak = st.a.mul(1100).add(291).add(n.mul(230)).toVar();
    const blister = smoothstep(430, 540, peak).mul(smoothstep(760, 640, peak)).toVar(), lost = smoothstep(640, 760, peak).toVar();
    const bub = texture3D(S.worley, positionLocal.mul(5)).g;
    const soot = smoothstep(380, 620, peak).mul(0.93), burnt = smoothstep(0.25, 0.9, st.b.add(n.mul(0.7)));
    const oxide = mix(vec3(0.052, 0.045, 0.042), vec3(0.24, 0.115, 0.062), smoothstep(-0.12, 0.2, n).mul(burnt)).toVar();
    const paint = mix(s.color, vec3(0.022, 0.02, 0.018), soot.mul(smoothstep(-0.45, 0.1, n.add(soot.sub(0.5)))));
    mat.colorNode = vec4(mix(paint, oxide, lost), 1);
    mat.roughnessNode = mix(mix(s.roughness, 0.92, soot), 0.95, lost);
    mat.metalnessNode = float(s.metalness ?? 0).mul(float(1).sub(soot));
    mat.normalNode = bumpFrom(blister.mul(smoothstep(0.42, 0.05, bub)).mul(0.006).add(lost.mul(n2).mul(0.0016)), 1, s.normal ?? normalView);
    mat.emissiveNode = ember(K).mul(smoothstep(820, 1080, K.add(n.mul(60)))).mul(0.9);
    return st;
  }

  const char = st.g.add(n.mul(0.62).mul(smoothstep(0, 0.12, st.g)).mul(smoothstep(1.05, 0.55, st.g))).toVar();
  const brown = smoothstep(0.02, 0.3, char).toVar(), black = smoothstep(0.24, 0.5, char).toVar();
  const wp = lp.add(vec3(n1, n2, n1.oneMinus()).sub(0.5).mul(0.05)).mul(str);
  // char shrinks into blocks: a few deep splits, a finer checker between them, both uneven
  const w1 = texture3D(S.worley, wp.mul(1.9)).r, w2 = texture3D(S.worley, wp.mul(vec3(1.25, 1, 1)).mul(5.3).add(0.37)).r;
  const deep = smoothstep(0.35, 0.85, st.g).toVar(), open = smoothstep(0.32, 0.72, n1).toVar();
  const c1 = smoothstep(mix(0.02, 0.11, open.mul(deep)), 0, w1), c2 = smoothstep(mix(0.02, 0.13, open), 0, w2);
  const crack = max(c1, c2.mul(0.55)).mul(black).toVar();
  const ashy = smoothstep(0.2, 0.75, st.b.mul(1.1).add(n.mul(1.25)).sub(float(1).sub(normalWorld.y).mul(0.22))).mul(black).toVar();

  const charC = mix(vec3(0.021, 0.019, 0.018), vec3(0.05, 0.048, 0.047), n2.mul(n2)).mul(float(1).sub(crack.mul(0.75)));
  const ashC = mix(vec3(0.11, 0.106, 0.102), vec3(0.3, 0.29, 0.28), n2);
  let col: N = mix(s.color, s.color.mul(vec3(0.34, 0.2, 0.12)), brown);
  col = mix(col, charC, black); col = mix(col, ashC, ashy.mul(float(1).sub(crack.mul(0.8))));
  mat.colorNode = vec4(col, 1);
  // fresh char has a faint graphite sheen
  mat.roughnessNode = mix(s.roughness, mix(0.72, 1, ashy), black);
  mat.metalnessNode = float(0);

  // coals breathe: slow drifting patches brighten as air moves over them
  const breath = texture3D(S.noise, lp.mul(0.33).add(vec3(S.time.mul(0.035), S.time.mul(0.05), S.time.mul(0.021)))).a;
  const shimmer = texture3D(S.noise, lp.mul(1.4).add(vec3(S.time.mul(0.11), S.time.mul(-0.16), 0))).a;
  const air = smoothstep(0.24, 0.76, breath.mul(0.65).add(shimmer.mul(0.35))).toVar();
  const hot = K.add(air.sub(0.6).mul(380)).add(n.mul(160)).toVar();
  const edge = smoothstep(0.16, 0.3, char).mul(smoothstep(0.5, 0.36, char)).mul(smoothstep(0.42, 0.6, st.r));
  // skin of a coal glows in worn patches, not everywhere at once
  const surf = smoothstep(930, 1290, hot.add(n2.sub(0.5).mul(420))).mul(deep).mul(mix(1, 0.25, ashy)).mul(n2.mul(0.9).add(0.25));
  const glow = max(crack.mul(smoothstep(0.3, 0.62, st.r)).mul(air.mul(0.8).add(0.2)), max(surf.mul(0.5), edge.mul(0.35)));
  mat.emissiveNode = ember(hot.add(crack.mul(200))).mul(glow).mul(kind === 'leaf' ? 5 : 11);
  const relief = (q: N) => {
    const a = texture3D(S.noise, q.mul(0.55)).a, c = texture3D(S.noise, q.mul(2.3)).a, w = q.add(vec3(a, c, a.oneMinus()).sub(0.5).mul(0.05)).mul(str);
    return smoothstep(0.1, 0, texture3D(S.worley, w.mul(1.9)).r).mul(-0.008).add(smoothstep(0.12, 0, texture3D(S.worley, w.mul(vec3(1.25, 1, 1)).mul(5.3).add(0.37)).r).mul(-0.0035)).add(c.mul(0.003)).mul(black).div(sc);
  };
  mat.normalNode = bumpField(relief, lp, s.normal ?? normalView);
  return st;
}

/** Tileable cellular noise: r = distance to cell border, g = distance to cell centre. */
export function makeWorley(size = 48, per = 6, seed = 9): THREE.Data3DTexture {
  let s = seed; const r = () => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const pts = new Float32Array(per ** 3 * 3); for (let i = 0; i < pts.length; i++) pts[i] = r();
  const d = new Uint8Array(size ** 3 * 4);
  for (let z = 0, q = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++, q += 4) {
    const X = x / size * per, Y = y / size * per, Z = z / size * per, i = X | 0, j = Y | 0, k = Z | 0; let a = 9, b = 9;
    for (let c = -1; c < 2; c++) for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) {
      const o = ((((k + c + per) % per) * per + (j + v + per) % per) * per + (i + u + per) % per) * 3;
      const e = Math.hypot(i + u + pts[o] - X, j + v + pts[o + 1] - Y, k + c + pts[o + 2] - Z);
      if (e < a) { b = a; a = e; } else if (e < b) b = e;
    }
    d[q] = Math.min(255, (b - a) * 255); d[q + 1] = Math.min(255, a * 220); d[q + 3] = 255;
  }
  const t = new THREE.Data3DTexture(d, size, size, size);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}
