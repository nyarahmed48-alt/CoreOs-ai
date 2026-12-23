// Picking, highlighting and measuring of registered items.
import * as THREE from 'three';
import { removed, isGhost } from '../engine/skin.js';

// Visits an item's own meshes, skipping any separately registered item mounted inside it.
export function ownMeshes(group, fn, root = true) {
  if (!root && group.userData.itemId) return;
  if (group.isMesh && !group.userData.noPick) fn(group);
  for (const c of [...group.children]) ownMeshes(c, fn, false);
}
const _b = new THREE.Box3();
export function itemBox(group) {
  const box = new THREE.Box3();
  group.updateWorldMatrix(true, true);
  ownMeshes(group, (m) => {
    if (m.isInstancedMesh) { m.computeBoundingBox(); _b.copy(m.boundingBox); } else { m.geometry.boundingBox || m.geometry.computeBoundingBox(); _b.copy(m.geometry.boundingBox); }
    box.union(_b.applyMatrix4(m.matrixWorld));
  });
  return box;
}

// The point on an item's own surface closest to its middle (or to a given point), so a pointer never lands in thin air.
export function surfacePoint(group, near) {
  const mid = near ? near.clone() : itemBox(group).getCenter(new THREE.Vector3()), best = mid.clone(), v = new THREE.Vector3(), w = new THREE.Matrix4(), im = new THREE.Matrix4();
  let d = Infinity;
  ownMeshes(group, (m) => {
    const p = m.geometry.attributes.position, n = m.isInstancedMesh ? m.count : 1, step = Math.max(1, Math.floor((p.count * n) / 6000));
    for (let i = 0; i < n; i++) {
      if (m.isInstancedMesh) { m.getMatrixAt(i, im); w.multiplyMatrices(m.matrixWorld, im); } else w.copy(m.matrixWorld);
      for (let k = 0; k < p.count; k += step) { v.fromBufferAttribute(p, k).applyMatrix4(w); const q = v.distanceToSquared(mid); if (q < d) { d = q; best.copy(v); } }
    }
  });
  return best;
}

// Marks an item's meshes on a render layer. The view draws a crisp outline round
// whatever is on that layer, so the part's own material stays visible.
export const LAYER = { select: 5, hover: 6 };
export class Highlighter {
  constructor(layer) { this.layer = layer; this.group = null; }
  set(group) {
    if (group === this.group) return;
    if (this.group) ownMeshes(this.group, (m) => m.layers.disable(this.layer));
    this.group = group;
    if (group) ownMeshes(group, (m) => m.layers.enable(this.layer));
  }
}

const RING = [[0, 0]];
for (const [r, n] of [[13, 6], [24, 8]]) for (let i = 0; i < n; i++) RING.push([Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r]);

export class Picker {
  constructor(scene, camera, items) { Object.assign(this, { scene, camera, items }); this.ray = new THREE.Raycaster(); this.ray.near = 0.03; this.ray.far = 30; }
  cast(px, py, w, h) {
    this.ray.setFromCamera(new THREE.Vector2((px / w) * 2 - 1, -(py / h) * 2 + 1), this.camera);
    const hits = this.ray.intersectObjects(this.scene.children, true); let ghost = null;
    for (const hit of hits) {
      if (hit.object.userData.noPick || hit.object.material?.name === 'glass' || removed(hit.object, hit.point)) continue;
      let o = hit.object, id = o.userData.ids?.[hit.instanceId] || null, seen = true;
      for (; o; o = o.parent) { if (!o.visible) { seen = false; break; } if (!id && o.userData.itemId) id = o.userData.itemId; }
      if (!seen) continue;
      const got = { id, dist: hit.distance, point: hit.point };
      if (isGhost(hit.object)) { ghost ||= got; continue; } // X-ray: look through castings for something inside
      return ghost && !this.items.get(id)?.engine ? ghost : got;
    }
    return ghost;
  }
  // Fingers get a wide search area: small parts near the touch win over the large thing behind them.
  pick(px, py, w, h, touch) {
    const first = this.cast(px, py, w, h), it = first?.id && this.items.get(first.id);
    if (!touch || (it && !it.big)) return first?.id ? first : null;
    let near = null;
    for (const [dx, dy] of RING.slice(1)) {
      const c = this.cast(px + dx, py + dy, w, h);
      if (!c?.id || c.id === first?.id) continue;
      if (this.items.get(c.id).big && it) continue;
      if (this.items.get(c.id).small || !it) { near = c; break; }
    }
    return near || (first?.id ? first : null);
  }
}
