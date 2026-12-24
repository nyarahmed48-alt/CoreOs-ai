import * as THREE from 'three';

/**
 * Two rendering paths. High performance uses PBR materials with environment reflections; the light path (normal phones)
 * uses cheap diffuse materials, so there are far fewer and much smaller shaders to compile and run.
 */
let LITE = false;
export const isLite = () => LITE;
export function setLite(on: boolean) { LITE = on; }

export function std(o: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  if (!LITE) return new THREE.MeshStandardMaterial(o);
  const { roughness: _r, metalness: _m, roughnessMap: _rm, metalnessMap: _mm, envMapIntensity: _e, ...rest } = o;
  return new THREE.MeshLambertMaterial(rest) as unknown as THREE.MeshStandardMaterial;
}
/** Swap an already created shared material set (built at import time, before the mode is known) to the light path. */
export function lightenSet(set: Record<string, THREE.Material>) {
  if (!LITE) return;
  for (const k of Object.keys(set)) { const m = set[k] as THREE.MeshStandardMaterial; if (!m.isMeshStandardMaterial) continue;
    const n = std({ color: m.color, emissive: m.emissive, emissiveIntensity: m.emissiveIntensity, side: m.side, vertexColors: m.vertexColors }); n.userData = { ...m.userData }; set[k] = n; }
}
