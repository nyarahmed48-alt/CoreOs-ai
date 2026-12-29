import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { T } from '../core/tsl';
import { rng, tileNoise2, smooth, lerp } from '../core/noise';
import { groundTexture, rockTexture, pineBranchTexture, pineTreeTexture } from './textures';
import { barkSet, logGeometry, logMaterial } from '../burn/props';

const { Fn, vec2, vec3, vec4, float, uniform, texture, texture3D, mix, smoothstep, max, pow, dot, normalize, positionWorld, positionLocal, uv, normalMap, normalView, frontFacing, select, sin, floor, fract, hash, length, attribute, exp, abs, cameraPosition } = T;

export type TimeOfDay = 'night' | 'golden' | 'overcast';
export interface Look { sun: THREE.Color; sunI: number; dir: THREE.Vector3; exposure: number; smokeSun: THREE.Color; smokeAmb: THREE.Color; bloom: number; flame: number; fireLight: number }

const n2 = tileNoise2(61), n3 = tileNoise2(62);
export const LAKE = { x: 2, z: -46, r: 38 }, WATER_Y = -0.42;
export const CAMP = new THREE.Vector3(0, 0, 0), YARD = new THREE.Vector3(19, 0, 15);
const FLAT = [{ x: 0, z: 0.6, r: 5.6 }, { x: 19, z: 15, r: 7.5 }];

export function heightAt(x: number, z: number) {
  const u = (x + 128) / 256, v = (z + 128) / 256, big = (n2(u, v, 7, 7, 4) - 0.5) * 3.2 + (n3(u, v, 40, 40, 3) - 0.5) * 0.34;
  const dl = Math.hypot(x - LAKE.x, (z - LAKE.z) * 1.04) + (n2(u, v, 18, 18, 3) - 0.5) * 9, shore = smooth(LAKE.r - 5, LAKE.r + 9, dl), far = smooth(46, 100, Math.hypot(x, z));
  let h = lerp(-2.6, 0.12 + Math.max(-0.1, big) * smooth(LAKE.r + 2, LAKE.r + 26, dl), shore) + far * 9 * smooth(LAKE.r + 4, LAKE.r + 30, dl);
  for (const f of FLAT) { const d = Math.hypot(x - f.x, z - f.z); h = lerp(0 + (n3(u, v, 90, 90, 2) - 0.5) * 0.02, h, smooth(f.r * 0.72, f.r * 1.5, d)); }
  return h;
}

/** One standing pine: where it is, and the pieces needed to draw it on its own once it burns. */
export interface Tree { x: number; z: number; y: number; scale: number; height: number; start: number; variant: number; matrix: THREE.Matrix4; index: number }

export class World {
  readonly trees: Tree[] = []; readonly treeParts: { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry; meshes: THREE.InstancedMesh[] }[] = [];
  /** Takes a tree out of the instanced forest, or puts it back. */
  hideTree(t: Tree, hidden: boolean) { const m = hidden ? new THREE.Matrix4().makeScale(0, 0, 0) : t.matrix; for (const im of this.treeParts[t.variant].meshes) { im.setMatrixAt(t.index, m); im.instanceMatrix.needsUpdate = true; } }
  /** Needle cards that sway; `eaten` 0..1 burns the needles off and leaves the stem. */
  needles!: () => { mat: THREE.MeshStandardNodeMaterial; tex: any; shade: any };
  readonly scene: THREE.Scene; readonly sun: THREE.DirectionalLight; readonly hemi: THREE.HemisphereLight;
  look!: Look; readonly time = uniform(0); readonly wind = uniform(new THREE.Vector3());
  readonly trunks: { x: number; z: number; r: number }[] = [];
  private zen = uniform(new THREE.Color()); private hor = uniform(new THREE.Color()); private sunC = uniform(new THREE.Color()); private sunD = uniform(new THREE.Vector3(0, 1, 0)); private night = uniform(1); private cloud = uniform(0.5); private fogC = uniform(new THREE.Color()); private fogD = uniform(0.01);
  private env?: THREE.RenderTarget; private pmrem: THREE.PMREMGenerator; private skyScene = new THREE.Scene();
  readonly rockMat: THREE.MeshStandardNodeMaterial; readonly camp = new THREE.Group(); private lantern!: THREE.PointLight; private grass?: THREE.InstancedMesh;

  constructor(renderer: THREE.WebGPURenderer, private noise: THREE.Data3DTexture, scorch: THREE.DataTexture, scorchOrigin: THREE.Vector2, scorchSize: number, q: { grass: number; trees: number; shadow: number }) {
    const scene = this.scene = new THREE.Scene(); this.pmrem = new THREE.PMREMGenerator(renderer);
    this.sun = new THREE.DirectionalLight(0xffffff, 1); this.sun.castShadow = true; this.sun.shadow.mapSize.set(q.shadow, q.shadow); this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.035; this.sun.shadow.radius = 3;
    const sc = this.sun.shadow.camera; sc.left = sc.bottom = -17; sc.right = sc.top = 17; sc.near = 1; sc.far = 110; scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 1); scene.add(this.hemi);
    scene.add(this.makeSky()); const s2 = this.makeSky(); this.skyScene.add(s2);
    const d = length(positionWorld.sub(cameraPosition)), fy = exp(max(positionWorld.y, 0).mul(-0.05));
    scene.fogNode = T.fog(this.fogC, float(1).sub(exp(d.mul(this.fogD).negate())).mul(fy.mul(0.7).add(0.3)));
    this.rockMat = this.makeRockMat();
    const uO = uniform(scorchOrigin), sample = (p: any) => { const suv = p.sub(uO).div(scorchSize); const ins = suv.x.greaterThan(0).and(suv.x.lessThan(1)).and(suv.y.greaterThan(0)).and(suv.y.lessThan(1)); return select(ins, texture(scorch, suv, 0), vec4(0)); };
    this.makeTerrain(sample); this.makeLake(); this.makeTrees(q.trees); this.makeTreeline(Math.round(q.trees * 5)); this.makeGrass(q.grass, sample); this.makeRocks(); this.makeCamp(); this.setTime('night');
  }

  private makeSky() {
    const m = new THREE.MeshBasicNodeMaterial(); m.side = THREE.BackSide; m.depthWrite = false; (m as any).fog = false;
    m.colorNode = Fn(() => {
      const d = normalize(positionLocal).toVar(), y = max(d.y, 0).toVar(), sd = max(dot(d, this.sunD), 0).toVar();
      const c = mix(this.hor, this.zen, pow(y, 0.42)).toVar();
      c.addAssign(this.sunC.mul(pow(sd, 7).mul(0.16).add(pow(sd, 90).mul(0.4)).add(smoothstep(0.99982, 0.99990, sd).mul(mix(42, 7, this.night)))));
      // stars on a cube-ish lattice, varied in brightness and tint
      const star = (sc: number, th: number) => { const q = d.mul(sc), id = floor(q).add(700), h = hash(dot(id, vec3(127.1, 311.7, 74.7))), o = vec3(hash(h.mul(917.3)), hash(h.mul(371.9)), hash(h.mul(133.7))).mul(0.6).add(0.2), r = length(fract(q).sub(o)); return smoothstep(0.13, 0.0, r).mul(smoothstep(th, 1, h)).mul(mix(vec3(1, 0.82, 0.66), vec3(0.7, 0.83, 1), hash(h.mul(53.1)))); };
      const band = pow(max(float(1).sub(abs(dot(d, normalize(vec3(0.55, 0.42, 0.72))))), 0), 7), mw = texture3D(this.noise, d.mul(1.1), 0).a.mul(texture3D(this.noise, d.mul(2.6), 0).a);
      const st = star(95, 0.985).mul(1.5).add(star(190, 0.98).mul(0.55)).mul(band.mul(0.9).add(0.7)).add(vec3(0.62, 0.7, 1).mul(band).mul(mw).mul(0.05));
      c.addAssign(st.mul(this.night).mul(smoothstep(0.02, 0.22, d.y)));
      const p = d.xz.div(y.add(0.14)), t = this.time.mul(0.0022), q = vec3(p.x.mul(0.13).add(t), 0.3, p.y.mul(0.13));
      const f = texture3D(this.noise, q, 0).a.mul(0.6).add(texture3D(this.noise, q.mul(2.7).add(0.2), 0).a.mul(0.28)).add(texture3D(this.noise, q.mul(6.9), 0).a.mul(0.12));
      const cl = smoothstep(mix(0.66, 0.26, this.cloud), mix(0.86, 0.72, this.cloud), f).mul(smoothstep(0.0, 0.2, d.y)).toVar();
      const lit = mix(this.hor, this.zen, 0.35).mul(mix(0.85, 1.3, f)).add(this.sunC.mul(pow(sd, 4).mul(0.42).add(0.035)).mul(float(1.15).sub(f)));
      return vec4(mix(c, lit, cl.mul(0.88)), 1);
    })();
    const s = new THREE.Mesh(new THREE.SphereGeometry(420, 48, 32), m); s.frustumCulled = false; s.renderOrder = -10; s.name = 'Sky'; return s;
  }

  private makeRockMat() {
    const r = rockTexture(), m = new THREE.MeshStandardNodeMaterial(), a = attribute('aLogUV', 'vec2');
    const base = texture(r.map, a).rgb.mul(vec3(0.5, 0.49, 0.47)), soot = attribute('aSoot', 'float'); m.colorNode = vec4(base.mul(mix(vec3(1), vec3(0.16, 0.14, 0.13), soot)), 1); m.roughnessNode = texture(r.roughnessMap, a).r; m.normalNode = normalMap(texture(r.normalMap, a).xyz, vec2(0.9, 0.9)); return m;
  }
  /** A boulder: noisy squashed sphere with triplanar-ish uv. `soot` blackens the side facing (0,0). */
  rockGeometry(seed: number, size: THREE.Vector3, at?: THREE.Vector3) {
    const g = new THREE.IcosahedronGeometry(1, 5), P = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3(), uvA: number[] = [], so: number[] = [];
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i); 
      const k = 1 + ((n2(v.x * 0.11 + seed * 0.13 + 0.5, v.y * 0.11 + v.z * 0.13 + 0.5, 16, 16, 3) - 0.5) * 0.85);
      v.multiplyScalar(k); v.y = Math.max(v.y, -0.6); v.multiply(size); P.setXYZ(i, v.x, v.y, v.z);
    }
    // the texture side is picked per face, the shading normal is shared between faces
    g.computeVertexNormals(); const F = (g.attributes.normal as THREE.BufferAttribute).clone(), N = g.attributes.normal as THREE.BufferAttribute, sum = new Map<string, THREE.Vector3>(), key = (i: number) => `${Math.round(P.getX(i) * 1e4)},${Math.round(P.getY(i) * 1e4)},${Math.round(P.getZ(i) * 1e4)}`;
    for (let i = 0; i < P.count; i++) { const k = key(i); let q = sum.get(k); if (!q) sum.set(k, q = new THREE.Vector3()); q.add(v.fromBufferAttribute(F, i)); } for (let i = 0; i < P.count; i++) { v.copy(sum.get(key(i))!).normalize(); N.setXYZ(i, v.x, v.y, v.z); }
    for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), ax = Math.abs(F.getX(i)), ay = Math.abs(F.getY(i)), az = Math.abs(F.getZ(i)); const s = 1.6; ay > ax && ay > az ? uvA.push(x * s, z * s) : ax > az ? uvA.push(z * s, y * s) : uvA.push(x * s, y * s); let q = 0; if (at) { const l = Math.hypot(at.x, at.z); q = smooth(-0.1, 0.75, -(N.getX(i) * at.x + N.getZ(i) * at.z) / l + (n3(x * 2 + 0.5, z * 2 + y + 0.5, 6) - 0.5) * 0.9) * 0.9; } so.push(q); }
    g.setAttribute('aLogUV', new THREE.Float32BufferAttribute(uvA, 2)); g.setAttribute('aSoot', new THREE.Float32BufferAttribute(so, 1)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvA, 2)); return g;
  }

  private makeTerrain(scorch: (p: any) => any) {
    const size = 256, seg = 300, g = new THREE.PlaneGeometry(size, size, seg, seg); g.rotateX(-Math.PI / 2); const P = g.attributes.position as THREE.BufferAttribute;
    // denser vertices near the middle, where the player is
    for (let i = 0; i < P.count; i++) { const f = (c: number) => { const t = c / 128; return Math.sign(t) * (Math.abs(t) * 0.35 + Math.abs(t) ** 2.4 * 0.65) * 128; }; const x = f(P.getX(i)), z = f(P.getZ(i)); P.setXYZ(i, x, heightAt(x, z), z); }
    g.computeVertexNormals(); const t = groundTexture(), m = new THREE.MeshStandardNodeMaterial(), p = positionWorld.xz, u1 = p.mul(0.42), u2 = p.mul(0.137).add(0.31);
    const big = texture3D(this.noise, vec3(p.x.mul(0.021), 0.5, p.y.mul(0.021)), 0).a, a = smoothstep(0.35, 0.65, big);
    let c: any = mix(texture(t.map, u1).rgb, texture(t.map, u2).rgb, a.mul(0.65)).mul(vec3(0.44, 0.45, 0.42)); c = mix(c, c.mul(vec3(0.72, 0.9, 0.5)), smoothstep(0.5, 0.62, big).mul(0.5));
    const wet = smoothstep(WATER_Y + 0.42, WATER_Y + 0.03, positionWorld.y).toVar(); c = mix(c, vec3(0.2, 0.175, 0.14).mul(texture(t.roughnessMap, u1).r), smoothstep(WATER_Y + 0.6, WATER_Y + 0.25, positionWorld.y).mul(0.6)); c = c.mul(wet.mul(-0.55).add(1));
    const s = scorch(p).toVar(), nn = texture3D(this.noise, vec3(p.x.mul(0.9), 0.2, p.y.mul(0.9)), 0).a, b = smoothstep(0.1, 0.65, s.r.add(nn.sub(0.5).mul(0.5).mul(smoothstep(0, 0.1, s.r)))), ash = smoothstep(0.45, 0.9, s.g.mul(1.3).add(nn.sub(0.45)));
    c = mix(c, vec3(0.016, 0.014, 0.013).add(c.mul(0.06)), b); c = mix(c, vec3(0.3, 0.29, 0.28).mul(nn.add(0.4)), ash.mul(b).mul(0.75));
    m.colorNode = vec4(c, 1); m.roughnessNode = mix(texture(t.roughnessMap, u1).r, 0.24, wet); m.normalNode = normalMap(texture(t.normalMap, u1).xyz, vec2(0.6, 0.6).mul(wet.mul(-0.6).add(1)));
    const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; mesh.name = 'Ground'; this.scene.add(mesh);
  }

  private makeLake() {
    const g = new THREE.CircleGeometry(74, 64); g.rotateX(-Math.PI / 2); const m = new THREE.MeshStandardNodeMaterial(), p = positionWorld.xz, t = this.time;
    const w = (s: number, a: number, b: number) => texture3D(this.noise, vec3(p.x.mul(s).add(t.mul(a)), t.mul(0.03), p.y.mul(s * 1.5).add(t.mul(b))), 0).xz.sub(0.5);
    const far = smoothstep(4, 60, length(positionWorld.sub(cameraPosition))), n = w(0.11, 0.008, 0.016).mul(0.09).add(w(0.42, -0.018, 0.03).mul(0.06)).mul(far.mul(-0.5).add(1));
    m.colorNode = vec4(0.006, 0.011, 0.013, 1); m.roughnessNode = mix(0.075, 0.16, far); m.metalnessNode = float(0); m.normalNode = normalize(T.cameraViewMatrix.mul(vec4(normalize(vec3(n.x, 1, n.y)), 0)).xyz);
    const l = new THREE.Mesh(g, m); l.position.set(LAKE.x, WATER_Y, LAKE.z); l.receiveShadow = false; l.name = 'Lake'; this.scene.add(l);
  }

  private makeTrees(count: number) {
    const r = rng(8), V = THREE.Vector3, bt = pineBranchTexture(), mats: { m: THREE.Matrix4; v: number }[] = [], variants = 3;
    const spots: [number, number, number][] = [];
    for (let tries = 0; spots.length < count && tries < count * 40; tries++) {
      const a = r() * 6.283, d = 9 + Math.pow(r(), 1.15) * 88, x = Math.cos(a) * d + 6, z = Math.sin(a) * d + 6;
      if (Math.hypot(x - LAKE.x, (z - LAKE.z) * 1.04) < LAKE.r + 6.5 || FLAT.some((f) => Math.hypot(x - f.x, z - f.z) < f.r + 3.2)) continue;
      // keep the view over the lake open, and a path between the two clearings
      if (z < 2 && Math.abs(x) < 8 && z > -14) continue; const px = x - 9.5, pz = z - 7.5; if (Math.abs(px * 0.62 - pz * 0.785) < 2.2 && Math.hypot(px, pz) < 13) continue;
      const gap = d < 40 ? 2.6 : 3.4; if (spots.some((s) => Math.hypot(s[0] - x, s[1] - z) < gap)) continue; spots.push([x, z, 0]);
    }
    for (const [x, z] of spots) { const h = 0.75 + r() * 0.65; mats.push({ m: new THREE.Matrix4().compose(new V(x, heightAt(x, z) - 0.12, z), new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.05, r() * 6.283, (r() - 0.5) * 0.05)), new V(h * (0.85 + r() * 0.3), h, h * (0.85 + r() * 0.3))), v: Math.floor(r() * variants) }); this.trunks.push({ x, z, r: 0.2 * h }); }
    const B = barkSet(), tm = new THREE.MeshStandardNodeMaterial(); tm.colorNode = texture(B.map, uv()); tm.roughnessNode = texture(B.roughnessMap, uv()).r; tm.normalNode = normalMap(texture(B.normalMap, uv()).xyz);
    this.needles = () => {
    const lm = new THREE.MeshStandardNodeMaterial(); lm.side = THREE.DoubleSide; const tx = texture(bt, uv()), sh = attribute('aAO', 'float');
    lm.colorNode = vec4(tx.rgb.mul(sh), 1); lm.opacityNode = tx.a; lm.alphaTest = 0.5; lm.roughnessNode = float(0.82); lm.normalNode = select(frontFacing, normalView, normalView.negate());
    const sway = attribute('aSway', 'float'), ph = positionLocal.x.mul(0.13).add(positionLocal.z.mul(0.17)), W = this.wind;
    lm.positionNode = positionLocal.add(vec3(W.x, 0, W.z).mul(sway).mul(sin(this.time.mul(0.9).add(ph)).mul(0.03).add(0.035))).add(vec3(0, sin(this.time.mul(1.7).add(ph.mul(5)).add(uv().y.mul(2))).mul(0.018).mul(uv().y).mul(length(W)), 0)); return { mat: lm, tex: tx, shade: sh };
    }; const lm = this.needles().mat;
    for (let v = 0; v < variants; v++) {
      const H = 11 + v * 1.8, trunk = new THREE.CylinderGeometry(0.03, 0.24, H, 9, 12), TP = trunk.attributes.position as THREE.BufferAttribute; trunk.translate(0, H / 2, 0);
      const bend = (y: number) => Math.sin(y * 0.33 + v) * 0.12 * (y / H); for (let i = 0; i < TP.count; i++) { TP.setX(i, TP.getX(i) + bend(TP.getY(i))); const U = trunk.attributes.uv; U.setXY(i, U.getX(i) * 2, U.getY(i) * H / 1.4); } trunk.computeVertexNormals();
      const cards: THREE.BufferGeometry[] = []; const start = 1.5 + r();
      for (let y = start; y < H - 0.15; y += 0.27 + 0.2 * (1 - y / H)) {
        const k = 1 - (y - start) / (H - start), n = k > 0.12 ? 5 : 3, a0 = r() * 6.283;
        for (let i = 0; i < n; i++) {
          const L = (0.35 + 2.5 * Math.pow(k, 0.8)) * (0.72 + r() * 0.45), a = a0 + i / n * 6.283 + r() * 0.5, droop = lerp(0.75, -0.32, Math.pow(k, 0.6)) + (r() - 0.5) * 0.25;
          const g = new THREE.PlaneGeometry(L * 0.62, L, 2, 3), P = g.attributes.position as THREE.BufferAttribute; for (let q = 0; q < P.count; q++) { const yy = P.getY(q) + L / 2, xx = P.getX(q); P.setXYZ(q, xx, yy, -Math.abs(xx) * 0.35 - (yy / L) ** 2 * L * 0.16); }
          g.rotateX(-Math.PI / 2 + droop); g.rotateY(-a - Math.PI / 2); g.translate(bend(y), y, 0);
          // shade the inner crown; bend normals outward so the tree lights as one volume
          const N = g.attributes.normal as THREE.BufferAttribute, U = g.attributes.uv, ao: number[] = [], sw: number[] = [], nv = new V();
          for (let q = 0; q < P.count; q++) { nv.set(P.getX(q), 0.7 + (P.getY(q) - y) * 0.5, P.getZ(q)).normalize(); N.setXYZ(q, nv.x, nv.y, nv.z); ao.push(0.28 + 0.72 * Math.pow(U.getY(q), 0.8)); sw.push((P.getY(q) / H) ** 1.6 + U.getY(q) * 0.25); }
          g.setAttribute('aAO', new THREE.Float32BufferAttribute(ao, 1)); g.setAttribute('aSway', new THREE.Float32BufferAttribute(sw, 1)); cards.push(g);
        }
      }
      const mine = mats.filter((m) => m.v === v), mk = (g: THREE.BufferGeometry, m: THREE.Material) => { const im = new THREE.InstancedMesh(g, m, mine.length); mine.forEach((t, i) => im.setMatrixAt(i, t.m)); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; this.scene.add(im); return im; };
      const crown = mergeGeometries(cards)!, e = new V(); this.treeParts.push({ trunk, crown, meshes: [mk(trunk, tm), mk(crown, lm)] });
      mine.forEach((t, i) => { e.setFromMatrixPosition(t.m); const s = t.m.elements[5]; this.trees.push({ x: e.x, y: e.y, z: e.z, scale: s, height: H * s, start: start * s, variant: v, matrix: t.m, index: i }); });
    }
  }

  /** Distant forest: crossed cards, enough to give every horizon a real tree line. */
  private makeTreeline(count: number) {
    const r = rng(71), t = pineTreeTexture(), a = new THREE.PlaneGeometry(0.46, 1), b = a.clone().rotateY(Math.PI / 2), g = mergeGeometries([a, b])!; g.translate(0, 0.48, 0); const N = g.attributes.normal as THREE.BufferAttribute; for (let i = 0; i < N.count; i++) N.setXYZ(i, 0, 0.85, 0.5);
    const m = new THREE.MeshStandardNodeMaterial(); m.side = THREE.DoubleSide; const x = texture(t, uv()); m.colorNode = vec4(x.rgb.mul(uv().y.mul(0.7).add(0.35)), 1); m.opacityNode = x.a; m.alphaTest = 0.55; m.roughnessNode = float(0.9); m.normalNode = select(frontFacing, normalView, normalView.negate());
    const im = new THREE.InstancedMesh(g, m, count), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0); let n = 0;
    for (let i = 0; n < count && i < count * 30; i++) { const an = r() * 6.283, d = 50 + r() * 62, X = Math.cos(an) * d, Z = Math.sin(an) * d - 14; if (Math.hypot(X - LAKE.x, (Z - LAKE.z) * 1.04) < LAKE.r + 5 || Math.hypot(X, Z) < 48 || Math.abs(X) > 122 || Math.abs(Z) > 122) continue; const h = 8 + r() * 8; im.setMatrixAt(n++, M.compose(new THREE.Vector3(X, heightAt(X, Z) - 0.4, Z), Q.setFromAxisAngle(up, r() * 3), new THREE.Vector3(h * (0.8 + r() * 0.5), h, h))); }
    im.count = n; im.frustumCulled = false; im.name = 'Tree line'; this.scene.add(im);
  }

  private makeGrass(count: number, scorch: (p: any) => any) {
    const g = new THREE.BufferGeometry(), pos: number[] = [], uvs: number[] = [], idx: number[] = [], S = 4, tr = rng(3);
    for (let b = 0; b < 8; b++) { // one tuft: eight blades fanning out of a shared root
      const a = b * 2.4 + tr(), ox = Math.cos(a) * 0.09 * tr(), oz = Math.sin(a) * 0.09 * tr(), lean = 0.12 + tr() * 0.55, ht = 0.5 + tr() * 0.5, f = tr() * 6.283, cw = Math.cos(f), sw = Math.sin(f), v0 = pos.length / 3;
      for (let i = 0; i <= S; i++) { const t = i / S, w = 0.0085 * (0.6 + tr() * 0.1) * (1 - t ** 1.7) + 0.0006, x = ox + Math.cos(a) * lean * t * t * 0.4, z = oz + Math.sin(a) * lean * t * t * 0.4, y = t * ht * (1 - lean * t * 0.25); pos.push(x - w * cw, y, z - w * sw, x + w * cw, y, z + w * sw); uvs.push(b / 8, t, b / 8, t); if (i < S) { const q = v0 + i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
    const r = rng(19), im = new THREE.InstancedMesh(g, undefined as any, count), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), base = new Float32Array(count * 4); let n = 0;
    for (let tr = 0; n < count && tr < count * 12; tr++) {
      const site = r() < 0.5 ? CAMP : YARD, a = r() * 6.283, d = Math.pow(r(), 0.62) * 16, x = site.x + Math.cos(a) * d, z = site.z + Math.sin(a) * d, h = heightAt(x, z); if (h < WATER_Y + 0.22) continue;
      const clump = n2(x / 40 + 0.5, z / 40 + 0.5, 26, 26, 3), fire = Math.hypot(x, z), yard = Math.hypot(x - YARD.x, z - YARD.z); if (clump < 0.42 + (r() - 0.5) * 0.14) continue; if (fire < 2.3 + clump * 1.4 || (yard < 2.3 && r() < 0.6)) continue;
      const s = 0.09 + r() ** 1.7 * 0.3 * smooth(0.42, 0.7, clump) + 0.04; Q.setFromEuler(new THREE.Euler((r() - 0.5) * 0.2, r() * 6.283, (r() - 0.5) * 0.2)); im.setMatrixAt(n, M.compose(new THREE.Vector3(x, h - 0.01, z), Q, new THREE.Vector3(0.8 + s, s * 1.5, 0.8 + s))); base.set([x, h, z, r()], n * 4); n++;
    }
    im.count = n; g.setAttribute('aBase', new THREE.InstancedBufferAttribute(base, 4)); const b = attribute('aBase', 'vec4'), m = new THREE.MeshStandardNodeMaterial(); m.side = THREE.DoubleSide; const t = uv().y, burn = scorch(b.xz).r.toVarying();
    const col = mix(mix(vec3(0.05, 0.075, 0.018), vec3(0.17, 0.155, 0.055), b.w), vec3(0.34, 0.27, 0.125), smoothstep(0.5, 1, b.w).mul(0.85)).mul(t.mul(0.85).add(0.25)); m.colorNode = vec4(mix(col, vec3(0.014, 0.012, 0.011), smoothstep(0.05, 0.4, burn)), 1); m.roughnessNode = float(0.75);
    const gust = texture3D(this.noise, vec3(b.x.mul(0.035).sub(this.time.mul(this.wind.x).mul(0.03)), this.time.mul(0.05), b.z.mul(0.035).sub(this.time.mul(this.wind.z).mul(0.03))), 0).a, curve = t.mul(t), up = positionLocal.y.sub(b.y);
    const droop = vec3(sin(b.w.mul(91)), 0, sin(b.w.mul(53))).mul(curve).mul(up).mul(0.55), blow = vec3(this.wind.x, 0, this.wind.z).mul(gust.mul(0.34)).mul(curve).mul(up);
    m.positionNode = positionLocal.add(droop).add(blow).sub(vec3(0, up.mul(smoothstep(0.1, 0.6, burn)).mul(0.86), 0)); m.normalNode = normalize(T.cameraViewMatrix.mul(vec4(normalize(vec3(sin(b.w.mul(77)).mul(0.5), 1, sin(b.w.mul(39)).mul(0.5))), 0)).xyz);
    im.material = m; im.receiveShadow = true; im.frustumCulled = false; im.name = 'Grass'; this.scene.add(im); this.grass = im;
  }

  private makeRocks() {
    const r = rng(33), g: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 46; i++) { const a = -0.35 - r() * 2.5, d = LAKE.r + (r() - 0.5) * 7, x = LAKE.x + Math.cos(-a) * d * (r() < 0.5 ? 1 : 1.0), z = LAKE.z + Math.sin(-a) * d; const s = 0.1 + r() ** 3 * 0.75; if (Math.abs(x) < 3 && s > 0.35) continue; const b = this.rockGeometry(i, new THREE.Vector3(s * (1 + r() * 0.5), s * 0.72, s)); b.rotateY(r() * 6.28); b.translate(x, heightAt(x, z) + s * 0.15, z); g.push(b); }
    for (let i = 0; i < 12; i++) { const a = r() * 6.283, d = 4.4 + r() * 5, x = YARD.x + Math.cos(a) * d, z = YARD.z + Math.sin(a) * d, s = 0.08 + r() ** 2 * 0.34, b = this.rockGeometry(80 + i, new THREE.Vector3(s * 1.3, s * 0.7, s)); b.rotateY(r() * 6.28); b.translate(x, heightAt(x, z) + s * 0.12, z); g.push(b); }
    const m = new THREE.Mesh(mergeGeometries(g)!, this.rockMat); m.castShadow = m.receiveShadow = true; m.name = 'Rocks'; this.scene.add(m);
  }

  /** Stone ring sized to the fire. */
  ring(radius: number) {
    const size = lerp(0.042, 0.125, Math.min(1, (radius - 0.2) / 0.9)), n = Math.max(9, Math.round(radius * 6.283 / (size * 2.15))), g: THREE.BufferGeometry[] = [], r = rng(44);
    for (let i = 0; i < n; i++) { const a = i / n * 6.283 + (r() - 0.5) * 0.08, s = size * (0.85 + r() * 0.45), at = new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius), b = this.rockGeometry(120 + i, new THREE.Vector3(s * 1.15, s * 0.82, s * 0.95), at); b.translate(at.x, s * 0.42, at.z); g.push(b); }
    const m = new THREE.Mesh(mergeGeometries(g)!, this.rockMat); m.castShadow = m.receiveShadow = true; m.name = 'Fire ring'; return m;
  }

  private makeCamp() {
    const c = this.camp, lm = logMaterial(); const seat = (x: number, z: number, ry: number, s: number, L: number) => { const m = new THREE.Mesh(logGeometry(L, 0.21, s, 36, 60, 0.03), lm); m.position.set(x, 0.17, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; c.add(m); };
    seat(-2.75, -0.5, 1.32, 51, 1.9); seat(2.7, -0.75, 1.86, 52, 1.7);
    // spare firewood stack
    const w: THREE.BufferGeometry[] = [], r = rng(9); for (let row = 0; row < 4; row++) for (let i = 0; i < 6 - row; i++) { const g = logGeometry(0.62, 0.068 + r() * 0.018, 60 + row * 7 + i, 16, 10, 0.02); g.rotateX(r() * 6); g.rotateY(Math.PI / 2 + (r() - 0.5) * 0.06); g.translate((i + row * 0.5) * 0.158, 0.075 + row * 0.136, (r() - 0.5) * 0.05); w.push(g); } const pile = new THREE.Mesh(mergeGeometries(w)!, lm); pile.position.set(-3.6, 0, 1.0); pile.rotation.y = 0.75; pile.castShadow = pile.receiveShadow = true; c.add(pile);
    // canvas ridge tent, softly lit from inside
    const t = new THREE.Group(), W = 1.25, H = 1.55, D = 2.5, seg = 14, sag = (u: number, v: number) => -0.09 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI) - 0.05 * Math.sin(v * Math.PI) * (1 - u), P: number[] = [], U: number[] = [], I: number[] = [];
    for (const s of [-1, 1]) { const b0 = P.length / 3; for (let i = 0; i <= seg; i++) for (let j = 0; j <= seg; j++) { const u = i / seg, v = j / seg, k = sag(u, v); P.push(s * (u * W * (1 + 0.1 * u) + k * 0.8), H * (1 - u) + k * 0.6 + 0.02, (v - 0.5) * D); U.push(v * 3, u * 2); } for (let i = 0; i < seg; i++) for (let j = 0; j < seg; j++) { const a = b0 + i * (seg + 1) + j, b = a + seg + 1; I.push(a, b, a + 1, a + 1, b, b + 1); } }
    const back = P.length / 3; P.push(-W * 1.1, 0.02, -D / 2, W * 1.1, 0.02, -D / 2, 0, H, -D / 2); U.push(0, 0, 2, 0, 1, 2); I.push(back, back + 1, back + 2);
    for (const s of [-1, 1]) { const f = P.length / 3; P.push(0, H, D / 2, s * W * 1.1, 0.02, D / 2, s * W * 0.62, 0.02, D / 2 + 0.05, s * W * 0.34, H * 0.55, D / 2 + 0.03); U.push(1, 2, 0, 0, 0.4, 0, 0.7, 1); I.push(f, f + 1, f + 3, f + 1, f + 2, f + 3); }
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); tg.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); tg.setIndex(I); tg.computeVertexNormals();
    const cm = new THREE.MeshStandardNodeMaterial(); cm.side = THREE.DoubleSide; const wv = sin(uv().x.mul(900)).mul(sin(uv().y.mul(900))).mul(0.05), dirt = texture3D(this.noise, vec3(uv().mul(0.33), 0.1), 0).a; cm.colorNode = vec4(vec3(0.46, 0.385, 0.27).mul(dirt.mul(0.5).add(0.72).add(wv)), 1); cm.roughnessNode = float(0.92); cm.emissiveNode = vec3(1, 0.5, 0.18).mul(exp(length(positionLocal.sub(vec3(0, 0.45, 0.1))).mul(-1.7))).mul(this.night).mul(0.85);
    const tent = new THREE.Mesh(tg, cm); tent.castShadow = tent.receiveShadow = true; t.add(tent); const pm = new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.8 }); for (const z of [-D / 2, D / 2]) { const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, H + 0.12, 8), pm); pole.position.set(0, H / 2 + 0.04, z * 1.01); pole.castShadow = true; t.add(pole); }
    t.position.set(-4.7, heightAt(-4.7, -2.9), -2.9); t.rotation.y = 0.95; c.add(t);
    this.lantern = new THREE.PointLight(0xffa050, 0, 9, 2); this.lantern.position.set(-4.4, 0.6, -2.7); c.add(this.lantern); this.scene.add(c);
  }

  setTime(t: TimeOfDay) {
    const C = (r: number, g: number, b: number) => new THREE.Color(r, g, b), D = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();
    const L: Record<TimeOfDay, { l: Look; z: THREE.Color; h: THREE.Color; s: THREE.Color; n: number; c: number; f: number; fc: THREE.Color; hs: THREE.Color; hg: THREE.Color; hi: number; ei: number }> = {
      night: { l: { sun: C(0.56, 0.7, 1), sunI: 1.15, dir: D(0.42, 0.5, -0.72), exposure: 1, smokeSun: C(0.05, 0.063, 0.09), smokeAmb: C(0.006, 0.009, 0.015), bloom: 0.17, flame: 4.4, fireLight: 1 }, z: C(0.005, 0.0095, 0.025), h: C(0.03, 0.047, 0.08), s: C(0.5, 0.6, 0.85), n: 1, c: 0.12, f: 0.009, fc: C(0.019, 0.03, 0.05), hs: C(0.35, 0.5, 0.95), hg: C(0.12, 0.13, 0.14), hi: 0.16, ei: 1.5 },
      golden: { l: { sun: C(1, 0.62, 0.32), sunI: 5.2, dir: D(-0.8, 0.27, -0.34), exposure: 0.85, smokeSun: C(1.5, 0.9, 0.5), smokeAmb: C(0.26, 0.29, 0.38), bloom: 0.11, flame: 4.4, fireLight: 0.9 }, z: C(0.17, 0.29, 0.52), h: C(0.98, 0.62, 0.38), s: C(1.5, 0.82, 0.4), n: 0, c: 0.36, f: 0.0055, fc: C(0.66, 0.47, 0.36), hs: C(0.6, 0.72, 1), hg: C(0.42, 0.32, 0.22), hi: 0.75, ei: 0.75 },
      overcast: { l: { sun: C(0.9, 0.95, 1), sunI: 0.7, dir: D(0.2, 0.85, 0.35), exposure: 0.66, smokeSun: C(0.42, 0.45, 0.48), smokeAmb: C(0.42, 0.45, 0.5), bloom: 0.09, flame: 4.4, fireLight: 0.9 }, z: C(0.42, 0.47, 0.53), h: C(0.66, 0.7, 0.74), s: C(0.16, 0.16, 0.16), n: 0, c: 0.98, f: 0.0065, fc: C(0.5, 0.54, 0.58), hs: C(0.85, 0.93, 1), hg: C(0.36, 0.34, 0.3), hi: 1.15, ei: 0.85 },
    }; const k = L[t]; this.look = k.l; this.zen.value.copy(k.z); this.hor.value.copy(k.h); this.sunC.value.copy(k.s); this.sunD.value.copy(k.l.dir); this.night.value = k.n; this.cloud.value = k.c; this.fogC.value.copy(k.fc); this.fogD.value = k.f;
    this.sun.color.copy(k.l.sun); this.sun.intensity = k.l.sunI; this.hemi.color.copy(k.hs); this.hemi.groundColor.copy(k.hg); this.hemi.intensity = k.hi; this.lantern.intensity = k.n ? 1.6 : 0;
    this.env?.dispose(); this.env = this.pmrem.fromScene(this.skyScene, 0, 0.1, 1000) as any; this.scene.environment = this.env!.texture; this.scene.environmentIntensity = k.ei;
  }

  focus(p: THREE.Vector3) { this.sun.target.position.copy(p); this.sun.position.copy(p).addScaledVector(this.look.dir, 60); this.sun.target.updateMatrixWorld(); }
  update(dt: number, wind: THREE.Vector3) { this.time.value += dt; this.wind.value.copy(wind); }
  setGrassFraction(f: number) { if (this.grass) { this.grassMax ??= this.grass.count; this.grass.count = Math.floor(this.grassMax * f); } }
  private grassMax?: number;
}
