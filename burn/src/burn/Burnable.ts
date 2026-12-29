import * as THREE from 'three/webgpu';
import { FUELS } from './materials';
import { clamp01, rng } from '../core/noise';

export const COLD = 0, HEATING = 1, SMOKING = 2, IGNITED = 3, FULL = 4, SMOULDER = 5, ASH = 6;
export const AMBIENT = 291;

export interface CellInfo { mat: number; /** where gas leaves the solid, local space */ exit: THREE.Vector3; surface: boolean }

export interface Exposure { pos: THREE.Vector3; power: number; radius: number }

/**
 * A burnable object as a small grid of cells in its own space. The grid is mirrored
 * into a 3D texture so the surface shader can show exactly what each cell is doing.
 */
export class Burnable {
  readonly nx: number; readonly ny: number; readonly nz: number; readonly n: number;
  readonly min: THREE.Vector3; readonly size: THREE.Vector3;
  readonly mat: Uint8Array; readonly state: Uint8Array;
  readonly temp: Float32Array; readonly fuel: Float32Array; readonly wet: Float32Array; readonly peak: Float32Array; readonly ash: Float32Array;
  readonly flame: Float32Array; readonly smoke: Float32Array;
  readonly exitW: Float32Array;       // world exit points
  readonly live: number[] = [];       // indices of non-empty cells
  private readonly surface: Uint8Array;
  private readonly rnd: Float32Array;
  private readonly heat: Float32Array;
  readonly texture: THREE.Data3DTexture;
  readonly tex: Uint8Array;
  readonly object: THREE.Object3D;
  readonly center = new THREE.Vector3();
  private readonly posW: Float32Array;
  private local: Float32Array;
  /** summary, refreshed every step */
  power = 0; glowing = 0; readonly fireCenter = new THREE.Vector3(); top = 0; kind = 0;
  active = false;
  moistureScale = 1;
  /** scales the summary power; a whole tree would otherwise outshine everything */ gain = 1; /** its fire spans this much height, for tall things */ tall = 0;
  /** 1 while the simple plume stands in for the gas simulation */ plume = 1;
  /** keeps this fraction of fuel alive: used by the endless campfire */
  endless = false;

  constructor(object: THREE.Object3D, box: THREE.Box3, readonly cell: number, sample: (p: THREE.Vector3) => CellInfo | null, seed = 1) {
    this.object = object;
    const d = box.getSize(new THREE.Vector3());
    this.nx = Math.max(1, Math.ceil(d.x / cell)); this.ny = Math.max(1, Math.ceil(d.y / cell)); this.nz = Math.max(1, Math.ceil(d.z / cell));
    const n = this.n = this.nx * this.ny * this.nz;
    this.size = new THREE.Vector3(this.nx, this.ny, this.nz).multiplyScalar(cell);
    this.min = box.getCenter(new THREE.Vector3()).addScaledVector(this.size, -0.5);
    const F = () => new Float32Array(n);
    this.mat = new Uint8Array(n); this.state = new Uint8Array(n); this.surface = new Uint8Array(n);
    this.temp = F().fill(AMBIENT); this.fuel = F(); this.wet = F(); this.peak = F().fill(AMBIENT); this.ash = F();
    this.flame = F(); this.smoke = F(); this.rnd = F(); this.heat = F();
    this.exitW = new Float32Array(n * 3); this.posW = new Float32Array(n * 3); this.local = new Float32Array(n * 6);
    const r = rng(seed * 7919), p = new THREE.Vector3();
    for (let z = 0, i = 0; z < this.nz; z++) for (let y = 0; y < this.ny; y++) for (let x = 0; x < this.nx; x++, i++) {
      p.set(x + 0.5, y + 0.5, z + 0.5).multiplyScalar(cell).add(this.min);
      const c = sample(p); if (!c) continue;
      this.mat[i] = c.mat; this.surface[i] = c.surface ? 1 : 0; this.live.push(i); this.rnd[i] = r();
      this.local.set([p.x, p.y, p.z, c.exit.x, c.exit.y, c.exit.z], i * 6);
    }
    this.tex = new Uint8Array(n * 4);
    this.texture = new THREE.Data3DTexture(this.tex, this.nx, this.ny, this.nz);
    this.texture.format = THREE.RGBAFormat; this.texture.type = THREE.UnsignedByteType;
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter; this.texture.unpackAlignment = 1;
    this.reset(); this.updateTransform();
  }

  updateTransform() {
    this.object.updateWorldMatrix(true, false);
    const m = this.object.matrixWorld, v = new THREE.Vector3();
    this.center.set(0, 0, 0);
    for (const i of this.live) {
      v.fromArray(this.local, i * 6).applyMatrix4(m).toArray(this.posW, i * 3); this.center.add(v);
      v.fromArray(this.local, i * 6 + 3).applyMatrix4(m).toArray(this.exitW, i * 3);
    }
    this.center.divideScalar(Math.max(1, this.live.length));
    // the neighbour that is *up* in the world, so fire climbs whatever way it lies
    const e = m.elements, s = [1, this.nx, this.nx * this.ny];
    const ax = [Math.abs(e[1]), Math.abs(e[5]), Math.abs(e[9])], k = ax.indexOf(Math.max(...ax)), sg = Math.sign([e[1], e[5], e[9]][k]) || 1;
    this.upAxis = k; this.upStep = s[k] * sg; this.upSign = sg;
  }
  private upAxis = 1; private upStep = 1; private upSign = 1;

  reset(dryness = 1) {
    for (const i of this.live) {
      const F = FUELS[this.mat[i]];
      this.temp[i] = this.peak[i] = AMBIENT; this.fuel[i] = 1; this.state[i] = COLD; this.ash[i] = 0; this.flame[i] = this.smoke[i] = 0;
      this.wet[i] = F.moisture * (0.7 + 0.6 * this.rnd[i]) * dryness * this.moistureScale;
    }
    this.active = false; this.power = this.glowing = 0; this.upload();
  }

  /** Heat everything within `radius` of a world point: lighter, match, falling ember. */
  heatAt(p: THREE.Vector3, radius: number, kelvinPerSec: number, dt: number) {
    let hit = false; const r2 = radius * radius;
    for (const i of this.live) {
      const dx = this.posW[i * 3] - p.x, dy = this.posW[i * 3 + 1] - p.y, dz = this.posW[i * 3 + 2] - p.z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < r2) { this.heat[i] += kelvinPerSec * dt * (1 - d2 / r2) * (this.mat[i] === 5 ? 0.12 : 1); hit = true; }
    }
    if (hit) this.active = true; return hit;
  }

  /** Water: cools, wets and knocks down flame. Returns how much steam it made. */
  wetAt(p: THREE.Vector3, radius: number, amount: number) {
    let steam = 0; const r2 = radius * radius;
    for (const i of this.live) {
      const dx = this.posW[i * 3] - p.x, dy = this.posW[i * 3 + 1] - p.y, dz = this.posW[i * 3 + 2] - p.z;
      if (dx * dx + dy * dy + dz * dz > r2) continue;
      if (this.temp[i] > 380) { steam += (this.temp[i] - 380) / 900; this.temp[i] = Math.max(373, this.temp[i] - 900 * amount); if (this.temp[i] < 520 && this.state[i] >= IGNITED && this.state[i] < ASH) this.state[i] = this.fuel[i] < 0.02 ? ASH : HEATING; }
      this.wet[i] = Math.min(0.9, this.wet[i] + amount * 0.4);
    }
    return steam;
  }

  step(dt: number, exposures: Exposure[], wind: THREE.Vector3) {
    if (!this.active) return;
    const { nx, ny, nz, temp, fuel, wet, flame, smoke, state, mat, heat, rnd, surface } = this;
    const sy = nx, sz = nx * ny, S = [1, -1, sy, -sy, sz, -sz], upS = this.upStep;
    const e = this.object.matrixWorld.elements;
    // wind leans on the downwind neighbour
    const wl = [wind.x * e[0] + wind.y * e[1] + wind.z * e[2], wind.x * e[4] + wind.y * e[5] + wind.z * e[6], wind.x * e[8] + wind.y * e[9] + wind.z * e[10]];
    const push = S.map((s, q) => { const a = q >> 1, sg = q & 1 ? -1 : 1; let w = 0.34 + Math.max(-0.2, wl[a] * sg * 0.09); if (s === upS) w = 1.15; else if (s === -upS) w = 0.12; return Math.max(0.05, w); });
    let hotAny = false, power = 0, glow = 0, cx = 0, cy = 0, cz = 0, top = -1e9, kindSum = 0;

    // flame heat handed to neighbours, stronger upward, reaching two cells up
    for (const i of this.live) {
      const f = flame[i]; if (f < 0.02) continue;
      const x = i % nx, y = ((i / nx) | 0) % ny, z = (i / sz) | 0;
      const ok = [x < nx - 1, x > 0, y < ny - 1, y > 0, z < nz - 1, z > 0];
      for (let q = 0; q < 6; q++) if (ok[q] && mat[i + S[q]]) heat[i + S[q]] += f * push[q] * FUELS[mat[i + S[q]]].heatRate * dt;
      const a = [x, y, z][this.upAxis], lim = [nx, ny, nz][this.upAxis];
      for (let s = 2; s <= 5; s++) { const b = a + s * this.upSign; if (b < 0 || b >= lim) break; const j = i + upS * s; if (mat[j]) heat[j] += f * 0.62 / s * 2 * FUELS[mat[j]].heatRate * dt * 0.6; }
    }
    for (const i of this.live) {
      const F = FUELS[mat[i]], x = i % nx, y = ((i / nx) | 0) % ny, z = (i / sz) | 0;
      let t = temp[i], c = 0, open = surface[i] ? 1 : 0;
      const near = (j: number) => { if (mat[j]) { c += (temp[j] - t) * (F.interior && state[j] >= IGNITED && state[j] < ASH ? 2.6 : 1); if (F.interior && fuel[j] < 0.42) open = 1; } };
      if (x < nx - 1) near(i + 1); if (x > 0) near(i - 1); if (y < ny - 1) near(i + sy); if (y > 0) near(i - sy); if (z < nz - 1) near(i + sz); if (z > 0) near(i - sz);
      let h = heat[i]; heat[i] = 0;
      if (surface[i]) for (const x of exposures) {
        const dx = this.posW[i * 3] - x.pos.x, dy = this.posW[i * 3 + 1] - x.pos.y, dz = this.posW[i * 3 + 2] - x.pos.z, d2 = dx * dx + dy * dy + dz * dz + x.radius * x.radius;
        h += x.power / (12.57 * d2) * F.heatRate * 0.5 * dt;
      }
      // wetter fuel heats slowly; everything saturates near flame temperature
      h *= Math.max(0, 1 - (t - AMBIENT) / 1050) / (1 + wet[i] * 7);
      t += h + c * F.conduct * dt;
      if (wet[i] > 0 && t > 368) { const ev = Math.min(wet[i], (t - 368) * 0.0022 * dt * 10); wet[i] -= ev; t = Math.max(368, t - ev * 900); }
      const burning = state[i] === IGNITED || state[i] === FULL;
      t -= (t - AMBIENT) * (surface[i] ? 0.034 : 0.006) * dt * (burning || state[i] === SMOULDER ? 0.4 : 1);

      let fl = 0, sm = 0;
      if (F.flame > 0 && state[i] !== ASH) {
        const ign = F.ignite + (rnd[i] - 0.5) * 90;
        if (!burning && state[i] !== SMOULDER) {
          state[i] = t < 330 ? COLD : t < F.pyrolysis ? HEATING : SMOKING;
          if (t > 368 && wet[i] > 0.01) sm += F.smoulder * 0.8;
          if (state[i] === SMOKING) { sm += F.smoulder * clamp01((t - F.pyrolysis) / 90) * (surface[i] ? 1 : 0.2); fuel[i] -= 0.004 * dt; }
          if (t > ign && open && wet[i] < 0.12) state[i] = IGNITED;
        }
        if (state[i] === IGNITED || state[i] === FULL) {
          const rate = dt / F.burn * (0.65 + 0.7 * rnd[i]);
          fuel[i] -= this.endless ? rate * 0.4 * clamp01((fuel[i] - 0.34 - rnd[i] * 0.12) * 6) : rate;
          const grow = clamp01((1 - fuel[i]) * F.burn / Math.min(6, F.burn * 0.3)), fade = clamp01((fuel[i] - 0.18) / 0.3);
          fl = F.flame * (0.3 + 0.7 * grow) * fade * (surface[i] ? 1 : 0.7);
          sm = F.smoke * (0.4 + 0.6 * fade);
          if (grow > 0.95) state[i] = FULL;
          t += (1080 + rnd[i] * 120 - t) * Math.min(1, dt * 0.9);
          if (fuel[i] < 0.18) state[i] = SMOULDER;
          if (t < 480) state[i] = SMOKING;
        } else if (state[i] === SMOULDER) {
          fuel[i] = Math.max(0, fuel[i] - 0.18 * dt / F.coal * (0.5 + rnd[i]));
          const k = fuel[i] / 0.18; t += ((790 + 330 * k + rnd[i] * 130) - t) * Math.min(1, dt * 0.35);
          sm = F.smoulder * 0.55 * (0.3 + k); this.ash[i] = Math.min(1, this.ash[i] + dt / F.coal * (0.2 + rnd[i] * 0.6)); glow += k;
          if (fuel[i] <= 0) state[i] = ASH;
        }
      } else if (state[i] === ASH) { if (t > 420) sm = F.smoulder * 0.15 * clamp01((t - 420) / 300); this.ash[i] = Math.min(1, this.ash[i] + dt * 0.004); }
      if (F.flame === 0) { this.ash[i] = clamp01(this.ash[i] + clamp01((t - 620) / 300) * dt * 0.04); }
      temp[i] = t; if (t > this.peak[i]) this.peak[i] = t;
      flame[i] = fl; smoke[i] = sm;
      if (fl > 0.02) { power += fl; cx += this.exitW[i * 3] * fl; cy += this.exitW[i * 3 + 1] * fl; cz += this.exitW[i * 3 + 2] * fl; kindSum += F.kind * fl; if (this.exitW[i * 3 + 1] > top) top = this.exitW[i * 3 + 1]; }
      if (t > 315 || fl > 0) hotAny = true;
    }
    this.power = power * this.cell * this.cell * this.gain; this.glowing = glow * this.cell * this.cell * this.gain; this.top = top;
    if (power > 0) { this.fireCenter.set(cx / power, cy / power, cz / power); this.kind = kindSum / power; }
    this.active = hotAny;
  }

  /** r temperature, g char, b ash, a peak temperature. */
  upload() {
    const d = this.tex, { nx, ny, nz } = this;
    for (const i of this.live) {
      const o = i * 4;
      d[o] = Math.min(255, Math.max(0, (this.temp[i] - AMBIENT) / 1100 * 255));
      const scorch = clamp01((this.peak[i] - 430) / 260) * 0.42;
      d[o + 1] = 255 * clamp01(Math.max(scorch, 1 - this.fuel[i] * 1.02));
      d[o + 2] = 255 * this.ash[i];
      d[o + 3] = Math.min(255, (this.peak[i] - AMBIENT) / 1100 * 255);
    }
    // bleed into empty cells so linear filtering at the surface stays correct
    if (!this.bleed) {
      const b: number[] = [];
      for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) {
        if (this.mat[i]) continue; let best = -1, bd = 1e9;
        for (let c = -2; c <= 2; c++) for (let q = -2; q <= 2; q++) for (let a = -2; a <= 2; a++) {
          const X = x + a, Y = y + q, Z = z + c; if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
          const j = X + Y * nx + Z * nx * ny, dd = a * a + q * q + c * c; if (this.mat[j] && dd < bd) { bd = dd; best = j; }
        }
        if (best >= 0) b.push(i, best);
      }
      this.bleed = Int32Array.from(b);
    }
    for (let q = 0; q < this.bleed.length; q += 2) { const a = this.bleed[q] * 4, b = this.bleed[q + 1] * 4; d[a] = d[b]; d[a + 1] = d[b + 1]; d[a + 2] = d[b + 2]; d[a + 3] = d[b + 3]; }
    this.texture.needsUpdate = true;
  }
  private bleed?: Int32Array;
}
