// A flexible cable: a chain of points under gravity, kept at length, resting on the board and draped over parts.
import * as THREE from 'three';
import { V } from '../core/geo.js';

const N = 13, SUB = 4, RAD = 8, RINGS = (N - 1) * SUB + 1, COS = [], SIN = []; for (let j = 0; j <= RAD; j++) { COS.push(Math.cos((j / RAD) * 2 * Math.PI)); SIN.push(Math.sin((j / RAD) * 2 * Math.PI)); }
const INDEX = []; for (let i = 0; i < RINGS - 1; i++) for (let j = 0; j < RAD; j++) { const a = i * (RAD + 1) + j, b = a + RAD + 1; INDEX.push(a, a + 1, b, a + 1, b + 1, b); }

export class Rope {
  // solids: boxes [x0, x1, y0, y1, front] standing on the plane z = 0
  constructor(mat, r, solids) {
    this.r = r; this.solids = solids; this.p = Array.from({ length: N }, () => V()); this.q = this.p.map(() => V()); this.cut = -1; this.awake = 1; this.mid = Array.from({ length: RINGS }, () => V());
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RINGS * (RAD + 1) * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(RINGS * (RAD + 1) * 3), 3)); g.setIndex(INDEX);
    this.mesh = new THREE.Mesh(g, mat); this.mesh.castShadow = true; g.boundingSphere = new THREE.Sphere(V(), 2);
  }
  // a, b: ends. da, db: which way the cable leaves each end.
  ends(a, da, b, db, len) { Object.assign(this, { a, da, b, db, len }); this.awake = 1; this.age = 0; }
  lay() { // first shape: a shallow hanging curve
    const n = N - 1, D = this.a.distanceTo(this.b), sag = Math.sqrt(Math.max(0, this.len ** 2 - D ** 2)) * 0.42; for (let i = 0; i < N; i++) { const t = i / n; this.p[i].lerpVectors(this.a, this.b, t); this.p[i].y -= sag * 4 * t * (1 - t); this.p[i].z += 0.03 * 4 * t * (1 - t); this.q[i].copy(this.p[i]); } this.awake = 1;
  }
  step(dt) {
    if (!this.awake) return false; const P = this.p, Q = this.q, n = N - 1, L = this.len / n, h = Math.min(dt, 1 / 50) / 2; let move = 0; const d = V(); this.age += dt; const slow = this.age < 0.9 ? 1 : Math.max(0.35, 1.7 - this.age * 0.8); // the rubbing inside the strands brings it to rest
    for (let s = 0; s < 2; s++) {
      for (let i = 0; i < N; i++) { const p = P[i], x = (p.x - Q[i].x) * 0.93 * slow, y = (p.y - Q[i].y) * 0.93 * slow, z = (p.z - Q[i].z) * 0.88 * slow; Q[i].copy(p); p.x += x; p.y += y - 9.8 * h * h; p.z += z; }
      for (let k = 0; k < 14; k++) {
        this.pin(); for (let i = 0; i < n; i++) { if (i === this.cut) continue; const a = P[i], b = P[i + 1]; d.subVectors(b, a); const l = d.length() || 1e-6, f = (0.5 * (l - L)) / l; d.multiplyScalar(f); a.add(d); b.sub(d); }
        for (let i = 1; i < n - 0; i++) { if (i === this.cut || i === this.cut + 1) continue; const a = P[i - 1], b = P[i + 1], c = P[i]; if (!b) continue; c.x += ((a.x + b.x) / 2 - c.x) * 0.06; c.y += ((a.y + b.y) / 2 - c.y) * 0.06; c.z += ((a.z + b.z) / 2 - c.z) * 0.06; } // the copper resists sharp bends
      }
      for (const p of P) { let f = this.r; for (const [x0, x1, y0, y1, z] of this.solids) if (p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1) f = Math.max(f, z + this.r); if (p.z < f) p.z += Math.min(f - p.z, 0.02); }
      this.pin();
    }
    for (let i = 0; i < N; i++) move = Math.max(move, P[i].distanceToSquared(Q[i])); this.awake = move > 2.5e-9 ? 1 : this.awake + 1; if (this.awake > 14 || this.age > 4.5) this.awake = 0; this.skin(); return true;
  }
  pin() { const P = this.p; P[0].copy(this.a); P[N - 1].copy(this.b); P[1].copy(this.a).addScaledVector(this.da, this.len / (N - 1)); P[N - 2].copy(this.b).addScaledVector(this.db, this.len / (N - 1)); }
  at(u, out) { // a point along the cable, u from 0 to 1, or null where it has burned through
    const x = Math.min(0.99999, Math.max(0, u)) * (N - 1), i = Math.floor(x), t = x - i; if (i === this.cut) return null; const P = this.p, a = P[Math.max(0, i - (i - 1 === this.cut ? 0 : 1))], b = P[i], c = P[i + 1], d = P[Math.min(N - 1, i + (i + 1 === this.cut ? 1 : 2))], t2 = t * t, t3 = t2 * t;
    for (const k of ['x', 'y', 'z']) out[k] = 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3); return out;
  }
  skin() {
    const M = this.mid, g = this.mesh.geometry, pos = g.attributes.position.array, nor = g.attributes.normal.array, t = V(), n = V(0, 0, 1), b = V(); let k = 0;
    for (let i = 0; i < RINGS; i++) if (!this.at(i / (RINGS - 1), M[i])) M[i].copy(i % SUB < SUB / 2 ? this.p[this.cut] : this.p[this.cut + 1]);
    for (let i = 0; i < RINGS; i++) {
      const seg = Math.min(N - 2, Math.floor(i / SUB)), gone = seg === this.cut && i % SUB > 0; t.subVectors(M[Math.min(RINGS - 1, i + 1)], M[Math.max(0, i - 1)]); if (t.lengthSq() < 1e-12) t.set(0, 1, 0); t.normalize(); n.addScaledVector(t, -n.dot(t)); if (n.lengthSq() < 1e-6) n.set(1, 0, 0).addScaledVector(t, -t.x); n.normalize(); b.crossVectors(t, n); const r = gone ? 0 : this.r;
      for (let j = 0; j <= RAD; j++, k += 3) { const c = COS[j], s = SIN[j], x = n.x * c + b.x * s, y = n.y * c + b.y * s, z = n.z * c + b.z * s; pos[k] = M[i].x + x * r; pos[k + 1] = M[i].y + y * r; pos[k + 2] = M[i].z + z * r; nor[k] = x; nor[k + 1] = y; nor[k + 2] = z; }
    }
    g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = true; g.computeBoundingSphere(); g.boundingBox = null;
  }
  burn() { if (this.cut < 0) { this.cut = Math.floor(N / 2) - 1; this.awake = 1; this.age = 0; } }
  dispose() { this.mesh.geometry.dispose(); this.mesh.removeFromParent(); }
}
