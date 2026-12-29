import * as THREE from 'three';
import { BALL_R, TABLE_H } from '../physics/constants';
import type { V3 } from '../physics/vec';
import { MIRROR_LAYER } from './table';
import { ballTexture, blobTexture, ringTexture } from './textures';
import type { SpinKind } from '../game/matchSim';
import type { PowerKind } from '../game/power';

/** One colour per spin, used by the trail, the shot label and the practice panel. */
export const SPIN_COLOR: Record<SpinKind, number> = { topspin: 0xff7a2f, backspin: 0x35c4ff, sidespin: 0xd66bff, flat: 0xffffff };

const N = 40;

/** Camera-facing ribbon behind the ball. */
class Trail {
  readonly mesh: THREE.Mesh;
  private pts: { p: THREE.Vector3; t: number }[] = [];
  private pos = new Float32Array(N * 2 * 3);
  private col = new Float32Array(N * 2 * 4);
  private geo = new THREE.BufferGeometry();
  color = new THREE.Color(1, 1, 1);
  strength = 0.2;
  life = 0.12;
  width = 1;
  constructor() {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    const idx: number[] = [];
    for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.layers.enable(MIRROR_LAYER);
  }
  clear(): void { this.pts.length = 0; }
  update(p: THREE.Vector3, cam: THREE.Camera, t: number): void {
    const last = this.pts[0];
    if (last && last.p.distanceTo(p) > 1.2) this.clear();
    if (!last || t - last.t > 0.004 || t < last.t) this.pts.unshift({ p: p.clone(), t });
    while (this.pts.length > N || (this.pts.length && Math.abs(t - this.pts[this.pts.length - 1].t) > this.life)) this.pts.pop();
    const n = this.pts.length, dir = new THREE.Vector3(), eye = new THREE.Vector3(), side = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const k = Math.min(i, n - 1), c = this.pts[Math.max(0, k)]?.p ?? p;
      const a = this.pts[Math.max(0, k - 1)]?.p ?? p, b = this.pts[Math.min(n - 1, k + 1)]?.p ?? p;
      dir.subVectors(a, b); eye.subVectors(cam.position, c); side.crossVectors(dir, eye);
      if (side.lengthSq() < 1e-12) side.set(0, 0, 0); else side.normalize();
      const f = n > 1 ? 1 - k / (n - 1) : 0, w = BALL_R * 0.92 * this.width * (0.15 + 0.85 * f);
      this.pos.set([c.x + side.x * w, c.y + side.y * w, c.z + side.z * w, c.x - side.x * w, c.y - side.y * w, c.z - side.z * w], i * 6);
      const al = i < n ? f * f * this.strength : 0;
      for (const o of [0, 4]) this.col.set([this.color.r, this.color.g, this.color.b, al], i * 8 + o);
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true;
  }
}

export class BallView {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;
  readonly trail = new Trail();
  private shadow: THREE.Mesh;
  private landing: THREE.Mesh;
  private contact: THREE.Mesh; private aim: THREE.Mesh;
  private rings: { m: THREE.Mesh; t: number; k: number }[] = [];
  private axis = new THREE.Vector3();
  private q = new THREE.Quaternion();

  constructor() {
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 40, 28), new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.62, emissive: 0xfff6e6, emissiveIntensity: 0.16, transparent: true }));
    this.mesh.castShadow = true; this.mesh.layers.enable(MIRROR_LAYER);
    const flat = (tex: THREE.Texture, color: number, op: number, size: number, add = false) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, opacity: op, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending }));
      m.rotation.x = -Math.PI / 2; m.visible = false; return m;
    };
    // Tight blob right under the ball: reads the height even when the lamp shadow drifts sideways.
    this.shadow = flat(blobTexture(), 0xffffff, 0.6, 0.075);
    const ring = ringTexture();
    this.landing = flat(ring, 0xffffff, 0.3, 0.17);
    this.aim = new THREE.Mesh(new THREE.CircleGeometry(0.024, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false }));
    this.aim.rotation.x = -Math.PI / 2; this.aim.visible = false; this.aim.renderOrder = 2;
    this.contact = flat(ring, 0xffffff, 0.35, 0.2); this.contact.rotation.x = 0;
    for (let i = 0; i < 5; i++) { const m = flat(ring, 0xffffff, 0, 0.1, true); this.rings.push({ m, t: 1, k: 1 }); this.group.add(m); }
    this.group.add(this.mesh, this.trail.mesh, this.shadow, this.landing, this.contact, this.aim);
  }

  setTrail(kind: SpinKind, rps: number, smash: boolean): void {
    this.trail.color.set(smash ? 0xffc46b : SPIN_COLOR[kind]);
    this.trail.strength = smash ? 0.95 : kind === 'flat' ? 0.16 : 0.35 + Math.min(0.35, rps / 160);
    this.trail.life = smash ? 0.2 : 0.13;
  }

  private power: PowerKind | null = null; private seen = 1;
  setPower(k: PowerKind | null): void {
    this.power = k; const m = this.mesh.material as THREE.MeshStandardMaterial;
    m.emissive.set(k === 'fire' ? 0xff5a14 : k === 'curve' ? 0xb84bff : k === 'ghost' ? 0x8fe9ff : 0xfff6e6); m.emissiveIntensity = k ? 0.9 : 0.16;
    this.trail.width = k === 'fire' ? 2.1 : k ? 1.4 : 1;
    if (k) { this.trail.color.set(k === 'fire' ? 0xff6a1c : k === 'curve' ? 0xc45bff : 0x7fe6ff); this.trail.strength = k === 'ghost' ? 0.5 : 0.95; this.trail.life = k === 'curve' ? 0.34 : 0.2; }
  }

  /** Expanding ring where the ball touched down. */
  puff(p: V3, speed: number): void {
    const r = this.rings.reduce((a, b) => (a.t > b.t ? a : b));
    r.t = 0; r.k = Math.min(2.2, 0.7 + speed * 0.22); r.m.position.set(p.x, TABLE_H + 0.002, p.z); r.m.visible = true;
  }

  guides(land: V3 | null, contact: V3 | null, near: number, inZone: boolean): void {
    this.landing.visible = !!land; if (land) this.landing.position.set(land.x, TABLE_H + 0.0025, land.z);
    this.contact.visible = !!contact;
    if (contact) {
      this.contact.position.set(contact.x, contact.y, contact.z); this.contact.scale.setScalar(1 + near * 0.8);
      const m = this.contact.material as THREE.MeshBasicMaterial; m.color.set(inZone ? 0x8dffb0 : 0xffffff); m.opacity = 0.42 * (1 - near * 0.7);
    }
  }

  /** Target Practice: where a plain return would land from the paddle's current position. */
  aimAt(p: { x: number; z: number } | null): void { this.aim.visible = !!p; if (p) this.aim.position.set(p.x, TABLE_H + 0.004, p.z); }

  update(p: V3, spin: V3, dt: number, cam: THREE.Camera, t: number): void {
    this.mesh.position.set(p.x, p.y, p.z);
    const w = Math.hypot(spin.x, spin.y, spin.z);
    if (w > 0.01) {
      // Past ~8 rev/s the print would strobe at 60 fps, so the shown rate is compressed.
      const shown = w < 50 ? w : 50 + (w - 50) * 0.12;
      this.axis.set(spin.x / w, spin.y / w, spin.z / w); this.q.setFromAxisAngle(this.axis, shown * dt); this.mesh.quaternion.premultiply(this.q);
    }
    // A ghost ball fades out over the net and returns after it bounces. Its shadow on the table never hides.
    const hide = this.power === 'ghost' && Math.abs(p.z) < 0.95;
    this.seen += ((hide ? 0.04 : 1) - this.seen) * (1 - Math.exp(-dt * (hide ? 14 : 10)));
    (this.mesh.material as THREE.MeshStandardMaterial).opacity = this.seen; this.mesh.castShadow = this.seen > 0.5; (this.trail.mesh.material as THREE.MeshBasicMaterial).opacity = this.seen;
    this.trail.update(this.mesh.position, cam, t);
    const h = p.y - TABLE_H - BALL_R, on = Math.abs(p.x) < 0.77 && Math.abs(p.z) < 1.37 && h > -0.005;
    this.shadow.visible = on;
    if (on) { this.shadow.position.set(p.x, TABLE_H + 0.0015, p.z); const s = 1 + h * 2.2; this.shadow.scale.setScalar(s); (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.62 / (1 + h * 5); }
    for (const r of this.rings) {
      if (r.t >= 1) { r.m.visible = false; continue; }
      r.t += dt * 3.4; r.m.scale.setScalar((0.5 + r.t * 1.6) * r.k); (r.m.material as THREE.MeshBasicMaterial).opacity = 0.4 * (1 - r.t);
    }
  }
}
