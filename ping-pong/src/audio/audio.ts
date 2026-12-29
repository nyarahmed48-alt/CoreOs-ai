import type { PowerKind } from '../game/power';
import type { HitKind } from '../physics/world';
import { Music } from './music';

/** All sound is synthesised, so there are no audio files. Volume and pitch follow impact speed. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private fx!: GainNode;
  private crowd!: GainNode;
  private wet!: GainNode;
  private noise!: AudioBuffer;
  private murmur!: GainNode;
  volume = 0.8;
  crowdVolume = 0.7;
  musicVolume = 0.45;
  music: Music | null = null;

  /** Browsers only allow audio after a tap or key press. */
  unlock(): void {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const Ctx = window.AudioContext; if (!Ctx) return;
    const c = (this.ctx = new Ctx());
    this.master = c.createGain(); this.fx = c.createGain(); this.crowd = c.createGain(); this.wet = c.createGain();
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5;
    this.master.connect(comp).connect(c.destination);
    const len = c.sampleRate * 2; this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // Arena reverb from a decaying noise impulse.
    const ir = c.createBuffer(2, c.sampleRate * 1.5, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const x = ir.getChannelData(ch); for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.exp(-i / (c.sampleRate * 0.28)); }
    const conv = c.createConvolver(); conv.buffer = ir; this.wet.gain.value = 0.16;
    this.fx.connect(this.master); this.fx.connect(this.wet); this.wet.connect(conv).connect(this.master); this.crowd.connect(this.master);
    this.music = new Music(c, this.noise, this.master);
    // Constant low murmur.
    this.murmur = c.createGain(); this.murmur.gain.value = 0.05; this.murmur.connect(this.crowd);
    for (const [f, q, g] of [[260, 0.7, 1], [520, 1.1, 0.55], [1150, 1.4, 0.18]]) {
      const n = c.createBufferSource(); n.buffer = this.noise; n.loop = true; n.playbackRate.value = 0.7 + Math.random() * 0.3;
      const b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q;
      const v = c.createGain(); v.gain.value = g; const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.13 + Math.random() * 0.3; lg.gain.value = g * 0.3; lfo.connect(lg).connect(v.gain); lfo.start();
      n.connect(b).connect(v).connect(this.murmur); n.start();
    }
    this.apply();
  }
  apply(): void { if (this.ctx) { this.master.gain.value = this.volume; this.crowd.gain.value = this.crowdVolume; this.music!.out.gain.value = this.musicVolume * 0.8; } }
  suspend(on: boolean): void { if (this.ctx) void (on ? this.ctx.suspend() : this.ctx.resume()); }

  private burst(freq: number, q: number, gain: number, dur: number, pan: number, type: BiquadFilterType = 'bandpass', at = 0, out: AudioNode = this.fx, attack = 0.0006): void {
    const c = this.ctx!, t = c.currentTime + at;
    const n = c.createBufferSource(); n.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const p = c.createStereoPanner(); p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
    n.connect(f).connect(g).connect(p).connect(out); n.start(t, Math.random() * 1.5, dur + 0.05);
  }
  private ping(freq: number, gain: number, dur: number, pan: number, drop = 0.9): void {
    const c = this.ctx!, t = c.currentTime;
    const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * drop, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const p = c.createStereoPanner(); p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
    o.connect(g).connect(p).connect(this.fx); o.start(t); o.stop(t + dur + 0.02);
  }

  hit(kind: HitKind, speed: number, x: number, far: boolean): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const v = Math.min(1, 0.12 + speed / 11) * (far ? 0.62 : 1), pan = x * 0.6, up = 1 + Math.min(0.35, speed * 0.02) + (Math.random() - 0.5) * 0.04;
    switch (kind) {
      case 'paddle': // woody "tock": low body, short click
        this.ping(620 * up, v * 0.55, 0.06, pan, 0.72); this.ping(1240 * up, v * 0.25, 0.035, pan); this.burst(2100 * up, 1.2, v * 0.8, 0.022, pan); break;
      case 'table': // brighter, harder "tick"
        this.ping(1650 * up, v * 0.42, 0.045, pan, 0.95); this.ping(2850 * up, v * 0.16, 0.025, pan); this.burst(3600, 1, v * 0.4, 0.012, pan); break;
      case 'tableSide': this.ping(980 * up, v * 0.4, 0.05, pan); this.burst(1800, 1, v * 0.4, 0.02, pan); break;
      case 'net': this.burst(900, 0.6, v * 0.55, 0.13, pan, 'bandpass', 0, this.fx, 0.008); this.burst(3200, 0.8, v * 0.12, 0.07, pan); break;
      case 'frame': this.ping(2300 * up, v * 0.3, 0.16, pan, 0.99); this.burst(3000, 2, v * 0.3, 0.02, pan); break;
      case 'floor': this.ping(430 * up, v * 0.42, 0.06, pan, 0.8); this.burst(1300, 0.9, v * 0.28, 0.02, pan); break;
      case 'barrier': this.ping(190, v * 0.5, 0.09, pan, 0.7); this.burst(500, 0.8, v * 0.4, 0.05, pan); break;
    }
  }
  smash(): void { if (this.ctx) { this.ping(150, 0.5, 0.16, 0, 0.4); this.burst(1500, 0.7, 0.5, 0.05, 0); } }

  get live(): boolean { return this.ctx?.state === 'running'; }

  /** Whoosh plus a character of its own for each special. */
  power(k: PowerKind): void {
    if (this.ctx?.state !== 'running') return;
    this.ping(90, 0.8, 0.4, 0, 0.35); this.burst(k === 'fire' ? 500 : 1400, 0.5, 0.7, 0.5, 0, 'bandpass', 0, this.fx, 0.05);
    if (k === 'fire') this.burst(180, 0.4, 0.9, 0.7, 0, 'lowpass', 0.02, this.fx, 0.04);
    else for (let i = 0; i < 5; i++) setTimeout(() => this.ping(k === 'ghost' ? 900 - i * 90 : 420 + i * 130, 0.13, 0.22, 0, k === 'ghost' ? 0.7 : 1.4), i * 55);
  }
  ready(): void { if (this.ctx?.state === 'running') [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.ping(f, 0.13, 0.16, 0, 1), i * 55)); }
  flame(): void { if (this.ctx?.state === 'running') this.burst(320, 0.4, 0.55, 0.9, 0, 'lowpass', 0, this.crowd, 0.08); }
  /** Cartoon chatter for a speech bubble; every opponent has their own pitch. */
  chatter(pitch: number, n: number): void { if (this.ctx?.state === 'running') for (let i = 0; i < Math.min(9, n); i++) setTimeout(() => this.ping(pitch * (0.85 + Math.random() * 0.4), 0.07, 0.06, 0, 1.15), i * 62); }

  /** Applause and cheering; `level` 0..1 sets size and length. */
  cheer(level: number): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const c = this.ctx, t = c.currentTime, dur = 1.1 + level * 2.4;
    const claps = Math.floor(30 + level * 170);
    for (let i = 0; i < claps; i++) {
      const at = Math.random() ** 1.4 * dur;
      this.burst(900 + Math.random() * 1500, 1.6, (0.03 + Math.random() * 0.06) * (0.5 + level * 0.7) * (1 - at / (dur * 1.15)), 0.018 + Math.random() * 0.02, Math.random() * 1.6 - 0.8, 'bandpass', at, this.crowd);
    }
    // voices: noise through vowel-like bands, swelling up and away
    for (const [f, g] of [[620, 0.3], [1080, 0.2], [2500, 0.05]]) {
      const n = c.createBufferSource(); n.buffer = this.noise; n.loop = true;
      const b = c.createBiquadFilter(); b.type = 'bandpass'; b.Q.value = 2.4; b.frequency.setValueAtTime(f * 0.88, t); b.frequency.linearRampToValueAtTime(f * (1.04 + level * 0.1), t + 0.3); b.frequency.linearRampToValueAtTime(f * 0.86, t + dur);
      const v = c.createGain(); v.gain.setValueAtTime(0.0001, t); v.gain.linearRampToValueAtTime(g * level * 0.75, t + 0.22); v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      n.connect(b).connect(v).connect(this.crowd); n.start(t); n.stop(t + dur + 0.05);
    }
  }
  /** Rising tension as a rally gets long. */
  tension(x: number): void { if (this.ctx) this.murmur.gain.setTargetAtTime(0.05 + 0.11 * Math.min(1, x), this.ctx.currentTime, 0.5); }
  gasp(): void { if (this.ctx?.state === 'running') for (const f of [480, 820]) this.burst(f, 2, 0.16, 0.7, 0, 'bandpass', 0, this.crowd, 0.12); }
  click(): void { if (this.ctx?.state === 'running') { this.ping(1250, 0.12, 0.04, 0); } }
  success(n = 0): void { if (this.ctx?.state === 'running') { this.ping(780 * 1.12 ** Math.min(8, n), 0.2, 0.18, 0, 1); this.ping(1170 * 1.12 ** Math.min(8, n), 0.12, 0.25, 0, 1); } }
}
