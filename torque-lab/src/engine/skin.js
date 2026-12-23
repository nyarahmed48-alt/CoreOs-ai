// Materials for machines that can be cut open or made see-through.
// Each part draws from one of these sets, so a view mode is one change to a handful of shared materials:
//   shell  - castings and covers: cut by the plane, faded by X-ray
//   fixed  - other stationary parts: cut by the plane
//   move   - moving parts: cut only if asked
//   hot    - the exhaust, which can glow
//   loose  - anything off the engine: never cut or faded
import * as THREE from 'three';
import { MAT } from '../core/materials.js';

export const cut = { plane: new THREE.Plane(new THREE.Vector3(0, 0, -1), 0), on: false, moving: false, xray: false, n: { value: new THREE.Vector3(0, 0, 1) }, color: { value: new THREE.Color(0xa8201a) } };
const cache = new Map();
const LEVELS = [[1, 0], [0.62, 0.10], [0.30, 0.22]]; // clean, used, filthy: colour multiplier and added roughness

// Back faces only become visible where the plane has sliced a solid open. Shade them as a flat
// painted cut, the way a museum engine is finished.
function patch(m) {
  m.onBeforeCompile = (s) => {
    if (m.userData.set === 'hot') { // the exhaust is hottest where it leaves the head and cools along its length
      s.vertexShader = s.vertexShader.replace('void main() {', 'varying float vAlong;\nvoid main() {').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlong = max(0.0, position.x - 0.073) + abs(position.z) * 0.7 + max(0.0, position.y - 0.29);');
      s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying float vAlong;\nvoid main() {').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= exp(-vAlong * 6.5);');
    }
    s.uniforms.uCutN = cut.n; s.uniforms.uCutC = cut.color;
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform vec3 uCutN; uniform vec3 uCutC;\nvoid main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\n#ifdef DOUBLE_SIDED\nif (!gl_FrontFacing) diffuseColor = vec4(uCutC, 1.0);\n#endif')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n#ifdef DOUBLE_SIDED\nif (!gl_FrontFacing) { metalnessFactor = 0.0; roughnessFactor = 0.62; }\n#endif')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n#ifdef DOUBLE_SIDED\nif (!gl_FrontFacing) normal = normalize((viewMatrix * vec4(uCutN, 0.0)).xyz);\n#endif');
  };
  m.customProgramCacheKey = () => 'cutskin' + (m.userData.set === 'hot');
}
export function skin(set, name, level = 0) {
  const key = set + '|' + name + '|' + level;
  let m = cache.get(key);
  if (!m) {
    m = MAT[name].clone(); m.name = name; m.userData = { ...MAT[name].userData, set, base: name, level };
    if (set !== 'hot') { const [k, r] = LEVELS[level]; m.color.multiplyScalar(k); if (level) m.color.lerp(new THREE.Color(0x2a1d10), 0.25 * level); m.roughness = Math.min(1, m.roughness + r); if (level === 2) m.metalness *= 0.6; }
    if (name === 'castAlu') { m.map = null; m.color.multiplyScalar(0.86); } // machined-clean castings, not weathered ones
    m.clipShadows = true; m.shadowSide = THREE.DoubleSide; patch(m); cache.set(key, m); dress(m);
  }
  return m;
}
function dress(m) {
  const set = m.userData.set, sliced = cut.on && set !== 'loose' && (set !== 'move' || cut.moving), ghost = cut.xray && (set === 'shell' || set === 'hot');
  m.clippingPlanes = sliced ? [cut.plane] : null;
  m.side = sliced && !ghost ? THREE.DoubleSide : THREE.FrontSide;
  m.transparent = ghost; m.opacity = ghost ? 0.13 : 1; m.depthWrite = !ghost;
  m.needsUpdate = true;
}
export function dressAll() { for (const m of cache.values()) dress(m); }
export const hot = () => [...cache.values()].filter((m) => m.userData.set === 'hot');
// True when a point on this mesh has been cut away, so clicks pass through to what is behind.
export function removed(mesh, point) { return !!mesh.material?.clippingPlanes?.length && cut.plane.distanceToPoint(point) < 0; }
export const isGhost = (mesh) => cut.xray && !!mesh.material?.userData?.set && mesh.material.transparent;
// Passes that draw the whole scene in one plain material (outline, ambient occlusion) still have to respect the slice.
export function followCut(mesh) {
  mesh.onBeforeRender = (r, scene, cam, geo, mat) => { if (scene.overrideMaterial && cut.on && mesh.material.clippingPlanes) { mat.clippingPlanes = mesh.material.clippingPlanes; r.properties.get(mat).clippingState = null; } };
  mesh.onAfterRender = (r, scene, cam, geo, mat) => { if (scene.overrideMaterial) mat.clippingPlanes = null; };
}
