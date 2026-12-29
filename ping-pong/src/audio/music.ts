/** Backing music, written by the code as it plays. Layers join as `heat` rises, so the track builds with the rally. */
const CHORDS = [[45, 57, 60, 64], [41, 57, 60, 65], [48, 55, 60, 64], [43, 55, 59, 62]];
const ARP = [0, 2, 1, 3, 2, 1, 3, 2];
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);

export type Track = 'menu' | 'match' | 'arcade';

export class Music {
  readonly out: GainNode;
  private next = 0; private step = 0; private heat = 0; private beatAt = 0;
  want = 0;
  track: Track = 'menu';
  /** Match point: the band drops out and a heartbeat takes over. */
  hush = false;
  constructor(private c: AudioContext, private noise: AudioBuffer, to: AudioNode) { this.out = c.createGain(); this.out.connect(to); }

  private tone(type: OscillatorType, f: number, t: number, d: number, g: number, cut: number, attack = 0.006): void {
    const c = this.c, o = c.createOscillator(), v = c.createGain(), l = c.createBiquadFilter();
    o.type = type; o.frequency.value = f; l.type = 'lowpass'; l.frequency.setValueAtTime(cut, t); l.frequency.exponentialRampToValueAtTime(Math.max(90, cut * 0.35), t + d);
    v.gain.setValueAtTime(0.0001, t); v.gain.linearRampToValueAtTime(g, t + attack); v.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(l).connect(v).connect(this.out); o.start(t); o.stop(t + d + 0.02);
  }
  private hiss(t: number, d: number, g: number, f: number): void {
    const c = this.c, n = c.createBufferSource(), b = c.createBiquadFilter(), v = c.createGain();
    n.buffer = this.noise; b.type = 'highpass'; b.frequency.value = f; v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(0.0001, t + d);
    n.connect(b).connect(v).connect(this.out); n.start(t, Math.random(), d + 0.02);
  }
  private thump(t: number, g: number, from = 130, d = 0.17): void {
    const c = this.c, o = c.createOscillator(), v = c.createGain(); o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(42, t + d * 0.6);
    v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(v).connect(this.out); o.start(t); o.stop(t + d + 0.02);
  }

  /** Call every frame; schedules a little ahead so slow frames never cause gaps. */
  update(): void {
    const now = this.c.currentTime; this.heat += (this.want - this.heat) * 0.02;
    if (this.hush) { if (now > this.beatAt) { this.beatAt = now + 0.86; this.thump(now + 0.03, 0.9, 80, 0.2); this.thump(now + 0.27, 0.6, 70, 0.2); } this.next = 0; return; }
    if (this.next < now) this.next = now + 0.05;
    while (this.next < now + 0.2) { this.play(this.step, this.next); this.next += 60 / (this.track === 'menu' ? 96 : this.track === 'arcade' ? 126 : 112) / 4; this.step = (this.step + 1) % 128; }
  }
  private play(s: number, t: number): void {
    const h = this.heat, a = this.track === 'arcade', menu = this.track === 'menu', i = s % 16, ch = CHORDS[Math.floor(s / 16) % 4];
    if (i === 0) for (const n of ch.slice(1)) this.tone('sawtooth', hz(n), t, 2.2, menu ? 0.035 : 0.022, 700 + h * 900, 0.5);
    if (menu) { if (i % 4 === 2) this.tone('triangle', hz(ch[1 + (s >> 2) % 3] + 12), t, 0.5, 0.06, 2200); if (i === 0) this.thump(t, 0.25); return; }
    if (i % 4 === 0) this.thump(t, 0.34 + 0.16 * h);
    if (a ? i % 4 === 2 || i % 8 === 7 : i % 8 === 6 || i === 3 || i === 10) this.tone(a ? 'square' : 'sawtooth', hz(ch[0] - (i === 14 ? 0 : 12)), t, 0.2, 0.13, 420 + 700 * h);
    if (h > 0.18 && i % 4 === 2) this.hiss(t, 0.05, 0.05, 7500);
    if (h > 0.4 && i % 8 === 4) { this.hiss(t, 0.13, 0.11, 1800); this.thump(t, 0.12, 240, 0.08); }
    if ((a || h > 0.6) && (a ? h > 0.12 || i % 2 === 0 : i % 2 === 0)) this.tone(a ? 'square' : 'triangle', hz(ch[ARP[(s >> (a ? 0 : 1)) % 8]] + 12), t, 0.11, 0.018 + 0.04 * h, 1500 + 3200 * h);
    if (h > 0.8 && i % 2 === 1) this.hiss(t, 0.025, 0.035, 9000);
  }
}
