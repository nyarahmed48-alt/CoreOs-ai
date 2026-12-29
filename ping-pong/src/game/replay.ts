import { clone, lerpV, type V3 } from '../physics/vec';

export interface Frame { t: number; ball: V3; spin: V3; you: V3; youN: V3; them: V3; themN: V3 }

/** Ring buffer of recent play, sampled at 120 Hz, played back in slow motion. */
export class Replay {
  private buf: Frame[] = [];
  private t = 0; private end = 0;
  private hits: number[] = [];
  playing = false;
  speed = 0.35;
  record(f: Omit<Frame, 't'>, t: number): void {
    const l = this.buf[this.buf.length - 1];
    if (l && t - l.t < 1 / 120) return;
    this.buf.push({ t, ball: clone(f.ball), spin: clone(f.spin), you: clone(f.you), youN: clone(f.youN), them: clone(f.them), themN: clone(f.themN) });
    if (this.buf.length > 900) this.buf.shift();
  }
  clear(): void { this.buf.length = 0; this.hits.length = 0; this.playing = false; }
  /** Note a paddle hit, so the replay can be cut around the last shots and not the empty seconds after. */
  mark(t: number): void { this.hits.push(t); }
  start(): boolean {
    if (this.buf.length < 60) return false;
    const n = this.hits.length, last = this.buf[this.buf.length - 1].t, hit = n ? this.hits[n - 1] : last - 0.7;
    this.end = Math.min(last, hit + 0.7); this.t = Math.max(this.buf[0].t, (n > 1 ? Math.max(this.hits[n - 2], hit - 1.1) : hit) - 0.25); this.playing = true; return true;
  }
  stop(): void { this.playing = false; }
  /** Next interpolated frame, or null when finished. */
  advance(dt: number): Frame | null {
    this.t += dt * this.speed;
    if (this.t >= this.end) { this.playing = false; return null; }
    let i = this.buf.length - 1; while (i > 0 && this.buf[i - 1].t > this.t) i--;
    const b = this.buf[i], a = this.buf[Math.max(0, i - 1)], f = b.t > a.t ? Math.max(0, Math.min(1, (this.t - a.t) / (b.t - a.t))) : 1;
    // A new ball appearing is a cut, not a flight.
    const jump = Math.hypot(a.ball.x - b.ball.x, a.ball.y - b.ball.y, a.ball.z - b.ball.z) > 0.6;
    return { t: this.t, ball: jump ? clone(b.ball) : lerpV(a.ball, b.ball, f), spin: b.spin, you: lerpV(a.you, b.you, f), youN: lerpV(a.youN, b.youN, f), them: lerpV(a.them, b.them, f), themN: lerpV(a.themN, b.themN, f) };
  }
}
