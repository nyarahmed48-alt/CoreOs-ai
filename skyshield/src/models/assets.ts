import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

/** GLB overrides exported by blender/build_assets.py. Empty when no assets have been built. */
export const overrides = new Map<string, THREE.Group>();

export async function loadBlenderAssets(base = './assets/') {
  let manifest: { models: Record<string, string> };
  try { const r = await fetch(base + 'manifest.json'); if (!r.ok) return 0; manifest = await r.json(); } catch { return 0; }
  const draco = new DRACOLoader(); draco.setDecoderPath('./draco/');
  const loader = new GLTFLoader(); loader.setDRACOLoader(draco);
  await Promise.all(Object.entries(manifest.models).map(async ([key, file]) => {
    try { const g = await loader.loadAsync(base + file); g.scene.traverse(o => { (o as THREE.Mesh).castShadow = true; }); overrides.set(key, g.scene as unknown as THREE.Group); }
    catch (e) { console.warn('asset failed', key, e); }
  }));
  return overrides.size;
}
