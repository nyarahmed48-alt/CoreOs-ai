// Life of one burning log without a GPU: spread, peak and burn-out times. Bundle with: npx vite build --ssr tools/cells.ts --outDir /tmp/cells
import * as THREE from 'three/webgpu';
import { Burnable } from '../src/burn/Burnable';
import { WOOD } from '../src/burn/materials';
const g = new THREE.Group(), R = 0.19, L = 1.9, cell = 0.045;
const b = new Burnable(g, new THREE.Box3(new THREE.Vector3(-L / 2, -0.24, -0.25), new THREE.Vector3(L / 2, 0.3, 0.25)), cell, (p) => { const r = Math.hypot(p.y, p.z); if (r > R + cell * 0.3) return null; return { mat: WOOD, exit: new THREE.Vector3(p.x, p.y / (r + 1e-6) * R, p.z / (r + 1e-6) * R), surface: r > R - cell * 0.95 }; }, 3);
const w = new THREE.Vector3(0.6, 0, 0.3);
for (let t = 0; t < 700; t += 1 / 15) {
  if (t < 8) b.heatAt(new THREE.Vector3(-0.2, 0.05, 0.2), 0.3, 700, 1 / 15);
  b.step(1 / 15, [], w);
  if (Math.abs(t % 40) < 1 / 15) { const c = [0, 0, 0, 0, 0, 0, 0]; let T = 0, n = 0, fu = 0; for (const i of b.live) { c[b.state[i]]++; fu += b.fuel[i]; if (b.state[i] === 5) { T += b.temp[i]; n++; } } console.log(t.toFixed(0).padStart(4), 'power', b.power.toFixed(2), 'fuel', (fu / b.live.length).toFixed(2), 'coalK', n ? (T / n).toFixed(0) : '-', 'cold/heat/smoke/ign/full/smoulder/ash', c.join(' ')); }
}
