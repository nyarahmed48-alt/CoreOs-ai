import * as THREE from 'three';
import { COURT_HALF_L } from '../physics/constants';
import type { V3 } from '../physics/vec';
import type { PowerKind } from '../game/power';

const CAP = 900, PAPER = 220;
const JETS = [-2.7, -1.6, 1.6, 2.7];
const COLORS: Record<PowerKind, [number, number, number]> = { fire: [1.6, 0.55, 0.12], curve: [1.1, 0.35, 1.5], ghost: [0.35, 0.9, 1.3] };

/** Flames, sparks and confetti. One draw call for the glow, one for the paper; both sleep when idle. */
export class Fx {
  readonly group = new THREE.Group();
  /** Fewer particles, no flame bursts, for reduced motion. */
  calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  amount = 1;
  private pos = new Float32Array(CAP * 3); private col = new Float32Array(CAP * 3); private size = new Float32Array(CAP);
  private p = Array.from({ length: CAP }, () => ({ life: 0, max: 1, vx: 0, vy: 0, vz: 0, s: 0, r: 0, g: 0, b: 0, grav: 0, grow: 0 }));
  private next = 0; private alive = 0;
  private pts: THREE.Points;
  private paper: THREE.InstancedMesh;
  private bits = Array.from({ length: PAPER }, () => ({ x: 0, y: -9, z: 0, vx: 0, vy: 0, vz: 0, a: 0, b: 0, w: 1 }));
  private paperT = 0;
  private jetT = 0; private jetK = 1;
  private light = new THREE.HemisphereLight(0xff7a2a, 0x401404, 0);
  private o = new THREE.Object3D();

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 3)); g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.pts = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uH: { value: 800 } },
      vertexShader: 'attribute vec3 aCol; attribute float aSize; uniform float uH; varying vec3 vC; void main(){ vC = aCol; vec4 m = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * m; gl_PointSize = aSize * uH * projectionMatrix[1][1] * 0.5 / -m.z; }',
      fragmentShader: 'varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = exp(-d * d * 3.5) * smoothstep(1.0, 0.7, d); gl_FragColor = vec4(vC * a, 1.0); }',
    }));
    this.pts.frustumCulled = false; this.pts.visible = false; this.pts.renderOrder = 3;
    this.paper = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.045, 0.07), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.6 }), PAPER);
    const c = new THREE.Color(), pal = [0xff7a2f, 0xffffff, 0x2f7bff, 0xffc83d, 0xff3d6e, 0x34d399];
    for (let i = 0; i < PAPER; i++) this.paper.setColorAt(i, c.set(pal[i % pal.length]));
    this.paper.frustumCulled = false; this.paper.visible = false;
    this.group.add(this.pts, this.paper, this.light);
  }
  /** Extra lights cost the most on weak phones. Fixed per quality level, so nothing recompiles mid-match. */
  setLight(on: boolean): void { this.light.visible = on; }
  setHeight(px: number): void { (this.pts.material as THREE.ShaderMaterial).uniforms.uH.value = px; }

  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s: number, c: readonly number[], grav = 0, grow = 0): void {
    const q = this.p[this.next], i = this.next; this.next = (this.next + 1) % CAP;
    Object.assign(q, { life, max: life, vx, vy, vz, s, r: c[0], g: c[1], b: c[2], grav, grow }); this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.alive = Math.max(this.alive, life);
  }
  private r = (a: number) => (Math.random() - 0.5) * 2 * a;

  /** Flame columns behind the far end. */
  jets(power = 1): void { if (this.calm) return; this.jetT = 0.35 + 0.45 * power; this.jetK = 0.75 + 0.35 * power; }
  confetti(): void {
    if (this.calm) return;
    this.paperT = 6; this.paper.visible = true;
    for (const b of this.bits) { const s = Math.random() < 0.5 ? -1 : 1; Object.assign(b, { x: s * (2.6 + Math.random() * 0.6), y: 0.9, z: -2.5 + Math.random() * 3.2, vx: -s * (1 + Math.random() * 2.6), vy: 4.2 + Math.random() * 3, vz: this.r(1), a: Math.random() * 6, b: Math.random() * 6, w: 3 + Math.random() * 7 }); }
  }
  /** Burst where a paddle met the ball. */
  impact(p: V3, kind: PowerKind | 'smash'): void {
    const c = kind === 'smash' ? [1.3, 1, 0.6] : COLORS[kind], n = Math.round((kind === 'smash' ? 16 : 46) * this.amount * (this.calm ? 0.4 : 1));
    for (let i = 0; i < n; i++) this.spawn(p.x, p.y, p.z, this.r(1.7), this.r(1.7), this.r(1.7), 0.18 + Math.random() * 0.3, 0.02 + Math.random() * 0.03, c, 3);
    if (kind !== 'smash' && !this.calm) this.spawn(p.x, p.y, p.z, 0, 0, 0, 0.16, 0.5, c.map((v) => v * 0.5), 0, 3);
  }
  /** Called every frame while a special is in the air. */
  private lastP: V3 | null = null; private lastAt = 0;
  follow(p: V3, kind: PowerKind, dt: number): void {
    const now = performance.now(), q = this.lastP && now - this.lastAt < 200 && Math.hypot(p.x - this.lastP.x, p.y - this.lastP.y, p.z - this.lastP.z) < 1.6 ? this.lastP : p;
    this.lastAt = now; this.lastP = { x: p.x, y: p.y, z: p.z };
    const n = Math.min(14, Math.ceil((dt * (kind === 'fire' ? 300 : 110) + Math.hypot(p.x - q.x, p.z - q.z) * 12) * this.amount)), c = COLORS[kind];
    for (let i = 0; i < n; i++) { const f = Math.random(); this.spawn(p.x + (q.x - p.x) * f + this.r(0.02), p.y + (q.y - p.y) * f + this.r(0.02), p.z + (q.z - p.z) * f + this.r(0.03), this.r(0.25), this.r(0.2) + (kind === 'fire' ? 0.5 : 0), this.r(0.25), 0.16 + Math.random() * 0.24, kind === 'fire' ? 0.075 : 0.035, c, 0, kind === 'fire' ? -0.1 : 0); }
  }

  update(dt: number): void {
    if (this.jetT > 0) {
      this.jetT -= dt;
      for (const x of JETS) for (let i = 0; i < Math.ceil(dt * 170 * this.amount); i++) this.spawn(x + this.r(0.05), 0.75, -COURT_HALF_L + 0.3, this.r(0.22), (3 + Math.random() * 1.8) * this.jetK, this.r(0.2), 0.32 + Math.random() * 0.34, 0.24, [0.42, 0.115 + Math.random() * 0.05, 0.012], -1.5, 0.3);
    }
    this.light.intensity += ((this.jetT > 0 ? 0.35 * this.jetK : 0) - this.light.intensity) * Math.min(1, dt * 14);
    this.pts.visible = this.alive > 0;
    if (this.alive > 0) {
      this.alive -= dt;
      for (let i = 0; i < CAP; i++) {
        const q = this.p[i]; if (q.life <= 0) { this.size[i] = 0; continue; }
        q.life -= dt; q.vy -= q.grav * dt; const f = Math.max(0, q.life / q.max);
        this.pos[i * 3] += q.vx * dt; this.pos[i * 3 + 1] += q.vy * dt; this.pos[i * 3 + 2] += q.vz * dt;
        this.size[i] = q.life > 0 ? Math.max(0, q.s + q.grow * (q.max - q.life)) : 0;
        this.col[i * 3] = q.r * f; this.col[i * 3 + 1] = q.g * f * f; this.col[i * 3 + 2] = q.b * f;
      }
      const a = this.pts.geometry.attributes; a.position.needsUpdate = a.aCol.needsUpdate = a.aSize.needsUpdate = true;
    }
    if (this.paperT > 0) {
      this.paperT -= dt;
      this.bits.forEach((b, i) => {
        if (b.y > 0.02) { const k = Math.exp(-dt * 1.7); b.vx *= k; b.vz *= k; b.vy = Math.max(b.vy - 6 * dt, b.vy < 0 ? -1.1 : -9); b.x += (b.vx + Math.sin(b.a) * 0.25) * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.a += b.w * dt; b.b += b.w * 0.6 * dt; }
        this.o.position.set(b.x, Math.max(0.012, b.y), b.z); this.o.rotation.set(b.y > 0.02 ? b.a : Math.PI / 2, b.b, 0); this.o.scale.setScalar(Math.min(1, this.paperT)); this.o.updateMatrix(); this.paper.setMatrixAt(i, this.o.matrix);
      });
      this.paper.instanceMatrix.needsUpdate = true;
      if (this.paperT <= 0) this.paper.visible = false;
    }
  }
}
