// Orbit rig with damping, cinematic moves, room limits and UI-aware framing.
import * as THREE from 'three';

const clamp = THREE.MathUtils.clamp;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const TAU = Math.PI * 2;

export class CameraRig {
  constructor() {
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.04, 60);
    this.now = { t: new THREE.Vector3(0, 1, 0), th: 0.5, ph: 1.3, r: 5 };
    this.goal = { t: this.now.t.clone(), th: 0.5, ph: 1.3, r: 5 };
    this.room = new THREE.Box3(new THREE.Vector3(-5.8, 0.12, -3.85), new THREE.Vector3(5.75, 3.95, 4.25));
    this.reach = new THREE.Box3(new THREE.Vector3(-5.7, 0.05, -3.9), new THREE.Vector3(5.8, 3.9, 4.46));
    this.inset = { l: 0, r: 0, t: 0, b: 0 };
    this.insetNow = { l: 0, r: 0, t: 0, b: 0 };
    this.fly = null;
    this.speed = 1;
    this.cinematic = true;
    this.w = this.h = 1;
    this.moved = true;
  }
  resize(w, h) {
    this.w = w; this.h = h;
    const c = this.camera;
    c.aspect = w / h;
    // Keep a useful horizontal view on narrow phones.
    const v = 40 * Math.PI / 180, wantH = 2 * Math.atan(Math.tan(v / 2) * 1.05);
    const need = 2 * Math.atan(Math.tan(wantH / 2) / c.aspect);
    c.fov = clamp(Math.max(v, need) * 180 / Math.PI, 40, 62);
    this.moved = true;
  }
  setInset(i) {
    Object.assign(this.inset, i);
    this.moved = true;
  }
  // Distance that fits a given half-height and half-width inside the part of the screen the UI leaves free.
  fitDistance(radius, wide = radius) {
    const tv = Math.tan(this.camera.fov * Math.PI / 360);
    const free = { w: Math.max(80, this.w - this.inset.l - this.inset.r), h: Math.max(80, this.h - this.inset.t - this.inset.b) };
    const ty = tv * free.h / this.h, tx = tv * free.w / this.h;
    return Math.max(radius / Math.sin(Math.atan(ty)), wide / Math.sin(Math.atan(tx)));
  }
  orbit(dx, dy) {
    this.stopFly();
    const k = 0.0052 * this.speed;
    this.goal.th -= dx * k;
    this.goal.ph = clamp(this.goal.ph - dy * k, 0.12, 1.72);
    this.moved = true;
  }
  pan(dx, dy) {
    this.stopFly();
    const k = (2 * Math.tan(this.camera.fov * Math.PI / 360) * this.goal.r) / this.h;
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
    this.goal.t.addScaledVector(right, -dx * k).addScaledVector(up, dy * k);
    this.reach.clampPoint(this.goal.t, this.goal.t);
    this.moved = true;
  }
  zoom(f) {
    this.stopFly();
    this.goal.r = clamp(this.goal.r * f, 0.16, 9);
    this.moved = true;
  }
  stopFly() {
    if (!this.fly) return;
    this.fly = null;
    this.goal.t.copy(this.now.t);
    this.goal.th = this.now.th; this.goal.ph = this.now.ph; this.goal.r = this.now.r;
  }
  flyTo(to, time = 1.25) {
    const n = this.now;
    let dth = (to.th - n.th) % TAU;
    if (dth > Math.PI) dth -= TAU; if (dth < -Math.PI) dth += TAU;
    const b = { t: to.t.clone(), th: n.th + dth, ph: to.ph, r: to.r };
    // Start from the distance actually on screen, after the room limit.
    const a = { t: n.t.clone(), th: n.th, ph: n.ph, r: Math.min(n.r, this.limit(n.t, n.th, n.ph)) };
    const travel = a.t.distanceTo(b.t);
    this.fly = { a, b, k: 0, dur: this.cinematic ? time + Math.min(0.7, travel * 0.12) : 0.001, lift: Math.min(0.35, travel * 0.09) };
    this.moved = true;
  }
  dir(th, ph) {
    return new THREE.Vector3(Math.sin(ph) * Math.sin(th), Math.cos(ph), Math.sin(ph) * Math.cos(th));
  }
  // Longest allowed distance from the target before the camera would leave the room.
  limit(t, th, ph) {
    const d = this.dir(th, ph);
    let far = 99;
    for (const ax of ['x', 'y', 'z']) {
      if (d[ax] > 1e-5) far = Math.min(far, (this.room.max[ax] - t[ax]) / d[ax]);
      else if (d[ax] < -1e-5) far = Math.min(far, (this.room.min[ax] - t[ax]) / d[ax]);
    }
    return Math.max(0.1, far);
  }
  update(dt) {
    const n = this.now, g = this.goal;
    let active = false;
    if (this.fly) {
      const f = this.fly;
      f.k = Math.min(1, f.k + dt / f.dur);
      const e = ease(f.k), arc = Math.sin(Math.PI * e);
      n.t.lerpVectors(f.a.t, f.b.t, e);
      n.th = f.a.th + (f.b.th - f.a.th) * e;
      n.ph = f.a.ph + (f.b.ph - f.a.ph) * e;
      n.r = Math.exp(Math.log(f.a.r) * (1 - e) + Math.log(f.b.r) * e) * (1 + f.lift * arc);
      g.t.copy(n.t); g.th = n.th; g.ph = n.ph; g.r = n.r;
      if (f.k >= 1) this.fly = null;
      active = true;
    } else {
      const k = 1 - Math.exp(-dt * 13);
      const d = n.t.distanceTo(g.t) + Math.abs(n.th - g.th) + Math.abs(n.ph - g.ph) + Math.abs(n.r - g.r) / Math.max(0.3, n.r);
      if (d > 2e-4) {
        n.t.lerp(g.t, k); n.th += (g.th - n.th) * k; n.ph += (g.ph - n.ph) * k; n.r += (g.r - n.r) * k;
        active = true;
      }
    }
    const ki = 1 - Math.exp(-dt * 9);
    for (const s of ['l', 'r', 't', 'b']) {
      const d = this.inset[s] - this.insetNow[s];
      if (Math.abs(d) > 0.3) { this.insetNow[s] += d * ki; active = true; } else this.insetNow[s] = this.inset[s];
    }
    if (active || this.moved) this.apply();
    const m = active || this.moved;
    this.moved = false;
    return m;
  }
  apply() {
    const n = this.now, c = this.camera;
    const r = Math.min(n.r, this.limit(n.t, n.th, n.ph));
    if (!this.fly && this.goal.r > r + 0.02 && n.r > r) this.goal.r = Math.max(r, 0.16);
    const d = this.dir(n.th, n.ph);
    c.position.copy(n.t).addScaledVector(d, r);
    this.room.clampPoint(c.position, c.position);
    c.lookAt(c.position.x - d.x, c.position.y - d.y, c.position.z - d.z);
    const i = this.insetNow, ox = (i.r - i.l) / 2, oy = (i.b - i.t) / 2;
    c.setViewOffset(this.w, this.h, ox, oy, this.w, this.h);
    c.updateMatrixWorld();
  }
  save() {
    const g = this.fly ? this.fly.b : this.goal;
    return { t: g.t.toArray().map((v) => +v.toFixed(3)), th: +g.th.toFixed(3), ph: +g.ph.toFixed(3), r: +g.r.toFixed(3) };
  }
}
