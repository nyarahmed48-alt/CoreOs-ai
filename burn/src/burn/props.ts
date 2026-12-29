import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { T } from '../core/tsl';
import { Burnable } from './Burnable';
import { WOOD, OIL, LEAF, TWIG, METAL, KINDLING } from './materials';
import { burnSurface, type BurnShared } from './burnShader';
import { barkTexture, woodEndTexture, paintTexture, type PBR } from '../world/textures';
import { rng, tileNoise2, lerp } from '../core/noise';
import type { SolidPrim } from '../fire/FluidSim';

const { texture, uv, normalMap, mix, vec3, vec4, attribute, float, positionLocal, smoothstep, texture3D, uniform, step, frontFacing, normalView, select, sin } = T;

export interface Prop { group: THREE.Group; burnable: Burnable; solids: SolidPrim[] }
let bark: PBR | null = null, end: PBR | null = null;
export const barkSet = () => (bark ??= barkTexture()), endSet = () => (end ??= woodEndTexture());

const wob = tileNoise2(91);

/** Log along +x, origin at its middle. `aEnd` marks cut faces, `aLog` is grain space. */
export function logGeometry(len: number, rad: number, seed: number, seg = 40, rings = 56, bend = 0.05): THREE.BufferGeometry {
  const pos: number[] = [], uvs: number[] = [], endA: number[] = [], idx: number[] = [], lp: number[] = [], r0 = rng(seed), off = r0() * 10;
  const radAt = (t: number, a: number) => rad * (1 - 0.1 * (t - 0.5)) * (1 + (wob(a / 6.2832 + off, t + off, 3, 4, 3) - 0.5) * 0.24 + (wob(a / 6.2832, t * 2 + off, 14, 10, 2) - 0.5) * 0.085);
  const cy = (t: number) => Math.sin(t * Math.PI) * bend * len * 0.5, cz = (t: number) => Math.sin(t * Math.PI * 1.6 + off) * bend * len * 0.25;
  const put = (x: number, y: number, z: number, u: number, v: number, e: number) => { pos.push(x, y, z); uvs.push(u, v); endA.push(e); lp.push(x + off, y, z + off); };
  const uRep = Math.max(1, Math.round(rad * 2 * Math.PI / 0.5));
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= seg; j++) {
    const t = i / rings, a = j / seg * Math.PI * 2, r = radAt(t, a % (Math.PI * 2 - 1e-6));
    put((t - 0.5) * len, cy(t) + Math.cos(a) * r, cz(t) + Math.sin(a) * r, j / seg * uRep, t * len / 0.75, 0);
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, b = a + seg + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  for (const e of [0, 1]) {
    const base = pos.length / 3, sgn = e ? 1 : -1; put((e - 0.5) * len + sgn * rad * 0.03, cy(e), cz(e), 0.5, 0.5, 1);
    for (let k = 1; k <= 3; k++) for (let j = 0; j <= seg; j++) { const a = j / seg * Math.PI * 2, q = k / 3, r = radAt(e, a % (Math.PI * 2 - 1e-6)) * q; put((e - 0.5) * len + sgn * rad * 0.03 * (1 - q * q), cy(e) + Math.cos(a) * r, cz(e) + Math.sin(a) * r, 0.5 + Math.cos(a) * 0.48 * q, 0.5 + Math.sin(a) * 0.48 * q, 1); }
    for (let j = 0; j < seg; j++) e ? idx.push(base, base + 1 + j, base + 2 + j) : idx.push(base, base + 2 + j, base + 1 + j);
    for (let k = 0; k < 2; k++) for (let j = 0; j < seg; j++) { const a = base + 1 + k * (seg + 1) + j, b = a + seg + 1; e ? idx.push(a, b, a + 1, a + 1, b, b + 1) : idx.push(a, a + 1, b, a + 1, b + 1, b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aEnd', new THREE.Float32BufferAttribute(endA, 1)); g.setAttribute('aLog', new THREE.Float32BufferAttribute(lp, 3));
  g.setIndex(idx); g.computeVertexNormals();
  // weld the seam normals
  const n = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i <= rings; i++) { const a = i * (seg + 1), b = a + seg; const v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z); }
  return g;
}

/** Bark and cut-end surface shared by every log. */
export function logSurface() {
  const B = barkSet(), E = endSet(), e = attribute('aEnd', 'float');
  return {
    color: mix(texture(B.map, uv()).rgb, texture(E.map, uv()).rgb, e),
    roughness: mix(texture(B.roughnessMap, uv()).r, 0.85, e),
    normal: normalMap(mix(texture(B.normalMap, uv()).xyz, texture(E.normalMap, uv()).xyz, e), T.vec2(1.1, 1.1)),
  };
}
export function logMaterial() { const m = new THREE.MeshStandardNodeMaterial(), s = logSurface(); m.colorNode = vec4(s.color, 1); m.roughnessNode = s.roughness; m.normalNode = s.normal; return m; }

interface Piece { a: THREE.Vector3; b: THREE.Vector3; r: number; mat: number }
/** Cell sampler for a set of round sticks. */
function stickSampler(pieces: Piece[], cell: number) {
  const ab = new THREE.Vector3(), ap = new THREE.Vector3(), q = new THREE.Vector3();
  return (p: THREE.Vector3) => {
    let best: Piece | null = null, bd = 1e9, bt = 0;
    for (const s of pieces) { ab.subVectors(s.b, s.a); ap.subVectors(p, s.a); const t = THREE.MathUtils.clamp(ap.dot(ab) / ab.lengthSq(), 0, 1); q.copy(s.a).addScaledVector(ab, t); const d = q.distanceTo(p) - s.r; if (d < bd) { bd = d; best = s; bt = t; } }
    if (!best || bd > cell * 0.3) return null;
    ab.subVectors(best.b, best.a); q.copy(best.a).addScaledVector(ab, bt); const n = p.clone().sub(q); if (n.lengthSq() < 1e-7) n.set(0, 1, 0); n.normalize();
    return { mat: best.mat, exit: q.addScaledVector(n, best.r + cell * 0.25), surface: bd > -cell * 0.95 };
  };
}

export function makeLog(S: BurnShared): Prop {
  const len = 1.9, rad = 0.19, group = new THREE.Group(), gs = [logGeometry(len, rad, 3, 56, 110, 0.05)];
  // a snapped branch stub
  const stub = logGeometry(0.3, 0.045, 8, 14, 10, 0.1); stub.rotateZ(0.95); stub.translate(0.34, 0.24, 0.05); gs.push(stub);
  const geo = mergeGeometries(gs)!, m = new THREE.MeshStandardNodeMaterial();
  const box = new THREE.Box3(new THREE.Vector3(-len / 2 - 0.02, -0.24, -0.25), new THREE.Vector3(len / 2 + 0.02, 0.44, 0.25));
  const cell = 0.045, V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), bow = (t: number) => Math.sin(t * Math.PI) * 0.0475;
  const pieces: Piece[] = []; for (let i = 0; i < 5; i++) pieces.push({ a: V(-len / 2 + len * i / 5, bow(i / 5), 0), b: V(-len / 2 + len * (i + 1) / 5, bow((i + 1) / 5), 0), r: rad, mat: WOOD });
  pieces.push({ a: V(0.27, 0.14, 0.05), b: V(0.42, 0.35, 0.05), r: 0.045, mat: WOOD });
  const burnable = new Burnable(group, box, cell, stickSampler(pieces, cell), 3);
  burnSurface(m, burnable, S, logSurface(), { grain: 'x', coord: attribute('aLog', 'vec3') });
  const mesh = new THREE.Mesh(geo, m); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); group.name = 'Log';
  return { group, burnable, solids: [{ center: V(0, 0.02, 0), axis: V(1, 0, 0), radius: rad * 0.95, half: len / 2 }] };
}

export function makeDrum(S: BurnShared): Prop {
  const R = 0.29, H = 0.88, group = new THREE.Group(), pts: THREE.Vector2[] = [];
  const prof: [number, number][] = [[0, 0.012], [R - 0.012, 0.012], [R + 0.006, 0], [R + 0.009, 0.012], [R, 0.026]];
  for (let y = 0.05; y < H - 0.03; y += 0.0125) { let b = 0; for (const c of [0.3, 0.58]) b += 0.017 * Math.exp(-(((y - c) / 0.017) ** 2)); prof.push([R + b, y]); }
  prof.push([R, H - 0.02], [R + 0.009, H - 0.012], [R + 0.009, H], [R - 0.004, H + 0.004], [R - 0.01, H - 0.01], [R - 0.012, H - 0.05], [R - 0.012, 0.1]);
  for (const [x, y] of prof) pts.push(new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(pts, 72), P = geo.attributes.position as THREE.BufferAttribute, U = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < P.count; i++) { // dents
    const a = Math.atan2(P.getZ(i), P.getX(i)), y = P.getY(i), d = Math.exp(-((((a - 1.1) / 0.33) ** 2) + ((y - 0.45) / 0.1) ** 2)) * 0.03 + Math.exp(-((((a + 0.6) / 0.25) ** 2) + ((y - 0.72) / 0.07) ** 2)) * 0.022 + (wob(a / 6.283 + 0.5, y, 5, 3, 3) - 0.5) * 0.008, r = Math.hypot(P.getX(i), P.getZ(i));
    if (r > 0.2) { P.setX(i, P.getX(i) * (1 - d / r)); P.setZ(i, P.getZ(i) * (1 - d / r)); } U.setXY(i, U.getX(i) * 2, y / 0.9);
  }
  geo.computeVertexNormals();
  const cell = 0.055, oilY = 0.76, box = new THREE.Box3(new THREE.Vector3(-R - 0.02, 0, -R - 0.02), new THREE.Vector3(R + 0.02, H + 0.02, R + 0.02));
  const burnable = new Burnable(group, box, cell, (p) => {
    const r = Math.hypot(p.x, p.z);
    if (r > R + cell * 0.4) return null;
    if (r > R - cell * 0.75) return { mat: METAL, exit: p.clone(), surface: true };
    if (p.y > oilY || p.y < oilY - cell * 1.6) return null;
    return { mat: OIL, exit: new THREE.Vector3(p.x * 1.02, H - 0.03, p.z * 1.02), surface: true };
  }, 5);
  const pt = paintTexture(), m = new THREE.MeshStandardNodeMaterial(); m.side = THREE.DoubleSide;
  // a faded stencil band keeps it from reading as a plain cylinder
  const band = step(0.4, uv().y).mul(step(uv().y, 0.555));
  const col = mix(texture(pt.map, uv()).rgb, texture(pt.map, uv()).rgb.mul(0.45).add(vec3(0.3, 0.29, 0.26).mul(texture(pt.roughnessMap, uv()).r.oneMinus())), band.mul(0.85));
  burnSurface(m, burnable, S, { color: col, roughness: texture(pt.roughnessMap, uv()).r, metalness: float(0.25), normal: normalMap(texture(pt.normalMap, uv()).xyz, T.vec2(0.8, 0.8)) }, { kind: 'paint' });
  const mesh = new THREE.Mesh(geo, m); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
  const oilM = new THREE.MeshStandardNodeMaterial({ color: 0x050403, roughness: 0.09, metalness: 0 }), oil = new THREE.Mesh(new THREE.CircleGeometry(R - 0.012, 48), oilM); oil.rotation.x = -Math.PI / 2; oil.position.y = oilY; group.add(oil);
  group.name = 'Oil drum';
  return { group, burnable, solids: [{ center: new THREE.Vector3(0, H / 2 - 0.02, 0), axis: new THREE.Vector3(0, 1, 0), radius: R, half: H / 2 - 0.02 }] };
}

function leafGeometry() {
  // pointed oval with a folded midrib, tip up +y
  const w = [0, 0.3, 0.42, 0.3, 0], pos: number[] = [], idx: number[] = [], uvs: number[] = [];
  w.forEach((x, i) => { const y = i / 4, b = Math.sin(y * 2.2) * 0.16; pos.push(-x, y, b + x * 0.32, 0, y, b, x, y, b + x * 0.32); uvs.push(0, y, 0.5, y, 1, y); if (i < 4) { const a = i * 3; idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3, a + 1, a + 2, a + 4, a + 2, a + 5, a + 4); } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

export function makeBush(S: BurnShared, leaves = 2600): Prop {
  const group = new THREE.Group(), r = rng(12), V3 = THREE.Vector3, tubes: THREE.BufferGeometry[] = [], tips: { p: THREE.Vector3; d: THREE.Vector3 }[] = [], segs: [THREE.Vector3, THREE.Vector3][] = [];
  const twig = (p: THREE.Vector3, d: THREE.Vector3, len: number, rad: number, depth: number) => {
    const pts = [p.clone()], q = p.clone(), dir = d.clone(), n = 4;
    for (let i = 0; i < n; i++) { dir.x += (r() - 0.5) * 0.42; dir.z += (r() - 0.5) * 0.42; dir.y += (r() - 0.35) * 0.2; dir.normalize(); q.addScaledVector(dir, len / n); segs.push([pts[pts.length - 1], q.clone()]); pts.push(q.clone()); if (depth < 3 || i > 0) tips.push({ p: q.clone(), d: dir.clone() }); }
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 5, rad, depth ? 4 : 6); tubes.push(g);
    if (depth > 0) for (let k = 0, m = depth === 3 ? 4 : 3; k < m; k++) { const s = pts[1 + Math.floor(r() * 4)]; const a = r() * 6.283, nd = dir.clone().multiplyScalar(0.55).add(new V3(Math.cos(a) * 0.75, 0.28 + r() * 0.35, Math.sin(a) * 0.75)).normalize(); twig(s, nd, len * (0.55 + r() * 0.25), rad * 0.58, depth - 1); }
  };
  for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283 + r() * 0.5, l = 0.35 + r() * 0.55; twig(new V3(Math.cos(a) * 0.07, 0, Math.sin(a) * 0.07), new V3(Math.cos(a) * l, 1, Math.sin(a) * l).normalize(), 0.5 + r() * 0.22, 0.012, 3); }
  const box = new THREE.Box3(); for (const t of tips) box.expandByPoint(t.p); box.min.y = 0; box.expandByVector(new V3(0.06, 0, 0.06)); box.max.y += 0.06;
  const cell = 0.085, dim = box.getSize(new V3()), nx = Math.ceil(dim.x / cell), ny = Math.ceil(dim.y / cell), nz = Math.ceil(dim.z / cell), dens = new Float32Array(nx * ny * nz), wood = new Uint8Array(nx * ny * nz);
  const org = box.getCenter(new V3()).sub(new V3(nx, ny, nz).multiplyScalar(cell / 2));
  const key = (p: THREE.Vector3) => { const x = Math.floor((p.x - org.x) / cell), y = Math.floor((p.y - org.y) / cell), z = Math.floor((p.z - org.z) / cell); return x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz ? -1 : x + y * nx + z * nx * ny; };
  const lg = leafGeometry(), im = new THREE.InstancedMesh(lg, undefined as any, leaves), cen = new Float32Array(leaves * 4), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new V3(0, 1, 0);
  for (let i = 0; i < leaves; i++) {
    const t = tips[Math.floor(r() * tips.length)], p = t.p.clone().add(new V3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.05)); const d = t.d.clone().add(new V3((r() - 0.5) * 2, (r() - 0.4) * 1.1, (r() - 0.5) * 2)).normalize();
    Q.setFromUnitVectors(up, d).multiply(new THREE.Quaternion().setFromAxisAngle(up, r() * 6.283)); const s = 0.042 + r() * 0.036; im.setMatrixAt(i, M.compose(p, Q, new V3(s, s, s))); cen.set([p.x, p.y, p.z, r()], i * 4); const k = key(p); if (k >= 0) dens[k]++;
  }
  for (const [a, b] of segs) for (let t = 0; t <= 1; t += 0.25) { const k = key(a.clone().lerp(b, t)); if (k >= 0) wood[k] = 1; }
  lg.setAttribute('aCen', new THREE.InstancedBufferAttribute(cen, 4));
  const c0 = box.getCenter(new V3());
  const burnable = new Burnable(group, box, cell, (p) => { const k = key(p); if (k < 0 || (!dens[k] && !wood[k])) return null; const o = p.clone().sub(c0).setY(0).multiplyScalar(0.1); return { mat: dens[k] ? LEAF : TWIG, exit: p.clone().add(o), surface: true }; }, 9);
  const tm = new THREE.MeshStandardNodeMaterial(); burnSurface(tm, burnable, S, { color: vec3(0.13, 0.085, 0.055), roughness: float(0.9) }, { grain: 'y', scale: 3 });
  // thin twigs glow as soon as the leaves on them are gone
  const stems = new THREE.Mesh(mergeGeometries(tubes)!, tm); stems.castShadow = true; group.add(stems);

  const lm = new THREE.MeshStandardNodeMaterial(); lm.side = THREE.DoubleSide; const ac = attribute('aCen', 'vec4'), rn = ac.w;
  const st = texture3D(burnable.texture, ac.xyz.sub(uniform(burnable.min)).div(uniform(burnable.size)), 0).toVarying('leafState');
  const gone = smoothstep(0, 1, st.g).add(rn.sub(0.5).mul(0.5)).toVar(), K = st.r.mul(1100).add(291);
  const along = uv().y, eaten = gone.sub(along.oneMinus().mul(0.22)).toVar();
  const green = mix(vec3(0.045, 0.075, 0.018), vec3(0.15, 0.16, 0.04), rn), dry = mix(vec3(0.2, 0.12, 0.035), vec3(0.3, 0.17, 0.05), rn);
  const vein = smoothstep(0.0, 0.06, T.abs(uv().x.sub(0.5))).mul(0.3).add(0.7);
  let c: any = mix(green, dry, smoothstep(0.55, 0.9, rn).mul(0.8)); c = mix(c, dry.mul(0.8), smoothstep(0.02, 0.3, st.a.add(rn.mul(0.08)).sub(0.08))); c = mix(c, vec3(0.018, 0.015, 0.013), smoothstep(0.25, 0.5, gone));
  lm.colorNode = vec4(c.mul(vein), 1); lm.roughnessNode = mix(0.55, 1, smoothstep(0.1, 0.4, gone));
  lm.opacityNode = step(eaten, 0.76); lm.alphaTest = 0.5;
  lm.emissiveNode = texture(S.lut, T.vec2(T.clamp(K.add(150).sub(900).div(1400), 0.01, 0.99), 0.5)).rgb.mul(smoothstep(0.58, 0.74, eaten)).mul(smoothstep(0.3, 0.55, st.r)).mul(9);
  lm.normalNode = select(frontFacing, normalView, normalView.negate());
  // heat curls and shrivels them before they burn away; wind rustles them
  const sh = smoothstep(0.08, 0.55, gone).mul(0.55), rel = positionLocal.sub(ac.xyz);
  lm.positionNode = ac.xyz.add(rel.mul(sh.oneMinus())).add(vec3(sin(S.time.mul(2.1).add(rn.mul(30))), 0, sin(S.time.mul(1.7).add(rn.mul(41)))).mul(0.0035)).add(vec3(0, sh.mul(-0.012), 0));
  im.material = lm; im.castShadow = im.receiveShadow = true; im.frustumCulled = false; group.add(im); group.name = 'Bush';
  return { group, burnable, solids: [] };
}

/** Campfire of any size: s = 0 (a handful of sticks) .. 1 (bonfire). */
export function makeCampfire(S: BurnShared, s: number): Prop & { radius: number; height: number } {
  const group = new THREE.Group(), r = rng(31 + Math.round(s * 10)), V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const n = Math.round(lerp(6, 13, s)), len = lerp(0.36, 2.1, Math.pow(s, 1.15)), rad = lerp(0.021, 0.095, s), foot = len * 0.42, topR = rad * 1.5;
  const geos: THREE.BufferGeometry[] = [], pieces: Piece[] = [], solids: SolidPrim[] = [], X = V(1, 0, 0);
  const stick = (a: THREE.Vector3, b: THREE.Vector3, rr: number, mat: number, seed: number) => {
    const d = b.clone().sub(a), l = d.length(), g = logGeometry(l, rr, seed, mat === KINDLING ? 8 : 26, mat === KINDLING ? 8 : 40, 0.018), q = new THREE.Quaternion().setFromUnitVectors(X, d.clone().normalize());
    g.rotateX(r() * 6.283); g.applyQuaternion(q); const m = a.clone().add(b).multiplyScalar(0.5); g.translate(m.x, m.y, m.z); geos.push(g); pieces.push({ a, b, r: rr, mat });
    if (mat === WOOD && solids.length < 14) solids.push({ center: m, axis: d.normalize(), radius: rr * 0.8, half: l * 0.46 });
  };
  // two base logs, then a leaning ring, then kindling in the heart
  const bl = len * 0.62; for (const k of [-1, 1]) stick(V(-bl / 2, rad * 0.95, k * foot * 0.36), V(bl / 2, rad * 0.95, k * foot * 0.42), rad * 1.05, WOOD, 100 + k);
  for (let i = 0; i < n; i++) {
    const a = i / n * 6.283 + (r() - 0.5) * 0.3, f = foot * (0.92 + r() * 0.2), t = topR * (0.7 + r() * 0.9), a2 = a + Math.PI * 0.82 + r() * 0.5, L = len * (0.85 + r() * 0.25), ex = Math.cos(a) * f - Math.cos(a2) * t, ez = Math.sin(a) * f - Math.sin(a2) * t, h = Math.sqrt(Math.max(0.02, L * L - ex * ex - ez * ez));
    stick(V(Math.cos(a) * f, rad * 0.6, Math.sin(a) * f), V(Math.cos(a2) * t, h * 0.94, Math.sin(a2) * t), rad * (0.78 + r() * 0.45), WOOD, 200 + i);
  }
  const kn = Math.round(lerp(16, 34, s)); for (let i = 0; i < kn; i++) { const a = r() * 6.283, q = foot * 0.5 * Math.sqrt(r()), y = rad * 0.5 + r() * len * 0.16, l = len * (0.2 + r() * 0.2), b = r() * 6.283; stick(V(Math.cos(a) * q - Math.cos(b) * l / 2, y, Math.sin(a) * q - Math.sin(b) * l / 2), V(Math.cos(a) * q + Math.cos(b) * l / 2, y + (r() - 0.3) * l * 0.5, Math.sin(a) * q + Math.sin(b) * l / 2), rad * (0.16 + r() * 0.16), KINDLING, 300 + i); }
  const box = new THREE.Box3(); for (const p of pieces) { box.expandByPoint(p.a); box.expandByPoint(p.b); } box.expandByScalar(rad * 1.2); box.min.y = 0; const cell = Math.max(rad * 0.62, box.getSize(V(0, 0, 0)).x / 40);
  const burnable = new Burnable(group, box, cell, stickSampler(pieces, cell), 17), m = new THREE.MeshStandardNodeMaterial();
  const L = logSurface(), sooted = mix(1, 0.1, smoothstep(0.35, 0.8, positionLocal.y.div(box.max.y))); // tips sit in the flame and soot up at once
  burnSurface(m, burnable, S, { ...L, color: L.color.mul(sooted).mul(attribute('aEnd', 'float').mul(-0.65).add(1)) }, { grain: 'x', coord: attribute('aLog', 'vec3'), scale: lerp(2.2, 1, s) }); m.colorNode = vec4((m.colorNode as any).rgb.mul(mix(1, 0.06, smoothstep(0.55, 0.92, positionLocal.y.div(box.max.y)))), 1);
  // flames wrap the pile on every side, so a point light inside it must not be blocked by it
  const mesh = new THREE.Mesh(mergeGeometries(geos)!, m); mesh.castShadow = false; mesh.receiveShadow = false; group.add(mesh); group.name = 'Campfire';
  return { group, burnable, solids, radius: foot, height: box.max.y };
}
