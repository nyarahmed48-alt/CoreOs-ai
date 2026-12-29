import * as THREE from 'three/webgpu';
import { Burnable, type Exposure, IGNITED, FULL } from '../burn/Burnable';
import { FUELS } from '../burn/materials';
import { FluidSim, MAX_SOURCES, type SolidPrim } from './FluidSim';
import { noise1, clamp01 } from '../core/noise';
import type { Plume } from './VolumeRenderer';

const TICK = 1 / 15;
const EXPOSURE = 0.55;

export interface FireEvents { pop?: (pos: THREE.Vector3, strength: number) => void; steam?: (n: number) => void }

/** Runs the burn cells on a fixed tick and turns them into gas sources, light and scorch. */
export class FireWorld {
  burnables: Burnable[] = [];
  spreadSpeed = 1; dryness = 1;
  readonly wind = new THREE.Vector3();
  windDir = 0.6; windStrength = 0.8;
  readonly gust = { value: 0 };
  readonly lights: THREE.PointLight[] = [];
  /** 0..1-ish measures for audio and UI */
  totalPower = 0; totalGlow = 0; maxKind = 0; events: FireEvents = {};
  lightScale = 1; flameGain = 0.15;
  readonly scorch: THREE.DataTexture; readonly scorchOrigin = new THREE.Vector2(); readonly scorchSize = 20;
  private sd: Uint8Array; private acc = 0; private time = 0;
  private A = new Float32Array(MAX_SOURCES * 4); private B = new Float32Array(MAX_SOURCES * 4);
  n = 0;
  private steamQ: { p: THREE.Vector3; r: number; life: number; amt: number }[] = [];
  private lightState = [0, 1, 2].map(() => ({ power: 0, pos: new THREE.Vector3(), kind: 0, top: 0, used: false }));

  constructor(scene: THREE.Scene, shadowLights: number, shadowSize: number) {
    this.sd = new Uint8Array(256 * 256 * 4);
    this.scorch = new THREE.DataTexture(this.sd, 256, 256, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.scorch.minFilter = this.scorch.magFilter = THREE.LinearFilter; this.scorch.needsUpdate = true;
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xff7a2a, 0, 0, 2);
      if (i < shadowLights) {
        l.castShadow = true; l.shadow.mapSize.set(shadowSize, shadowSize); l.shadow.camera.near = 0.06; l.shadow.camera.far = 24;
        l.shadow.bias = -0.004; l.shadow.normalBias = 0.03; l.shadow.radius = 5;
      }
      l.position.set(0, -50, 0); scene.add(l); this.lights.push(l);
    }
  }

  setScorchArea(cx: number, cz: number) { this.scorchOrigin.set(cx - this.scorchSize / 2, cz - this.scorchSize / 2); this.sd.fill(0); this.scorch.needsUpdate = true; }

  add(b: Burnable) { this.burnables.push(b); return b; }
  clear() { for (const b of this.burnables) b.texture.dispose(); this.burnables = []; this.n = 0; }
  reset() { for (const b of this.burnables) b.reset(this.dryness); this.sd.fill(0); this.scorch.needsUpdate = true; this.steamQ = []; this.n = 0; }

  igniteAt(p: THREE.Vector3, radius: number, rate: number, dt: number) { let h = false; for (const b of this.burnables) h = b.heatAt(p, radius, rate, dt) || h; return h; }

  douse(p: THREE.Vector3, radius: number, amount: number) {
    let s = 0; for (const b of this.burnables) s += b.wetAt(p, radius, amount);
    if (s > 0.1) { this.steamQ.push({ p: p.clone(), r: radius * 0.6, life: 0.7, amt: Math.min(1, s * 0.05) }); this.events.steam?.(s); }
  }

  updateWind(dt: number) {
    this.time += dt; const t = this.time;
    this.gust.value = noise1(t * 0.23, 5) * 0.75 + noise1(t * 0.9, 6) * 0.35;
    const a = this.windDir + (noise1(t * 0.11, 7) - 0.5) * 0.9, s = this.windStrength * (0.45 + this.gust.value);
    this.wind.set(Math.cos(a) * s, 0, Math.sin(a) * s);
  }

  /** Advance the burn only (no gas); used by tests and by "skip ahead". */
  tick(dt: number) {
    const ex: { b: Burnable; e: Exposure }[] = [];
    for (const b of this.burnables) if (b.power > 0.001) ex.push({ b, e: { pos: b.fireCenter.clone().add(new THREE.Vector3(this.wind.x * 0.2, 0.25, this.wind.z * 0.2)), power: b.power * EXPOSURE, radius: 0.35 } });
    for (const b of this.burnables) {
      const others = ex.filter((x) => x.b !== b && x.e.pos.distanceToSquared(b.center) < 49).map((x) => x.e);
      let q = 0; for (const o of others) q = Math.max(q, o.power / Math.max(0.3, o.pos.distanceToSquared(b.center)));
      if (q > 0.02) b.active = true;
      const was = b.active; b.step(dt, others, this.wind);
      if (was) b.upload();
    }
  }

  update(dt: number, sim: FluidSim | null) {
    this.updateWind(dt); this.acc += dt;
    let ticked = false;
    if (this.acc > 0.4) this.acc = 0.4;
    while (this.acc >= TICK) { this.acc -= TICK; const s = this.spreadSpeed; const sub = Math.ceil(s / 2); for (let i = 0; i < sub; i++) this.tick(TICK * s / sub); ticked = true; }
    if (ticked) { this.collect(sim); this.markGround(TICK * this.spreadSpeed); }
    this.updateLights(dt);
  }

  private collect(sim: FluidSim | null) {
    const h = sim ? sim.uH.value : 0.08, map = new Map<number, Float32Array>();
    this.totalPower = this.totalGlow = 0; this.maxKind = 0;
    for (const b of this.burnables) {
      this.totalPower += b.power; this.totalGlow += b.glowing; if (b.power > 0.01) this.maxKind = Math.max(this.maxKind, b.kind);
      if (!b.active) continue;
      const vs = Math.max(h * 1.5, b.cell), area = (b.cell / vs) ** 2 * 1.25;
      for (const i of b.live) {
        const f = b.flame[i], s = b.smoke[i]; if (f < 0.01 && s < 0.0005) continue;
        const x = b.exitW[i * 3], y = b.exitW[i * 3 + 1], z = b.exitW[i * 3 + 2];
        const key = (Math.floor(x / vs) + 512) + (Math.floor(y / vs) + 64) * 1024 + (Math.floor(z / vs) + 512) * 1048576;
        let e = map.get(key); if (!e) map.set(key, e = new Float32Array(8));
        const F = FUELS[b.mat[i]], w = f + s; e[0] += x * w; e[1] += y * w; e[2] += z * w; e[3] += w; e[4] += f * area; e[5] += s * area; e[6] += s * area * F.dark; e[7] += f * area * F.kind;
        if ((b.state[i] === IGNITED || b.state[i] === FULL) && Math.random() < F.embers * f * 0.0009) this.events.pop?.(new THREE.Vector3(x, y, z), 0.3 + Math.random() * 0.7);
      }
    }
    let n = 0; const t = this.time, { A, B } = this, total = map.size, keepP = Math.min(1, MAX_SOURCES * 0.94 / Math.max(1, total));
    for (const [k, e] of map) {
      if (n >= MAX_SOURCES - 32) break;
      if (keepP < 1 && noise1(k * 0.618 + t * 9, 3) > keepP) continue;
      // pyrolysis gas comes out in uneven, wandering jets
      const o = n * 4, w = e[3], X = e[0] / w, Y = e[1] / w, Z = e[2] / w, q = 0.34 / h * 0.5;
      const patch = noise1(X * q + Z * q * 0.7 + t * 0.55, 11) * noise1(Z * q * 1.2 - X * q * 0.6 + Y * q - t * 0.8, 12) * 2.6;
      const lick = 0.04 + 2.1 * clamp01(patch - 0.42) + 0.3 * noise1(t * 3.1 + (k % 977) * 7.13, 13);
      A[o] = X; A[o + 1] = Y; A[o + 2] = Z; A[o + 3] = h * 1.45;
      B[o] = Math.min(2.6, e[4]) * this.flameGain * lick; B[o + 1] = Math.min(0.5, e[5]) * 0.55 * (0.5 + lick * 0.6);
      B[o + 2] = e[5] > 0 ? e[6] / e[5] : 0; B[o + 3] = e[4] > 0 ? e[7] / e[4] : 0; n++;
    }
    for (const s of this.steamQ) { if (n >= MAX_SOURCES) break; const o = n * 4; A[o] = s.p.x; A[o + 1] = s.p.y + 0.1; A[o + 2] = s.p.z; A[o + 3] = Math.max(h * 1.45, s.r); B[o] = 0; B[o + 1] = 0.25 * s.amt; B[o + 2] = 0; B[o + 3] = 0; n++; s.life -= TICK; }
    this.steamQ = this.steamQ.filter((s) => s.life > 0);
    for (let i = n * 4; i < Math.max(n, this.n) * 4; i++) A[i] = B[i] = 0;
    this.n = n; sim?.setSources(A, B, n);
  }

  copySources(a: Float32Array, b: Float32Array) { a.set(this.A); b.set(this.B); }

  /** A small burnt spot, such as a match leaves. */
  scorchAt(x: number, z: number, amount: number) {
    const s = 256 / this.scorchSize, u = Math.round((x - this.scorchOrigin.x) * s), v = Math.round((z - this.scorchOrigin.y) * s); if (u < 0 || v < 0 || u > 255 || v > 255) return;
    const o = (v * 256 + u) * 4, n = Math.min(95, this.sd[o] + amount); if (n > this.sd[o]) { this.sd[o] = n; this.scorch.needsUpdate = true; }
  }

  /** Flames near the ground leave a burnt patch and drop ash. */
  private markGround(dt: number) {
    let dirty = false; const s = 256 / this.scorchSize;
    for (let i = 0; i < this.n; i++) {
      const y = this.A[i * 4 + 1], f = this.B[i * 4]; if (y > 0.75 || f < 0.04) continue;
      const u = (this.A[i * 4] - this.scorchOrigin.x) * s, v = (this.A[i * 4 + 2] - this.scorchOrigin.y) * s, R = 6 + (0.8 - y) * 4;
      if (Math.random() > 0.25) continue;
      for (let q = 0; q < 10; q++) {
        const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * R, x = Math.round(u + Math.cos(a) * r), z = Math.round(v + Math.sin(a) * r);
        if (x < 0 || z < 0 || x > 255 || z > 255) continue;
        const o = (z * 256 + x) * 4, k = (1 - r / R) * f * dt * 190; this.sd[o] = Math.min(255, this.sd[o] + k * 5 + 1); this.sd[o + 1] = Math.min(255, this.sd[o + 1] + k * 0.7); dirty = true;
      }
    }
    if (dirty) this.scorch.needsUpdate = true;
  }

  private updateLights(dt: number) {
    // merge fires closer than 1.3 m into one light, brightest first
    const lean = new THREE.Vector3(this.wind.x, 0, this.wind.z).setLength(3.5); // keeps a tree's light off its own trunk
    const cl: { p: THREE.Vector3; w: number; k: number; t: number }[] = [];
    for (const b of [...this.burnables].sort((a, c) => c.power - a.power)) {
      const w = (b.power + b.glowing * 0.05) * (b.tall ? 8 : 1); if (w < 0.0004) continue;
      const src = b.power > 0.0004 ? b.fireCenter : b.center, m = cl.find((c) => c.p.distanceTo(src) < 1.3);
      if (m) { m.p.lerp(src, w / (w + m.w)); m.w += w; m.k = Math.max(m.k, b.kind); } else cl.push({ p: b.tall ? src.clone().add(lean) : src.clone(), w, k: b.kind, t: b.power > 0.0004 && !b.tall ? Math.min(b.top, src.y + 0.9) : src.y });
    }
    cl.length = Math.min(cl.length, this.lights.length);
    const st = this.lightState; for (const s of st) s.used = false;
    const free = (c: { p: THREE.Vector3 }) => { let best = -1, bd = 1e9; st.forEach((s, i) => { if (s.used) return; const d = s.power > 0.002 ? s.pos.distanceTo(c.p) : 50 + i; if (d < bd) { bd = d; best = i; } }); return best; };
    const target = [0, 0, 0];
    for (const c of cl) { const i = free(c); st[i].used = true; target[i] = c.w; if (st[i].power < 0.002) st[i].pos.copy(c.p); else st[i].pos.lerp(c.p, Math.min(1, dt * 3)); st[i].kind = c.k; st[i].top += (c.t - st[i].top) * Math.min(1, dt * 2); }
    const t = this.time;
    this.lights.forEach((l, i) => {
      const s = st[i]; s.power += (target[i] - s.power) * Math.min(1, dt * 5);
      const D = Math.max(0.12, Math.sqrt(s.power)), f0 = 1.5 / Math.sqrt(D);  // puffing frequency of a fire of width D
      const fl = 0.62 + 0.34 * noise1(t * f0 * 2.1, 20 + i) + 0.24 * noise1(t * f0 * 5.3, 30 + i) + 0.12 * noise1(t * 17, 40 + i);
      l.intensity = 27 * Math.pow(s.power, 0.72) * fl * this.lightScale;
      const j = 0.1 * D + 0.02, up = Math.min(D, 1.2);
      l.position.set(s.pos.x + (noise1(t * f0 * 2.7, 50 + i) - 0.5) * j * 2 + this.wind.x * 0.1, Math.max(s.pos.y + 0.36 + 0.5 * up, s.top + 0.22 + 0.42 * up) + (noise1(t * f0 * 3.1, 60 + i) - 0.5) * j, s.pos.z + (noise1(t * f0 * 2.3, 70 + i) - 0.5) * j * 2 + this.wind.z * 0.1);
      if (s.power < 0.0005) l.intensity = 0;
      l.color.setRGB(1, 0.43 - 0.05 * s.kind, 0.13 - 0.05 * s.kind);
    });
  }

  heatNear(p: THREE.Vector3) { let q = 0; for (const b of this.burnables) if (b.power > 0.005) q += b.power / Math.max(0.25, b.fireCenter.distanceToSquared(p)); return clamp01(q * 1.2); }

  /** Box that holds every plume with room for the wind to bend it. */
  static plumeBox(ps: Plume[], out: THREE.Box3) { out.makeEmpty(); for (const p of ps) { const r = p.radius * 2.6 + p.height * 0.3; out.expandByPoint(new THREE.Vector3(p.pos.x - r, p.pos.y - 0.2, p.pos.z - r)); out.expandByPoint(new THREE.Vector3(p.pos.x + r, p.pos.y + p.height * 2.4, p.pos.z + r)); } return out; }

  /** Analytic stand-ins, each faded by the object's `plume` weight. */
  plumes(): Plume[] {
    const o: Plume[] = [];
    for (const b of this.burnables) {
      const w = b.power + b.glowing * 0.04; if (!b.active || w < 0.002 || b.plume < 0.02) continue;
      if (b.tall) { const span = Math.min(b.tall, Math.max(2, (b.top - b.fireCenter.y) * 2)), k = Math.min(1, b.power / 5) * b.plume, y = Math.max(b.center.y - b.tall / 2, b.top - span); o.push({ pos: new THREE.Vector3(b.fireCenter.x, y, b.fireCenter.z), radius: (0.5 + 1.3 * k) * Math.sqrt(b.plume), height: (span + 2) * (0.5 + 0.5 * k), smoke: 0.5 * b.plume, dark: 0.55, kind: 0 }); continue; }
      const src = b.power > 0.002 ? b.fireCenter : b.center;
      const r = Math.min(b.size.length() * 0.42, 0.12 + Math.sqrt(w) * 0.42) * Math.sqrt(b.plume), hgt = 0.22 + Math.pow(Math.min(b.power, 3), 0.55) * 1.05;
      o.push({ pos: new THREE.Vector3(src.x, src.y - 0.06, src.z), radius: r, height: Math.max(0.3, hgt) * (0.4 + 0.6 * b.plume), smoke: (0.12 + b.kind * 0.9) * b.plume, dark: 0.35 + b.kind * 0.6, kind: b.kind });
    }
    return o;
  }
}
export type { SolidPrim };
