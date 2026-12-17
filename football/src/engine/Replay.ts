import * as THREE from 'three';

/**
 * Anything that wants to appear in instant replays implements this. Frames are
 * stored as flat float arrays inside a ring buffer; `apply` interpolates.
 */
export interface ReplaySource {
  readonly size: number;
  write(buf: Float32Array, off: number): void;
  apply(a: Float32Array, aOff: number, b: Float32Array, bOff: number, t: number): void;
}

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();

/** Records local position + quaternion of a list of Object3Ds (ball, rig bones). */
export class TransformListSource implements ReplaySource {
  readonly size: number;
  constructor(private readonly objects: THREE.Object3D[], private readonly withScaleVisibility = false) {
    this.size = objects.length * (this.withScaleVisibility ? 8 : 7);
  }
  write(buf: Float32Array, off: number): void {
    let o = off;
    for (const obj of this.objects) {
      buf[o++] = obj.position.x;
      buf[o++] = obj.position.y;
      buf[o++] = obj.position.z;
      buf[o++] = obj.quaternion.x;
      buf[o++] = obj.quaternion.y;
      buf[o++] = obj.quaternion.z;
      buf[o++] = obj.quaternion.w;
      if (this.withScaleVisibility) buf[o++] = obj.visible ? 1 : 0;
    }
  }
  apply(a: Float32Array, ao: number, b: Float32Array, bo: number, t: number): void {
    let oa = ao, ob = bo;
    for (const obj of this.objects) {
      obj.position.set(
        a[oa]! + (b[ob]! - a[oa]!) * t,
        a[oa + 1]! + (b[ob + 1]! - a[oa + 1]!) * t,
        a[oa + 2]! + (b[ob + 2]! - a[oa + 2]!) * t,
      );
      qa.set(a[oa + 3]!, a[oa + 4]!, a[oa + 5]!, a[oa + 6]!);
      qb.set(b[ob + 3]!, b[ob + 4]!, b[ob + 5]!, b[ob + 6]!);
      obj.quaternion.slerpQuaternions(qa, qb, t);
      oa += 7;
      ob += 7;
      if (this.withScaleVisibility) {
        obj.visible = (t < 0.5 ? a[oa]! : b[ob]!) > 0.5;
        oa++;
        ob++;
      }
    }
  }
}

/** Records a raw float array (e.g. cloth vertex positions) and lerps it. */
export class FloatArraySource implements ReplaySource {
  readonly size: number;
  constructor(private readonly data: Float32Array, private readonly onApply: () => void) {
    this.size = data.length;
  }
  write(buf: Float32Array, off: number): void {
    buf.set(this.data, off);
  }
  apply(a: Float32Array, ao: number, b: Float32Array, bo: number, t: number): void {
    const d = this.data;
    for (let i = 0; i < d.length; i++) d[i] = a[ao + i]! + (b[bo + i]! - a[ao + i]!) * t;
    this.onApply();
  }
}

/**
 * Ring-buffer recorder with interpolated, variable-speed playback.
 */
export class ReplaySystem {
  private sources: ReplaySource[] = [];
  private frameSize = 0;
  private buffer = new Float32Array(0);
  private times = new Float32Array(0);
  private capacity: number;
  private head = 0;
  private count = 0;
  private time = 0;
  private recordAcc = 0;
  playing = false;
  speed = 0.5;
  private playT = 0;
  private playStart = 0;
  private playEnd = 0;
  private scratchA = new Float32Array(0);

  constructor(private readonly seconds = 10, private readonly hz = 60) {
    this.capacity = Math.ceil(seconds * hz);
  }

  setSources(sources: ReplaySource[]): void {
    this.sources = sources;
    this.frameSize = sources.reduce((s, src) => s + src.size, 0);
    this.buffer = new Float32Array(this.frameSize * this.capacity);
    this.times = new Float32Array(this.capacity);
    this.scratchA = new Float32Array(this.frameSize);
    this.head = 0;
    this.count = 0;
    this.time = 0;
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
  }

  /** Call from the fixed tick while live. */
  record(dt: number): void {
    if (this.playing || this.frameSize === 0) return;
    this.time += dt;
    this.recordAcc += dt;
    if (this.recordAcc < 1 / this.hz) return;
    this.recordAcc = 0;
    let off = this.head * this.frameSize;
    for (const s of this.sources) {
      s.write(this.buffer, off);
      off += s.size;
    }
    this.times[this.head] = this.time;
    this.head = (this.head + 1) % this.capacity;
    this.count = Math.min(this.count + 1, this.capacity);
  }

  get available(): number {
    if (this.count < 2) return 0;
    return this.time - this.times[this.indexOf(0)]!;
  }

  private indexOf(i: number): number {
    // i = 0 oldest
    return (this.head - this.count + i + this.capacity * 2) % this.capacity;
  }

  /** Snapshot current live state so it can be restored after playback. */
  private saveLive(): void {
    let off = 0;
    for (const s of this.sources) {
      s.write(this.scratchA, off);
      off += s.size;
    }
  }

  private restoreLive(): void {
    let off = 0;
    for (const s of this.sources) {
      s.apply(this.scratchA, off, this.scratchA, off, 0);
      off += s.size;
    }
  }

  start(lastSeconds: number, speed = 0.5): boolean {
    if (this.count < 10) return false;
    this.saveLive();
    this.playing = true;
    this.speed = speed;
    this.playEnd = this.time;
    this.playStart = Math.max(this.times[this.indexOf(0)]!, this.time - lastSeconds);
    this.playT = this.playStart;
    return true;
  }

  stop(): void {
    if (!this.playing) return;
    this.playing = false;
    this.restoreLive();
  }

  get progress(): number {
    return (this.playT - this.playStart) / Math.max(0.001, this.playEnd - this.playStart);
  }

  /** Advance playback; returns false when finished. */
  update(dt: number): boolean {
    if (!this.playing) return false;
    this.playT += dt * this.speed;
    if (this.playT >= this.playEnd) {
      this.stop();
      return false;
    }
    // binary search frame
    let lo = 0, hi = this.count - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (this.times[this.indexOf(mid)]! <= this.playT) lo = mid;
      else hi = mid;
    }
    const ia = this.indexOf(lo), ib = this.indexOf(hi);
    const ta = this.times[ia]!, tb = this.times[ib]!;
    const t = tb > ta ? THREE.MathUtils.clamp((this.playT - ta) / (tb - ta), 0, 1) : 0;
    let oa = ia * this.frameSize, ob = ib * this.frameSize;
    for (const s of this.sources) {
      s.apply(this.buffer, oa, this.buffer, ob, t);
      oa += s.size;
      ob += s.size;
    }
    return true;
  }
}
