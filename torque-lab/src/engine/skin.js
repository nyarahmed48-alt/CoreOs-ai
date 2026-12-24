// Materials for machines that can be cut open or made see-through.
// Each part draws from one of these sets, so a view mode is one change to a handful of shared materials:
//   shell  - castings and covers: cut by the plane, faded by X-ray
//   fixed  - other stationary parts: cut by the plane
//   move   - moving parts: cut only if asked
//   hot    - the exhaust, which can glow
//   loose  - anything off the machine: never cut or faded
// Every machine has its own cut state, so slicing one open leaves the others whole.
import * as THREE from 'three';
import { MAT } from '../core/materials.js';

let count = 0;
// along: GLSL for how far a point on the exhaust is from the cylinder, so the glow can fade with distance.
export const makeCut = (along) => ({ id: count++, along, plane: new THREE.Plane(new THREE.Vector3(0, 0, -1), 0), on: false, moving: false, xray: false, n: { value: new THREE.Vector3(0, 0, 1) }, color: { value: new THREE.Color(0xa8201a) } });
let current = makeCut('0.0');
// Parts built inside fn belong to this machine.
export function useCut(cut, fn) { const was = current; current = cut; try { return fn(); } finally { current = was; } }
const cache = new Map();
const LEVELS = [[1, 0], [0.62, 0.10], [0.30, 0.22]]; // clean, used, filthy: colour multiplier and added roughness

// Back faces only become visible where the plane has sliced a solid open. Shade them as a flat
// painted cut, the way a museum engine is finished.
function patch(m, cut) {
  m.onBeforeCompile = (s) => {
    if (m.userData.set === 'hot') { // the exhaust is hottest where it leaves the head and cools along its length
      s.vertexShader = s.vertexShader.replace('void main() {', 'varying float vAlong;\nvoid main() {').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlong = ' + cut.along + ';');
      s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying float vAlong;\nvoid main() {').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= exp(-vAlong * 6.5);');
    }
    s.uniforms.uCutN = cut.n; s.uniforms.uCutC = cut.color;
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform vec3 uCutN; uniform vec3 uCutC;\nvoid main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\n#ifdef DOUBLE_SIDED\nif (!gl_FrontFacing) diffuseColor = vec4(uCutC, 1.0);\n#endif')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n#ifdef DOUBLE_SIDED\nif (!gl_FrontFacing) { metalnessFactor = 0.0; roughnessFactor = 0.62; }\n#endif')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n#ifdef DOUBLE_SIDED\nif (!gl_FrontFacing) normal = normalize((viewMatrix * vec4(uCutN, 0.0)).xyz);\n#endif');
  };
  m.customProgramCacheKey = () => 'cutskin' + (m.userData.set === 'hot' ? cut.along : '');
}
export function skin(set, name, level = 0, cut = current) {
  const key = (set === 'loose' ? '' : cut.id) + set + '|' + name + '|' + level;
  let m = cache.get(key);
  if (!m) {
    m = MAT[name].clone(); m.name = name; m.userData = { ...MAT[name].userData, set, cut, base: name, level };
    if (set !== 'hot') { const [k, r] = LEVELS[level]; m.color.multiplyScalar(k); if (level) m.color.lerp(new THREE.Color(0x2a1d10), 0.25 * level); m.roughness = Math.min(1, m.roughness + r); if (level === 2) m.metalness *= 0.6; }
    if (name === 'castAlu') { m.map = null; m.color.multiplyScalar(0.86); } // machined-clean castings, not weathered ones
    m.clipShadows = true; m.shadowSide = THREE.DoubleSide; patch(m, cut); cache.set(key, m); dress(m);
  }
  return m;
}
function dress(m) {
  const { set, cut } = m.userData, sliced = cut.on && set !== 'loose' && (set !== 'move' || cut.moving), ghost = cut.xray && (set === 'shell' || set === 'hot');
  m.clippingPlanes = sliced ? [cut.plane] : null;
  m.side = sliced && !ghost ? THREE.DoubleSide : THREE.FrontSide;
  m.transparent = ghost; m.opacity = ghost ? 0.13 : 1; m.depthWrite = !ghost;
  m.needsUpdate = true;
}
export function dressAll(cut) { for (const m of cache.values()) if (m.userData.cut === cut) dress(m); }
export function freeCut(cut) { for (const [k, m] of cache) if (m.userData.cut === cut && m.userData.set !== 'loose') { m.dispose(); cache.delete(k); } }
export const hot = (cut) => [...cache.values()].filter((m) => m.userData.set === 'hot' && m.userData.cut === cut);
// True when a point on this mesh has been cut away, so clicks pass through to what is behind.
export function removed(mesh, point) { return !!mesh.material?.clippingPlanes?.length && mesh.material.userData.cut.plane.distanceToPoint(point) < 0; }
export const isGhost = (mesh) => !!mesh.material?.userData?.cut?.xray && mesh.material.transparent;
// Passes that draw the whole scene in one plain material (outline, ambient occlusion) still have to respect the slice.
export function followCut(mesh) {
  mesh.onBeforeRender = (r, scene, cam, geo, mat) => { if (scene.overrideMaterial && mesh.material.clippingPlanes) { mat.clippingPlanes = mesh.material.clippingPlanes; r.properties.get(mat).clippingState = null; } };
  mesh.onAfterRender = (r, scene, cam, geo, mat) => { if (scene.overrideMaterial) mat.clippingPlanes = null; };
}
