import * as THREE from 'three';
import type { V3 } from '../physics/vec';

export type Shot = 'play' | 'menu' | 'replay' | 'intro';

/** Broadcast camera: follows with a lag, shakes a little, orbits in menus and goes low for replays. */
export class CameraRig {
  readonly cam = new THREE.PerspectiveCamera(40, 1, 0.05, 80);
  /** Shake and sweeping moves off for people who ask their system for reduced motion. */
  calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  shakeOn = true;
  private pos = new THREE.Vector3(0, 2, 4.4);
  private look = new THREE.Vector3(0, 0.8, 0);
  private shake = 0;
  private t = 0;
  private shot: Shot = 'menu';
  private replaySide = 1;
  private base = { y: 1.9, z: 4, ly: 0.8, lz: -0.3, fov: 38 };

  resize(w: number, h: number): void {
    const a = w / h; this.cam.aspect = a;
    // Fit the player's reach in width on tall phones, and keep the table large on wide screens.
    if (a >= 1.25) this.base = { y: 1.86, z: 3.75, ly: 0.83, lz: -0.35, fov: 39 };
    else if (a >= 0.8) this.base = { y: 2.05, z: 4.1, ly: 0.82, lz: -0.2, fov: 46 };
    else this.base = { y: 2.5, z: 4.55, ly: 0.86, lz: 0.05, fov: Math.min(64, (2 * Math.atan(0.98 / (3.05 * a)) * 180) / Math.PI) };
    this.cam.updateProjectionMatrix();
  }

  set(shot: Shot, cut = false): void {
    if (shot === 'replay') this.replaySide *= -1;
    if (this.shot !== shot || cut) this.t = 0;
    const was = this.shot; this.shot = shot;
    if (cut || shot === 'replay' || was === 'replay' || shot === 'intro' || was === 'intro') this.snap = true;
  }
  private snap = true;
  get current(): Shot { return this.shot; }

  kick(v: number): void { if (this.shakeOn && !this.calm) this.shake = Math.min(1, this.shake + v); }

  update(dt: number, ball: V3, paddleX: number): void {
    this.t += dt;
    const b = this.base, p = new THREE.Vector3(), l = new THREE.Vector3();
    let fov = b.fov, k = 3.2;
    if (this.shot === 'play') {
      p.set(paddleX * 0.2 + ball.x * 0.05, b.y + Math.sin(this.t * 0.5) * 0.008, b.z);
      l.set(paddleX * 0.09 + ball.x * 0.06, b.ly + (ball.y - 0.9) * 0.05, b.lz);
    } else if (this.shot === 'menu') {
      const a = this.calm ? 0.7 : 0.62 + Math.sin(this.t * 0.09) * 0.42, tall = this.cam.aspect < 0.8;
      const r = tall ? 4.4 : 3.3;
      p.set(Math.sin(a) * r, 1.5 + (tall ? 0.5 : 0), Math.cos(a) * r); l.set(tall ? 0 : -0.55, tall ? 0.35 : 0.86, tall ? 0 : 0.1); fov = tall ? 50 : 40; k = 1.4;
    } else if (this.shot === 'intro') {
      const u = this.calm ? 0.6 : Math.min(1, this.t / 2.6), e = 1 - (1 - u) ** 3, tall = this.cam.aspect < 0.8;
      p.set(0.9 - 0.75 * e, 1.45 - 0.35 * e, 0.4 - 1.05 * e); l.set(tall ? 0.3 : 0.08, tall ? 0.93 : 1, -1.7); fov = tall ? 46 : 36; k = 9;
    } else {
      const s = this.replaySide, tall = this.cam.aspect < 0.8;
      p.set(s * (tall ? 1.35 : 2.45), tall ? 2.3 : 1.55, (tall ? 4.1 : 2.45) - (this.calm ? 0 : this.t * 0.07)); const c = (v: number, m: number) => Math.max(-m, Math.min(m, v)); l.set(c(ball.x, 0.6) * 0.2, 0.8 + (c(ball.y, 1.6) - 0.9) * 0.2, -0.05 + c(ball.z, 1.5) * 0.12); fov = tall ? 60 : 42; k = 5;
    }
    const f = this.snap ? 1 : 1 - Math.exp(-dt * k); this.snap = false;
    this.pos.lerp(p, f); this.look.lerp(l, f);
    this.cam.fov += (fov - this.cam.fov) * (f === 1 ? 1 : Math.min(1, dt * 4)); this.cam.updateProjectionMatrix();
    this.cam.position.copy(this.pos);
    if (this.shake > 0.002) {
      const s = this.shake * 0.02; this.shake *= Math.exp(-dt * 9);
      this.cam.position.x += Math.sin(this.t * 91) * s; this.cam.position.y += Math.sin(this.t * 73 + 1) * s;
    }
    this.cam.lookAt(this.look); this.cam.updateMatrixWorld();
  }

  private ray = new THREE.Raycaster();
  private hit = new THREE.Vector3();
  /** World point to screen pixels, for speech bubbles. */
  toScreen(p: V3): { x: number; y: number } {
    const v = this.hit.set(p.x, p.y, p.z).project(this.cam); return { x: (v.x + 1) * 0.5 * innerWidth, y: (1 - v.y) * 0.5 * innerHeight };
  }
  /** Pointer (-1..1) to a point on the vertical plane where the paddle lives. */
  toPaddlePlane(nx: number, ny: number, z: number): { x: number; y: number } {
    this.ray.setFromCamera(new THREE.Vector2(nx, ny), this.cam);
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -z);
    const h = this.ray.ray.intersectPlane(plane, this.hit);
    return h ? { x: h.x, y: h.y } : { x: 0, y: 1 };
  }
}
