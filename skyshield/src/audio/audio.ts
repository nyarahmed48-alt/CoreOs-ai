import * as THREE from 'three';
import type { Game } from '../core/game';
import type { SoundKind, Threat } from '../combat/threats';
import { clamp, rand } from '../core/rng';

const C = 343; // speed of sound m/s

interface EngineVoice { src: AudioBufferSourceNode; osc: OscillatorNode; filt: BiquadFilterNode; gain: GainNode; pan: PannerNode; trem: GainNode; kind: SoundKind; threat?: Threat; base: number }

/** Fully procedural spatial audio (Web Audio API): no sample files are needed. */
export class AudioEngine {
  ctx?: AudioContext; private master!: GainNode; private comp!: DynamicsCompressorNode; private verb!: ConvolverNode; private verbSend!: GainNode;
  private noise!: AudioBuffer; private brown!: AudioBuffer; private engines: EngineVoice[] = []; private engineT = 0;
  private sirenVoices: { osc: OscillatorNode; osc2: OscillatorNode; gain: GainNode; pan: PannerNode }[] = []; private sirenState = 'STANDBY'; private sirenT = 0;
  private ciwsVoices = new Map<number, { gain: GainNode; pan: PannerNode; last: number }>();
  private amb!: { city: GainNode; fire: GainNode; rain: GainNode; wind: GainNode; fireMod: GainNode };
  private evSiren?: { osc: OscillatorNode; gain: GainNode; pan: PannerNode };
  private active = 0; private hq = true;
  constructor(private game: Game) {}

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    // switching apps or locking the phone must silence the sirens
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.ctx?.suspend(); else this.ctx?.resume(); });
    const ctx = new AudioContext({ latencyHint: 'interactive' }); this.ctx = ctx; this.hq = this.game.settings.quality !== 'LOW';
    this.comp = ctx.createDynamicsCompressor(); this.comp.threshold.value = -14; this.comp.ratio.value = 6; this.comp.attack.value = 0.003; this.comp.release.value = 0.25;
    this.master = ctx.createGain(); this.master.gain.value = this.game.settings.volume; this.master.connect(this.comp).connect(ctx.destination);
    // generated impulse response: urban canyon reverb with early reflections
    const len = Math.floor(ctx.sampleRate * (this.hq ? 3.2 : 1.2)); const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) { const t = i / ctx.sampleRate; d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (1 + (t < 0.25 && Math.random() < 0.004 ? 6 : 0)); } }
    this.verb = ctx.createConvolver(); this.verb.buffer = ir; this.verbSend = ctx.createGain(); this.verbSend.gain.value = 0.55; this.verbSend.connect(this.verb).connect(this.master);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const nd = this.noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.brown = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate); const bd = this.brown.getChannelData(0); let last = 0; for (let i = 0; i < bd.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; bd[i] = last * 3.5; }
    // ambience beds
    const bed = (buf: AudioBuffer, type: BiquadFilterType, f: number, q = 0.7) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(this.master); s.start(); return g; };
    const fireMod = ctx.createGain();
    this.amb = { city: bed(this.brown, 'lowpass', 380), fire: bed(this.noise, 'bandpass', 2400, 0.6), rain: bed(this.noise, 'highpass', 1800), wind: bed(this.brown, 'bandpass', 500, 0.4), fireMod };
    // crackle: amplitude-modulate fire bed with random spikes
    // siren towers
    for (const p of this.game.sirens.towers) {
      const osc = ctx.createOscillator(); osc.type = 'sawtooth'; const osc2 = ctx.createOscillator(); osc2.type = 'square'; osc2.detune.value = 7;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; const gain = ctx.createGain(); gain.gain.value = 0;
      const pan = this.panner(p, 260, 0.6); osc.connect(lp); osc2.connect(lp); lp.connect(gain).connect(pan); pan.connect(this.master); gain.connect(this.verbSend);
      osc.start(); osc2.start(); this.sirenVoices.push({ osc, osc2, gain, pan });
    }
    // engine voices (pooled)
    for (let i = 0; i < (this.hq ? 7 : 4); i++) {
      const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true; const osc = ctx.createOscillator(); osc.type = 'sawtooth';
      const filt = ctx.createBiquadFilter(); filt.type = 'bandpass'; const trem = ctx.createGain(); const gain = ctx.createGain(); gain.gain.value = 0; const pan = this.panner(new THREE.Vector3(), 60, 1);
      const og = ctx.createGain(); og.gain.value = 0.4; osc.connect(og).connect(trem); src.connect(filt).connect(trem); trem.connect(gain).connect(pan).connect(this.master);
      src.start(); osc.start(); this.engines.push({ src, osc, filt, gain, pan, trem, kind: 'none', base: 100 });
    }
    // emergency vehicle siren voice
    { const osc = ctx.createOscillator(); osc.type = 'triangle'; const gain = ctx.createGain(); gain.gain.value = 0; const pan = this.panner(new THREE.Vector3(), 40, 1); osc.connect(gain).connect(pan).connect(this.master); gain.connect(this.verbSend); osc.start(); this.evSiren = { osc, gain, pan }; }
  }

  private panner(p: THREE.Vector3, ref: number, roll: number) {
    const pan = this.ctx!.createPanner(); pan.panningModel = this.hq ? 'HRTF' : 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = ref; pan.rolloffFactor = roll; pan.maxDistance = 60000;
    pan.positionX.value = p.x; pan.positionY.value = p.y; pan.positionZ.value = p.z; return pan;
  }
  private delayFor(p: THREE.Vector3) { const d = this.game.camera.position.distanceTo(p); return { d, delay: d / C / Math.max(0.05, this.game.timeScale) }; }

  /** Thunderous detonation: instant flash, sound arrives d/343 s later, distant blasts lose their highs. */
  explosion(p: THREE.Vector3, size: number, mat: string) {
    const ctx = this.ctx; if (!ctx || this.active > 14) return;
    const { d, delay } = this.delayFor(p); if (delay > 25) return;
    const t0 = ctx.currentTime + delay; const loud = clamp(size / 30, 0.2, 2.5);
    const pan = this.panner(p, 40 + size * 6, 0.9); pan.connect(this.master); const send = ctx.createGain(); send.gain.value = 0.6; pan.connect(send).connect(this.verbSend);
    const cutoff = clamp(9000 * Math.exp(-d / 2500), 160, 9000);
    // body
    const n = ctx.createBufferSource(); n.buffer = this.noise; n.playbackRate.value = rand(0.6, 0.9); const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(cutoff, t0); lp.frequency.exponentialRampToValueAtTime(90, t0 + 2 + size * 0.03);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(loud, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.5 + size * 0.05);
    n.connect(lp).connect(g).connect(pan); n.start(t0); n.stop(t0 + 4 + size * 0.06);
    // sub-bass thump
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(70, t0); o.frequency.exponentialRampToValueAtTime(24, t0 + 1.2); const og = ctx.createGain(); og.gain.setValueAtTime(0.0001, t0); og.gain.exponentialRampToValueAtTime(loud * 1.4, t0 + 0.02); og.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.6);
    o.connect(og).connect(pan); o.start(t0); o.stop(t0 + 1.8);
    // near-field crack
    if (d < 1500) { const c = ctx.createBufferSource(); c.buffer = this.noise; const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1500; const cg = ctx.createGain(); cg.gain.setValueAtTime(loud * 0.9, t0); cg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12); c.connect(hp).connect(cg).connect(pan); c.start(t0); c.stop(t0 + 0.15); }
    if (mat === 'gas') { const r = ctx.createBufferSource(); r.buffer = this.brown; const rg = ctx.createGain(); rg.gain.setValueAtTime(0.0001, t0); rg.gain.exponentialRampToValueAtTime(loud * 1.2, t0 + 0.4); rg.gain.exponentialRampToValueAtTime(0.0001, t0 + 7); r.connect(rg).connect(pan); r.start(t0); r.stop(t0 + 7.2); }
    if (mat === 'electric') { const z = ctx.createOscillator(); z.type = 'sawtooth'; z.frequency.value = 120; const zg = ctx.createGain(); zg.gain.setValueAtTime(0.0001, t0); zg.gain.exponentialRampToValueAtTime(0.35, t0 + 0.02); zg.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.2); z.connect(zg).connect(pan); z.start(t0); z.stop(t0 + 1.3); }
    this.active++; setTimeout(() => this.active--, (delay + 3) * 1000);
  }
  collapse(p: THREE.Vector3, h: number) {
    const ctx = this.ctx; if (!ctx) return; const { delay } = this.delayFor(p); const t0 = ctx.currentTime + delay; const dur = 4 + h / 30;
    const pan = this.panner(p, 120, 0.8); pan.connect(this.master); pan.connect(this.verbSend);
    const s = ctx.createBufferSource(); s.buffer = this.brown; s.loop = true; const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(1.6, t0 + 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + 3);
    s.connect(g).connect(pan); s.start(t0); s.stop(t0 + dur + 3.5);
    for (let i = 0; i < 10; i++) { const tt = t0 + rand(0, dur); const c = ctx.createBufferSource(); c.buffer = this.noise; const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = rand(300, 1500); const cg = ctx.createGain(); cg.gain.setValueAtTime(0.5, tt); cg.gain.exponentialRampToValueAtTime(0.0001, tt + 0.4); c.connect(bp).connect(cg).connect(pan); c.start(tt); c.stop(tt + 0.5); }
  }
  launch(p: THREE.Vector3, kind: string) {
    const ctx = this.ctx; if (!ctx) return; const { delay } = this.delayFor(p); const t0 = ctx.currentTime + delay;
    const pan = this.panner(p, 60, 1); pan.connect(this.master); pan.connect(this.verbSend);
    const s = ctx.createBufferSource(); s.buffer = this.noise; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = kind === 'abm' ? 900 : 1600; const g = ctx.createGain();
    const off = kind === 'shorad' ? 0 : 0.6; if (off) { const pop = ctx.createBufferSource(); pop.buffer = this.noise; const pg = ctx.createGain(); pg.gain.setValueAtTime(0.6, t0); pg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3); pop.connect(pg).connect(pan); pop.start(t0); pop.stop(t0 + 0.35); }
    g.gain.setValueAtTime(0.0001, t0 + off); g.gain.exponentialRampToValueAtTime(kind === 'abm' ? 1.6 : 1, t0 + off + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 3.5);
    s.connect(lp).connect(g).connect(pan); s.start(t0 + off); s.stop(t0 + off + 3.6);
  }
  ciws(id: number, p: THREE.Vector3, firing: boolean) {
    const ctx = this.ctx; if (!ctx) return; let v = this.ciwsVoices.get(id);
    if (!v) { const s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.8;
      const am = ctx.createGain(); am.gain.value = 0; const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 75; const lg = ctx.createGain(); lg.gain.value = 0.5; lfo.connect(lg).connect(am.gain);
      const gain = ctx.createGain(); gain.gain.value = 0; const pan = this.panner(p, 80, 1); s.connect(bp).connect(am).connect(gain).connect(pan).connect(this.master); gain.connect(this.verbSend); s.start(); lfo.start();
      v = { gain, pan, last: 0 }; this.ciwsVoices.set(id, v); }
    v.last = ctx.currentTime; if (firing) v.gain.gain.setTargetAtTime(1.3, ctx.currentTime, 0.02);
  }
  sonicBoom(p: THREE.Vector3) {
    const ctx = this.ctx; if (!ctx) return; const { delay } = this.delayFor(p); const t0 = ctx.currentTime + Math.min(delay, 20);
    for (const dt of [0, 0.11]) { const s = ctx.createBufferSource(); s.buffer = this.noise; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2500; const g = ctx.createGain(); g.gain.setValueAtTime(1.8, t0 + dt); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.35); s.connect(lp).connect(g).connect(this.master); g.connect(this.verbSend); s.start(t0 + dt); s.stop(t0 + dt + 0.4); }
  }
  thunder(p: THREE.Vector3) {
    const ctx = this.ctx; if (!ctx) return; const { delay } = this.delayFor(p); const t0 = ctx.currentTime + Math.min(delay, 12);
    const s = ctx.createBufferSource(); s.buffer = this.brown; const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(1.2, t0 + 0.15); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 5); s.connect(g).connect(this.master); g.connect(this.verbSend); s.start(t0); s.stop(t0 + 5.2);
  }
  ui(type: 'click' | 'alert') { const ctx = this.ctx; if (!ctx) return; const o = ctx.createOscillator(); o.frequency.value = type === 'click' ? 1400 : 880; const g = ctx.createGain(); g.gain.setValueAtTime(0.08, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (type === 'click' ? 0.05 : 0.3)); o.connect(g).connect(this.master); o.start(); o.stop(ctx.currentTime + 0.35); }
  speak(text: string) { try { const u = new SpeechSynthesisUtterance(text); u.rate = 0.92; u.pitch = 0.8; u.volume = this.game.settings.volume; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch { /* TTS unavailable */ } }
  setSiren(state: string) { this.sirenState = state; this.sirenT = 0; }

  update(dt: number) {
    const ctx = this.ctx; if (!ctx) return; const g = this.game; const cam = g.camera; const L = ctx.listener; const now = ctx.currentTime;
    this.master.gain.setTargetAtTime(g.settings.volume * (g.paused ? 0.3 : 1), now, 0.1);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    if (L.positionX) { L.positionX.value = cam.position.x; L.positionY.value = cam.position.y; L.positionZ.value = cam.position.z; L.forwardX.value = fwd.x; L.forwardY.value = fwd.y; L.forwardZ.value = fwd.z; L.upX.value = up.x; L.upY.value = up.y; L.upZ.value = up.z; }
    // ambience
    const alt = cam.position.y; const near = clamp(1 - alt / 600, 0, 1);
    this.amb.city.gain.setTargetAtTime(0.25 * near * (g.infra.grid > 0.5 ? 1 : 0.5), now, 0.5);
    this.amb.wind.gain.setTargetAtTime(0.05 + clamp(alt / 3000, 0, 0.25), now, 0.5);
    this.amb.fire.gain.setTargetAtTime(g.fx.heat * 0.5 * (0.6 + Math.random() * 0.8), now, 0.03);
    this.amb.rain.gain.setTargetAtTime(g.sky.raining ? 0.18 : 0, now, 0.5);
    // war sirens: wailing rise/fall (INCOMING), steady tone (ALL CLEAR), short test
    this.sirenT += dt; const st = this.sirenState;
    for (const v of this.sirenVoices) {
      let f = 0, a = 0;
      if (st === 'INCOMING') { f = 330 + 420 * (0.5 - 0.5 * Math.cos(this.sirenT * 2 * Math.PI / 7)); a = this.sirenT < 70 ? 0.9 : 0; }
      else if (st === 'ALLCLEAR') { f = 640; a = this.sirenT < 25 ? 0.7 * clamp(this.sirenT, 0, 1) : 0; }
      else if (st === 'TEST') { f = 330 + 420 * (0.5 - 0.5 * Math.cos(this.sirenT * 2 * Math.PI / 4)); a = this.sirenT < 9 ? 0.8 : 0; }
      v.osc.frequency.setTargetAtTime(Math.max(60, f), now, 0.05); v.osc2.frequency.setTargetAtTime(Math.max(60, f * 1.5), now, 0.05); v.gain.gain.setTargetAtTime(a * 0.5, now, 0.3);
    }
    // CIWS voices fade out when not firing
    for (const v of this.ciwsVoices.values()) if (now - v.last > 0.12) v.gain.gain.setTargetAtTime(0, now, 0.04);
    // engine voices: assign to nearest threats, Doppler shift from radial velocity
    this.engineT -= dt;
    const threats = g.threats.active.filter(t => t.t >= 0 && t.def.sound !== 'none');
    if (this.engineT <= 0) { this.engineT = 0.3; const sorted = threats.sort((a, b) => a.pos.distanceToSquared(cam.position) - b.pos.distanceToSquared(cam.position)); this.engines.forEach((v, i) => { const t = sorted[i]; if (t !== v.threat) { v.threat = t; if (t) this.configure(v, t.def.sound); } }); }
    for (const v of this.engines) {
      const t = v.threat; if (!t || !t.alive) { v.gain.gain.setTargetAtTime(0, now, 0.2); continue; }
      v.pan.positionX.value = t.pos.x; v.pan.positionY.value = t.pos.y; v.pan.positionZ.value = t.pos.z;
      const toL = cam.position.clone().sub(t.pos); const d = toL.length(); const vr = t.vel.dot(toL.normalize());
      const dop = clamp(C / Math.max(40, C - vr), 0.5, 2.2) * Math.max(0.2, g.timeScale);
      v.osc.frequency.setTargetAtTime(v.base * dop, now, 0.05); v.src.playbackRate.setTargetAtTime(clamp(dop, 0.3, 3), now, 0.05);
      const loud = v.kind === 'rocket' || v.kind === 'plasma' ? 1.6 : v.kind === 'turbojet' ? 1.2 : 0.8;
      v.gain.gain.setTargetAtTime(loud * clamp(1 - d / 9000, 0, 1), now, 0.1);
    }
    // emergency vehicle siren (nearest moving unit)
    if (this.evSiren) { let best: { pos: THREE.Vector3 } | undefined, bd = 500; for (const u of g.emergency.units) { if (u.state !== 'enroute' && u.state !== 'transport') continue; const d = u.pos.distanceTo(cam.position); if (d < bd) { bd = d; best = u; } }
      if (best) { this.evSiren.pan.positionX.value = best.pos.x; this.evSiren.pan.positionZ.value = best.pos.z; this.evSiren.osc.frequency.setTargetAtTime(Math.sin(g.time * 9) > 0 ? 960 : 720, now, 0.01); this.evSiren.gain.gain.setTargetAtTime(0.25, now, 0.1); } else this.evSiren.gain.gain.setTargetAtTime(0, now, 0.3); }
  }
  private configure(v: EngineVoice, k: SoundKind) {
    v.kind = k; const ctx = this.ctx!;
    const set: Record<SoundKind, [OscillatorType, number, BiquadFilterType, number, number]> = {
      prop: ['sawtooth', 210, 'bandpass', 2200, 0.5], piston: ['sawtooth', 95, 'bandpass', 900, 0.6], turboprop: ['sawtooth', 120, 'bandpass', 1400, 0.4],
      turbojet: ['sine', 3400, 'bandpass', 2600, 1.2], turbofan: ['sine', 420, 'lowpass', 900, 0.6], rocket: ['sawtooth', 60, 'lowpass', 1400, 0.4], plasma: ['sawtooth', 45, 'lowpass', 500, 0.5], none: ['sine', 1, 'lowpass', 10, 1],
    };
    const [ot, f, ft, ff, q] = set[k]; v.osc.type = ot; v.base = f; v.filt.type = ft; v.filt.frequency.setValueAtTime(ff, ctx.currentTime); v.filt.Q.value = q;
    // propeller tremolo
    v.trem.gain.cancelScheduledValues(ctx.currentTime); v.trem.gain.value = 1;
  }
}
