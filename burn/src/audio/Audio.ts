import { clamp01, noise1 } from '../core/noise';

/** All sound is synthesised: roar, crackle, hiss, night air. No samples to license or load. */
export class FireAudio {
  private ctx?: AudioContext; private master!: GainNode; private roar!: GainNode; private roarF!: BiquadFilterNode; private body!: GainNode; private hiss!: GainNode; private night!: GainNode; private rumble!: GainNode; private pan!: StereoPannerNode;
  private brown!: AudioBuffer; private white!: AudioBuffer; private next = 0; private cricketAt = 0; private t = 0; private mix = { power: 0, glow: 0, dist: 3, pan: 0 }; volume = 0.8; muted = false; nightLevel = 1;

  /** `offline` renders to a buffer instead of the speakers (tools/listen.mjs). */
  start(offline?: OfflineAudioContext) {
    if (this.ctx) { void this.ctx.resume(); return; }
    const c = this.ctx = (offline ?? new AudioContext()) as AudioContext, sr = c.sampleRate, n = sr * 7;
    this.brown = c.createBuffer(2, n, sr); const white = this.white = c.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) { const b = this.brown.getChannelData(ch), w = white.getChannelData(ch); let l = 0; for (let i = 0; i < n; i++) { w[i] = Math.random() * 2 - 1; l = (l + 0.02 * w[i]) / 1.02; b[i] = l * 3.5; } for (let i = 0; i < 4000; i++) { const k = i / 4000; b[i] = b[i] * k + b[n - 4000 + i] * (1 - k); } }
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : this.volume; const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; this.master.connect(comp).connect(c.destination); this.pan = c.createStereoPanner(); this.pan.connect(this.master);
    const loop = (b: AudioBuffer, rate: number, type: BiquadFilterType, f: number, q: number, to: AudioNode) => { const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = rate; const flt = c.createBiquadFilter(); flt.type = type; flt.frequency.value = f; flt.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(flt).connect(g).connect(to); s.start(0, Math.random() * 6); return { g, flt }; };
    const r = loop(this.brown, 1, 'lowpass', 320, 0.4, this.pan); this.roar = r.g; this.roarF = r.flt; this.body = loop(this.brown, 1.7, 'bandpass', 520, 0.6, this.pan).g; this.rumble = loop(this.brown, 0.45, 'lowpass', 75, 0.9, this.master).g; this.hiss = loop(white, 0.8, 'highpass', 4200, 0.3, this.pan).g; this.night = loop(this.brown, 0.8, 'lowpass', 420, 0.2, this.master).g; this.next = c.currentTime;
  }
  setMuted(m: boolean) { this.muted = m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.1); }

  /** One wood crack: a very short noise burst through a resonant band. */
  private crack(when: number, loud: number, big: boolean) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner(), len = big ? 0.05 + Math.random() * 0.05 : 0.004 + Math.random() * 0.014; s.buffer = this.brown; s.playbackRate.value = 9 + Math.random() * 9; f.type = 'bandpass'; f.frequency.value = big ? 500 + Math.random() * 900 : 1500 + Math.random() * 4800; f.Q.value = 0.7 + Math.random() * 2.2; p.pan.value = Math.max(-1, Math.min(1, this.mix.pan + (Math.random() - 0.5) * 0.7)); g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(loud, when + 0.0008); g.gain.exponentialRampToValueAtTime(1e-4, when + len); s.connect(f).connect(g).connect(p).connect(this.master); s.start(when, Math.random() * 6, len + 0.02);
  }
  private cricket(when: number) { const c = this.ctx!, p = c.createStereoPanner(), f = 4100 + Math.random() * 500, v = 0.006 + Math.random() * 0.008; p.pan.value = Math.random() * 2 - 1; p.connect(this.master); for (let k = 0, n = 2 + Math.floor(Math.random() * 3); k < n; k++) { const o = c.createOscillator(), g = c.createGain(), t = when + k * 0.062; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.012); g.gain.linearRampToValueAtTime(0, t + 0.045); o.connect(g).connect(p); o.start(t); o.stop(t + 0.05); } }
  /** A filtered burst of noise shaped by [time, level] points; the filter glides from f0 to f1. */
  private puff(type: BiquadFilterType, f0: number, f1: number, q: number, env: [number, number][]) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime, end = env[env.length - 1][0], s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.white; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + end);
    g.gain.setValueAtTime(0, t); for (const [a, v] of env) g.gain.linearRampToValueAtTime(v, t + a); s.connect(f).connect(g).connect(this.master); s.start(t, Math.random() * 5, end + 0.02);
  }
  /** Match head dragged over the strip, then the flare as it catches. */
  strike() {
    if (!this.ctx) return; const t = this.ctx.currentTime; this.puff('bandpass', 2300, 4300, 0.9, [[0.015, 0.2], [0.08, 0.13], [0.15, 0.24], [0.22, 0.05], [0.25, 0]]); for (let i = 0; i < 16; i++) this.crack(t + i * 0.013 + Math.random() * 0.006, 0.07, false);
    this.puff('bandpass', 1500, 5200, 0.5, [[0.19, 0], [0.24, 0.42], [0.36, 0.2], [0.62, 0.07], [1, 0]]); this.puff('lowpass', 420, 150, 0.7, [[0.2, 0], [0.26, 0.5], [0.5, 0]]);
  }
  toss() { this.puff('bandpass', 500, 1500, 0.8, [[0.1, 0.02], [0.2, 0.11], [0.32, 0]]); }
  tick(v: number) { if (this.ctx) this.crack(this.ctx.currentTime, Math.min(0.12, 0.03 + v * 0.03), false); }
  sizzle() { this.puff('highpass', 3200, 6400, 0.4, [[0.02, 0.16], [0.12, 0.09], [0.4, 0]]); }
  steam(v: number) { if (!this.ctx) return; const g = this.hiss.gain, t = this.ctx.currentTime; g.setValueAtTime(Math.min(0.3, 0.05 + v * 0.02), t); g.setTargetAtTime(0, t + 0.15, 0.5); }

  update(dt: number, o: { power: number; glow: number; kind: number; dist: number; pan: number; wind: number }) {
    const c = this.ctx; if (!c || (c.state !== 'running' && c instanceof AudioContext)) return; this.t += dt; this.mix = o; const at = clamp01(1.6 / Math.max(0.8, o.dist)), P = Math.min(3, o.power), now = c.currentTime, set = (g: AudioParam, v: number) => g.setTargetAtTime(v, now, 0.12), fl = 0.6 + 0.8 * noise1(this.t * 3.1, 90);
    this.pan.pan.setTargetAtTime(o.pan, now, 0.1); set(this.roar.gain, Math.pow(P, 0.6) * 0.75 * at * fl); set(this.roarF.frequency, 180 + 420 * Math.sqrt(P) * fl); set(this.body.gain, Math.pow(P, 0.5) * 0.3 * at * (0.5 + 0.9 * noise1(this.t * 7, 91))); set(this.rumble.gain, clamp01(P - 0.45) * 0.9 * Math.sqrt(at)); set(this.night.gain, 0.045 + 0.09 * o.wind * noise1(this.t * 0.5, 92));
    const rate = (Math.min(1, o.power * 4) * 26 + Math.min(1, o.glow * 6) * 3) * (1 - 0.75 * o.kind);
    if (this.next < now) this.next = now; while (rate > 0.05 && this.next < now + 0.12) { this.next += -Math.log(1 - Math.random() * 0.999) / rate; const big = Math.random() < 0.05; this.crack(this.next, (big ? 0.4 : 0.05 + 0.3 * Math.random() ** 4) * at, big); }
    if (this.nightLevel > 0 && now > this.cricketAt) { this.cricketAt = now + 0.35 + Math.random() * 1.6; this.cricket(now + 0.05); }
  }
}
