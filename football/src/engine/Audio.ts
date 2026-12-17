import { clamp } from '../core/math';

/**
 * Fully procedural WebAudio engine: no samples are loaded. Crowd bed is
 * filtered brown noise with excitement-driven swell + chant modulation; impacts
 * are synthesised from noise bursts and inharmonic partials.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private crowdGain!: GainNode;
  private crowdFilter!: BiquadFilterNode;
  private chantGain!: GainNode;
  private chantFilter!: BiquadFilterNode;
  private rainGain!: GainNode;
  private noiseBuf!: AudioBuffer;
  private excitement = 0.2;
  private targetExcitement = 0.2;
  private chantPhase = 0;
  private crowdLevel = 1;
  muted = false;

  /** Must be called from a user gesture. */
  init(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.9;
    this.sfx.connect(this.master);

    // Brown noise buffer (3 s, looped).
    const len = ctx.sampleRate * 3;
    this.noiseBuf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = this.noiseBuf.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      }
    }

    const crowdSrc = ctx.createBufferSource();
    crowdSrc.buffer = this.noiseBuf;
    crowdSrc.loop = true;
    this.crowdFilter = ctx.createBiquadFilter();
    this.crowdFilter.type = 'bandpass';
    this.crowdFilter.frequency.value = 600;
    this.crowdFilter.Q.value = 0.6;
    this.crowdGain = ctx.createGain();
    this.crowdGain.gain.value = 0;
    crowdSrc.connect(this.crowdFilter).connect(this.crowdGain).connect(this.master);
    crowdSrc.start();

    // Chant layer: narrower band, amplitude-modulated in update().
    const chantSrc = ctx.createBufferSource();
    chantSrc.buffer = this.noiseBuf;
    chantSrc.loop = true;
    chantSrc.playbackRate.value = 1.3;
    this.chantFilter = ctx.createBiquadFilter();
    this.chantFilter.type = 'bandpass';
    this.chantFilter.frequency.value = 420;
    this.chantFilter.Q.value = 3.5;
    this.chantGain = ctx.createGain();
    this.chantGain.gain.value = 0;
    chantSrc.connect(this.chantFilter).connect(this.chantGain).connect(this.master);
    chantSrc.start();

    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = this.noiseBuf;
    rainSrc.loop = true;
    rainSrc.playbackRate.value = 2.5;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 2500;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    rainSrc.connect(rainFilter).connect(this.rainGain).connect(this.master);
    rainSrc.start();
  }

  get ready(): boolean {
    return this.ctx !== null;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  /** 0 = silent, 1 = full stadium. */
  setCrowdLevel(level: number): void {
    this.crowdLevel = level;
  }

  setRain(intensity: number): void {
    if (!this.ctx) return;
    this.rainGain.gain.setTargetAtTime(intensity * 0.12, this.ctx.currentTime, 0.5);
  }

  setExcitement(x: number): void {
    this.targetExcitement = clamp(x, 0, 1);
  }

  /** Spike the crowd (goal, near miss, big save). Decays back automatically. */
  swell(amount: number): void {
    this.excitement = clamp(Math.max(this.excitement, amount), 0, 1.2);
  }

  update(dt: number): void {
    if (!this.ctx) return;
    this.excitement += (this.targetExcitement - this.excitement) * Math.min(1, dt * 0.6);
    const ex = this.excitement;
    const t = this.ctx.currentTime;
    this.crowdGain.gain.setTargetAtTime((0.05 + ex * 0.32) * this.crowdLevel, t, 0.15);
    this.crowdFilter.frequency.setTargetAtTime(450 + ex * 900, t, 0.2);
    this.chantPhase += dt * 2.1;
    const beat = Math.max(0, Math.sin(this.chantPhase * Math.PI)) ** 3;
    const chantOn = ex < 0.7 ? 1 : 0.3;
    this.chantGain.gain.setTargetAtTime(beat * 0.11 * chantOn * this.crowdLevel, t, 0.04);
    this.chantFilter.frequency.setTargetAtTime(380 + (Math.floor(this.chantPhase) % 4) * 45, t, 0.05);
  }

  private env(gain: GainNode, attack: number, decay: number, peak: number): void {
    const t = this.ctx!.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private noiseBurst(freq: number, q: number, dur: number, peak: number, type: BiquadFilterType = 'bandpass'): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 3;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    src.connect(f).connect(g).connect(this.sfx);
    this.env(g, 0.004, dur, peak);
    src.start(ctx.currentTime, Math.random() * 2);
    src.stop(ctx.currentTime + dur + 0.05);
  }

  /** Boot-to-ball thud: pitch-dropping sine body + leather slap. */
  kick(power: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const p = clamp(power, 0.1, 1);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(150 + p * 60, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(55, ctx.currentTime + 0.12);
    const g = ctx.createGain();
    o.connect(g).connect(this.sfx);
    this.env(g, 0.003, 0.14, 0.5 * p + 0.15);
    o.start();
    o.stop(ctx.currentTime + 0.2);
    this.noiseBurst(1800, 1.2, 0.05, 0.25 * p + 0.05);
  }

  bounce(speed: number): void {
    if (!this.ctx || speed < 1.2) return;
    const v = clamp(speed / 20, 0.05, 1);
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(110, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(60, ctx.currentTime + 0.08);
    const g = ctx.createGain();
    o.connect(g).connect(this.sfx);
    this.env(g, 0.002, 0.09, v * 0.35);
    o.start();
    o.stop(ctx.currentTime + 0.12);
  }

  /** Metallic post clang: inharmonic partials with long decay. */
  post(speed: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const v = clamp(speed / 25, 0.2, 1);
    const partials = [523, 1347, 2210, 3170, 4420];
    partials.forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * (1 + (Math.random() - 0.5) * 0.01);
      const g = ctx.createGain();
      o.connect(g).connect(this.sfx);
      this.env(g, 0.002, 1.4 - i * 0.22, (0.22 * v) / (i + 1));
      o.start();
      o.stop(ctx.currentTime + 1.6);
    });
    this.noiseBurst(3000, 0.8, 0.08, 0.3 * v);
    this.swell(0.8);
  }

  /** Net ripple: soft swishing filtered noise. */
  net(speed: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const v = clamp(speed / 22, 0.25, 1);
    // swish: band-passed noise sweeping down as the mesh stretches
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 2.5;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.1;
    f.frequency.setValueAtTime(5200, ctx.currentTime);
    f.frequency.exponentialRampToValueAtTime(700, ctx.currentTime + 0.45);
    const g = ctx.createGain();
    src.connect(f).connect(g).connect(this.sfx);
    this.env(g, 0.01, 0.55, 0.75 * v);
    src.start(ctx.currentTime, Math.random() * 2);
    src.stop(ctx.currentTime + 0.7);
    // body thump of the net + rattle of the frame
    this.noiseBurst(220, 0.8, 0.3, 0.45 * v, 'lowpass');
    this.noiseBurst(3400, 3, 0.18, 0.12 * v);
  }

  whistle(kind: 'short' | 'long' | 'triple'): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const blasts = kind === 'triple' ? [0, 0.45, 0.9] : [0];
    const len = kind === 'long' || kind === 'triple' ? (kind === 'triple' ? 0.35 : 0.9) : 0.32;
    for (const start of blasts) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = 2900;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 38;
      const lfoG = ctx.createGain();
      lfoG.gain.value = 140;
      lfo.connect(lfoG).connect(o.frequency);
      const g = ctx.createGain();
      g.gain.value = 0;
      o.connect(g).connect(this.sfx);
      const t0 = ctx.currentTime + start;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.16, t0 + 0.02);
      g.gain.setValueAtTime(0.16, t0 + len);
      g.gain.linearRampToValueAtTime(0, t0 + len + 0.05);
      o.start(t0);
      lfo.start(t0);
      o.stop(t0 + len + 0.1);
      lfo.stop(t0 + len + 0.1);
    }
  }

  save(): void {
    if (!this.ctx) return;
    this.noiseBurst(700, 1, 0.12, 0.45);
    this.swell(0.85);
  }

  goal(): void {
    this.swell(1.2);
  }

  ooh(): void {
    this.swell(0.75);
  }

  uiClick(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = 880;
    const g = ctx.createGain();
    o.connect(g).connect(this.sfx);
    this.env(g, 0.002, 0.05, 0.05);
    o.start();
    o.stop(ctx.currentTime + 0.08);
  }
}
