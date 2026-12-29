import * as THREE from 'three/webgpu';
import { T } from '../core/tsl';
import { Burnable } from './Burnable';
import { NEEDLES, BARK } from './materials';
import { burnSurface, type BurnShared } from './burnShader';
import { barkSet } from './props';
import type { World, Tree } from '../world/World';
import type { FireWorld } from '../fire/FireWorld';

const { texture, texture3D, uv, uniform, vec2, vec3, vec4, mix, smoothstep, positionGeometry, normalMap, step, max, abs, clamp } = T;
const CELL = 0.55, MAX_ALIGHT = 4, MAX_BURNT = 40;

export interface TreeFire { tree: Tree; burnable: Burnable; group: THREE.Group; passed: boolean; heating: Tree | null }

/** Lets any pine in the forest catch fire. A tree leaves the instanced forest only when something heats it. */
export class TreeFires {
  readonly fires: TreeFire[] = []; private byTree = new Map<Tree, TreeFire>();
  constructor(private world: World, private fire: FireWorld, private S: BurnShared) {}

  /** Crown radius at height `y` above the root, metres. */
  private crown(t: Tree, y: number) { const s = t.start - 0.8 * t.scale; if (y < s || y > t.height) return 0; return (0.35 + 2.5 * Math.pow(1 - Math.max(0, y - t.start) / (t.height - t.start), 0.8)) * t.scale; }
  /** The tree at a point, if it is inside the trunk or, with `needles`, the crown. */
  at(p: THREE.Vector3, needles: boolean, pad = 0): Tree | null {
    for (const t of this.world.trees) { const d = Math.hypot(p.x - t.x, p.z - t.z); if (d > 4) continue; const y = p.y - t.y; if (y < 0 || y > t.height) continue; if (d < 0.24 * t.scale * (1 - y / t.height) + 0.03 + pad || (needles && d < this.crown(t, y) * 0.8 && this.unburnt(t))) return t; } return null;
  }
  private unburnt(t: Tree) { const f = this.byTree.get(t); return !f || f.burnable.active || f.burnable.peak[f.burnable.live[f.burnable.live.length >> 1]] < 500; }
  get alight() { return this.fires.filter((f) => f.burnable.active && f.burnable.power > 0.02).length; }

  heat(p: THREE.Vector3, radius: number, rate: number, dt: number) { const t = this.at(p, true, 0.3); if (t) this.catch(t)?.burnable.heatAt(p, radius, rate, dt); return !!t; }

  /** Swaps the instance for a tree with its own burn cells. */
  private catch(t: Tree): TreeFire | null {
    const had = this.byTree.get(t); if (had) return had; if (this.fires.length >= MAX_BURNT) return null;
    const w = this.world, part = w.treeParts[t.variant], group = new THREE.Group(); group.applyMatrix4(t.matrix); group.updateMatrixWorld(true);
    const H = t.height / t.scale, lt = { ...t, scale: 1, height: H, start: t.start / t.scale }, box = new THREE.Box3(new THREE.Vector3(-2.8, 0, -2.8), new THREE.Vector3(2.8, H, 2.8));
    const b = new Burnable(group, box, CELL, (p) => { const r = Math.hypot(p.x, p.z); if (r < CELL * 0.6) return { mat: BARK, exit: p.clone(), surface: true }; const c = this.crown(lt, p.y); return r < c * 0.95 ? { mat: NEEDLES, exit: p.clone(), surface: true } : null; }, 1 + (t.index * 7 + t.variant) % 97); b.gain = 0.1; b.tall = t.height;
    const B = barkSet(), tm = new THREE.MeshStandardNodeMaterial(); burnSurface(tm, b, this.S, { color: texture(B.map, uv()).rgb, roughness: texture(B.roughnessMap, uv()).r, normal: normalMap(texture(B.normalMap, uv()).xyz) }, { grain: 'y' });
    const { mat, tex, shade } = w.needles(), lp = positionGeometry, st = texture3D(b.texture, lp.sub(uniform(b.min)).div(uniform(b.size)), 0).toVarying('needleState'), n = texture3D(this.S.noise, lp.mul(1.7), 0).a.sub(0.5);
    // needles brown, blacken and burn off from the tips; the bare branch stays
    const gone = st.g.add(n.mul(0.5).mul(smoothstep(0, 0.1, st.g))).add(uv().y.sub(0.5).mul(0.3).mul(smoothstep(0.02, 0.3, st.g))).toVar(), stem = step(abs(uv().x.sub(0.5)), mix(0.016, 0.006, uv().y));
    const brown = smoothstep(0.08, 0.3, st.a.add(n.mul(0.12))), black = smoothstep(0.3, 0.55, gone), K = st.r.mul(1100).add(291);
    mat.colorNode = vec4(mix(mix(tex.rgb, vec3(0.16, 0.085, 0.03).mul(tex.g.mul(2.2).add(0.25)), brown), vec3(0.013, 0.012, 0.011), black).mul(shade), 1); mat.opacityNode = max(tex.a.mul(step(gone, 0.72)), stem);
    mat.emissiveNode = texture(this.S.lut, vec2(clamp(T.min(K, 1150).add(60).sub(900).div(1400), 0.01, 0.99), 0.5)).rgb.mul(smoothstep(0.42, 0.7, gone)).mul(smoothstep(0.35, 0.6, st.r)).mul(1.8);
    for (const [g, m] of [[part.trunk, tm], [part.crown, mat]] as const) { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; group.add(o); }
    w.scene.add(group); w.hideTree(t, true); this.fire.add(b); const f: TreeFire = { tree: t, burnable: b, group, passed: false, heating: null }; this.fires.push(f); this.byTree.set(t, f); return f;
  }

  /** A torching crown may set off one close neighbour, more likely downwind. */
  update(dt: number, wind: THREE.Vector3) {
    for (const f of [...this.fires]) {
      const b = f.burnable; f.group.children[1].castShadow = !(b.active && b.power > 0.5); // its own light sits inside the crown
      if (!b.active || b.power < 3) continue;
      if (!f.passed) { f.passed = true; let best = 4.1; for (const t of this.world.trees) { if (this.byTree.has(t)) continue; const dx = t.x - f.tree.x, dz = t.z - f.tree.z, d = Math.hypot(dx, dz), q = d - (dx * wind.x + dz * wind.z) / Math.max(d, 0.1) * 0.9; if (d > 0.1 && q < best) { best = q; f.heating = t; } } if (this.alight >= MAX_ALIGHT || Math.random() > 0.6) f.heating = null; }
      const t = f.heating; if (t) { const p = new THREE.Vector3(f.tree.x - t.x, 0, f.tree.z - t.z).normalize().multiplyScalar(this.crown(t, t.height * 0.4) * 0.7); p.x += t.x; p.z += t.z; p.y = t.y + t.height * 0.4; this.catch(t)?.burnable.heatAt(p, 1.5, 110, dt); }
    }
  }

  /** Put the forest back. */
  reset() {
    for (const f of this.fires) { this.world.scene.remove(f.group); f.group.traverse((o: any) => o.material?.dispose?.()); this.world.hideTree(f.tree, false); const i = this.fire.burnables.indexOf(f.burnable); if (i >= 0) this.fire.burnables.splice(i, 1); f.burnable.texture.dispose(); }
    this.fires.length = 0; this.byTree.clear();
  }
}
