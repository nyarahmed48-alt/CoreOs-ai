import * as THREE from 'three';
import { PHYS, PITCH } from '../config/constants';
import type { BallCollider, ContactInfo } from './BallPhysics';

const D = PITCH.goalDepth;
const HW = PITCH.goalHalfW;
const H = PITCH.goalHeight;
export const roofY = (d: number): number => H - 0.12 * Math.max(0, Math.min(D, d));

/**
 * 3D spring-mass goal net.
 *
 * Two coupled layers:
 *  1. An analytic elastic envelope (`collideBall`) that applies spring-damper
 *     forces to the ball inside each physics substep, so momentum is absorbed
 *     smoothly and fast shots cannot tunnel through.
 *  2. A Verlet cloth of particles + distance constraints that the ball pushes
 *     on directly; rendered as line segments so the mesh visibly bulges,
 *     stretches and ripples outward from the impact point.
 */
export class GoalNet implements BallCollider {
  readonly object: THREE.LineSegments;
  readonly positions: Float32Array;
  private prev: Float32Array;
  private rest: Float32Array;
  private pinned: Uint8Array;
  private constraints: Int32Array;
  private restLen: Float32Array;
  private count: number;
  private awake = 0;
  private readonly geometry: THREE.BufferGeometry;

  constructor(readonly side: 1 | -1) {
    const pts: number[] = [];
    const pins: number[] = [];
    const cons: number[] = [];
    const toWorld = (d: number, y: number, z: number): void => {
      pts.push(side * (PITCH.halfL + d), y, z);
    };

    // --- Back + roof sheet ---
    const nu = 26, nv = 16;
    const profile: [number, number][] = [[0, H], [D, roofY(D)], [D, 0]];
    const segLen = [Math.hypot(D, H - roofY(D)), roofY(D)];
    const total = segLen[0]! + segLen[1]!;
    const sampleProfile = (s: number): [number, number] => {
      let dist = s * total;
      for (let i = 0; i < 2; i++) {
        const L = segLen[i]!;
        if (dist <= L || i === 1) {
          const t = Math.min(1, dist / L);
          const a = profile[i]!, b = profile[i + 1]!;
          return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        }
        dist -= L;
      }
      return profile[2]!;
    };
    const base0 = 0;
    for (let j = 0; j <= nv; j++) {
      const [d, y] = sampleProfile(j / nv);
      for (let i = 0; i <= nu; i++) {
        const z = -HW + (2 * HW * i) / nu;
        toWorld(d, y, z);
        pins.push(j === 0 || j === nv || i === 0 || i === nu ? 1 : 0);
      }
    }
    const idxBack = (i: number, j: number): number => base0 + j * (nu + 1) + i;
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        if (i < nu) cons.push(idxBack(i, j), idxBack(i + 1, j));
        if (j < nv) cons.push(idxBack(i, j), idxBack(i, j + 1));
      }
    }

    // --- Side sheets ---
    const ni = 9, nj = 11;
    for (const zs of [-1, 1]) {
      const base = pts.length / 3;
      for (let j = 0; j <= nj; j++) {
        for (let i = 0; i <= ni; i++) {
          const d = (D * i) / ni;
          const y = (roofY(d) * j) / nj;
          toWorld(d, y, zs * HW);
          pins.push(i === 0 || i === ni || j === 0 || j === nj ? 1 : 0);
        }
      }
      const idx = (i: number, j: number): number => base + j * (ni + 1) + i;
      for (let j = 0; j <= nj; j++) {
        for (let i = 0; i <= ni; i++) {
          if (i < ni) cons.push(idx(i, j), idx(i + 1, j));
          if (j < nj) cons.push(idx(i, j), idx(i, j + 1));
        }
      }
    }

    this.count = pts.length / 3;
    this.positions = new Float32Array(pts);
    this.prev = new Float32Array(pts);
    this.rest = new Float32Array(pts);
    this.pinned = new Uint8Array(pins);
    this.constraints = new Int32Array(cons);
    this.restLen = new Float32Array(cons.length / 2);
    for (let c = 0; c < this.restLen.length; c++) {
      const a = this.constraints[c * 2]! * 3, b = this.constraints[c * 2 + 1]! * 3;
      const p = this.positions;
      this.restLen[c] = Math.hypot(p[a]! - p[b]!, p[a + 1]! - p[b + 1]!, p[a + 2]! - p[b + 2]!) * 1.035;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setIndex(Array.from(this.constraints));
    this.geometry.computeBoundingSphere();
    const mat = new THREE.LineBasicMaterial({ color: 0xf4f6f8, transparent: true, opacity: 0.78 });
    this.object = new THREE.LineSegments(this.geometry, mat);
    this.object.frustumCulled = false;
  }

  /** Analytic elastic envelope applied inside the ball integrator. */
  collideBall(p: THREE.Vector3, v: THREE.Vector3, _w: THREE.Vector3, r: number, dt: number): ContactInfo | null {
    const s = this.side;
    const d = s * p.x - PITCH.halfL;
    if (d < -r || d > D + PHYS.NET_MAX_STRETCH + r) return null;
    if (Math.abs(p.z) > HW + r + 0.05 || p.y > H + r + 0.05) return null;
    if (d <= 0.02) return null; // in front of the goal line: posts handle it

    const k = PHYS.NET_STIFFNESS;
    const c = PHYS.NET_DAMPING;
    const m = PHYS.BALL_MASS;
    let hitSpeed = 0;
    const ry = roofY(d);
    const insideZ = Math.abs(p.z) < HW;
    const insideY = p.y < ry;
    const inside = insideZ && insideY && d < D + PHYS.NET_MAX_STRETCH;

    const applySpring = (pen: number, nx: number, ny: number, nz: number, stiff = 1): void => {
      if (pen <= 0) return;
      const vn = v.x * nx + v.y * ny + v.z * nz;
      const a = (k * stiff * pen - c * vn) / m;
      if (vn < -2) hitSpeed = Math.max(hitSpeed, -vn);
      v.x += nx * a * dt;
      v.y += ny * a * dt;
      v.z += nz * a * dt;
      // tangential mesh drag
      const drag = Math.exp(-3.5 * dt);
      const tvx = v.x - nx * (v.x * nx + v.y * ny + v.z * nz);
      const tvz = v.z - nz * (v.x * nx + v.y * ny + v.z * nz);
      v.x = v.x - tvx * (1 - drag);
      v.z = v.z - tvz * (1 - drag);
    };

    if (inside) {
      // back net (normal points toward the pitch: -s in x)
      applySpring(d + r - D, -s, 0, 0);
      // roof (normal down)
      applySpring(p.y + r - ry, 0, -1, 0, 2.2);
      // side nets (stiffer, little stretch)
      applySpring(Math.abs(p.z) + r - HW, 0, 0, -Math.sign(p.z), 3.5);
      // hard limits so the ball never escapes the envelope
      const dMax = D + PHYS.NET_MAX_STRETCH;
      if (d > dMax) {
        p.x = s * (PITCH.halfL + dMax);
        if (v.x * s > 0) v.x = -v.x * 0.1;
      }
      if (Math.abs(p.z) > HW - 0.02) {
        p.z = Math.sign(p.z) * (HW - 0.02);
        if (v.z * p.z > 0) v.z *= -0.15;
      }
      if (p.y > ry - 0.02) {
        p.y = ry - 0.02;
        if (v.y > 0) v.y *= -0.15;
      }
    } else if (!insideZ && p.y < ry + r) {
      // outside side netting: push outward
      const pen = r - (Math.abs(p.z) - HW);
      applySpring(pen, 0, 0, Math.sign(p.z), 3);
      if (Math.abs(p.z) < HW + 0.02) p.z = Math.sign(p.z) * (HW + 0.02);
    } else if (insideZ && !insideY) {
      // landing on the roof netting from above
      const pen = r - (p.y - ry);
      applySpring(pen, 0, 1, 0, 1.6);
      if (p.y < ry + 0.02) p.y = ry + 0.02;
    }
    if (hitSpeed > 0) {
      this.awake = 3;
      return { kind: 'net', speed: hitSpeed };
    }
    return null;
  }

  /** Cloth step: ball pushes particles, Verlet integrate, satisfy constraints. */
  step(dt: number, ball: THREE.Vector3, r: number): void {
    const s = this.side;
    const near = Math.abs(ball.x - s * (PITCH.halfL + 1)) < 2.6 && Math.abs(ball.z) < HW + 1 && ball.y < H + 1;
    if (near) this.awake = 3;
    if (this.awake <= 0) return;

    const P = this.positions, Q = this.prev, Rst = this.rest;
    const n = this.count;
    const damping = 0.975;
    const g = -9.81 * 0.35 * dt * dt;
    let maxMove = 0;
    for (let i = 0; i < n; i++) {
      if (this.pinned[i]) continue;
      const o = i * 3;
      const x = P[o]!, y = P[o + 1]!, z = P[o + 2]!;
      const vx = (x - Q[o]!) * damping, vy = (y - Q[o + 1]!) * damping, vz = (z - Q[o + 2]!) * damping;
      Q[o] = x; Q[o + 1] = y; Q[o + 2] = z;
      // weak anchor spring toward rest shape keeps the net taut
      const ax = (Rst[o]! - x) * 0.006, ay = (Rst[o + 1]! - y) * 0.006, az = (Rst[o + 2]! - z) * 0.006;
      P[o] = x + vx + ax;
      P[o + 1] = y + vy + ay + g;
      P[o + 2] = z + vz + az;
      maxMove = Math.max(maxMove, Math.abs(vx) + Math.abs(vy) + Math.abs(vz));
    }

    // ball pushes cloth particles out of its volume
    if (near) {
      const rr = r + 0.14;
      for (let i = 0; i < n; i++) {
        if (this.pinned[i]) continue;
        const o = i * 3;
        const dx = P[o]! - ball.x, dy = P[o + 1]! - ball.y, dz = P[o + 2]! - ball.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < rr * rr) {
          const d = Math.sqrt(d2) || 1e-4;
          const push = (rr - d) / d;
          P[o] = P[o]! + dx * push;
          P[o + 1] = P[o + 1]! + dy * push;
          P[o + 2] = P[o + 2]! + dz * push;
        }
      }
    }

    // constraints
    const C = this.constraints, L = this.restLen;
    for (let it = 0; it < 5; it++) {
      for (let c = 0; c < L.length; c++) {
        const a = C[c * 2]!, b = C[c * 2 + 1]!;
        const ao = a * 3, bo = b * 3;
        const dx = P[bo]! - P[ao]!, dy = P[bo + 1]! - P[ao + 1]!, dz = P[bo + 2]! - P[ao + 2]!;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-5;
        const rest = L[c]!;
        if (d <= rest) continue; // net lines only resist stretching
        const diff = ((d - rest) / d) * 0.5;
        const pa = this.pinned[a] ? 0 : 1, pb = this.pinned[b] ? 0 : 1;
        const wsum = pa + pb;
        if (wsum === 0) continue;
        const fa = (diff * 2 * pa) / wsum, fb = (diff * 2 * pb) / wsum;
        P[ao] = P[ao]! + dx * fa; P[ao + 1] = P[ao + 1]! + dy * fa; P[ao + 2] = P[ao + 2]! + dz * fa;
        P[bo] = P[bo]! - dx * fb; P[bo + 1] = P[bo + 1]! - dy * fb; P[bo + 2] = P[bo + 2]! - dz * fb;
      }
    }
    // keep particles above ground
    for (let i = 0; i < n; i++) if (P[i * 3 + 1]! < 0.01) P[i * 3 + 1] = 0.01;

    this.markDirty();
    if (!near && maxMove < 0.0004) this.awake -= dt * 4;
  }

  markDirty(): void {
    (this.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  reset(): void {
    this.positions.set(this.rest);
    this.prev.set(this.rest);
    this.markDirty();
  }
}
