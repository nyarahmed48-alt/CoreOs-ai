import * as THREE from 'three';

/** GLB overrides exported by blender/build_assets.py. Empty when no assets have been built. */
export const overrides = new Map<string, THREE.Group>();

export async function loadBlenderAssets(base = './assets/') {
  let manifest: { models: Record<string, string> };
  try { const r = await fetch(base + 'manifest.json', { signal: AbortSignal.timeout(1500) }); if (!r.ok) return 0; manifest = await r.json(); } catch { return 0; }
  const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/loaders/DRACOLoader.js')]);
  const draco = new DRACOLoader(); draco.setDecoderPath('./draco/');
  const loader = new GLTFLoader(); loader.setDRACOLoader(draco);
  await Promise.all(Object.entries(manifest.models).map(async ([key, file]) => {
    try { const g = await loader.loadAsync(base + file); g.scene.traverse(o => { (o as THREE.Mesh).castShadow = true; }); overrides.set(key, g.scene as unknown as THREE.Group); }
    catch (e) { console.warn('asset failed', key, e); }
  }));
  return overrides.size;
}
