// Plays sounds: volumes, the room, where things stand, and the looping voices. It knows nothing about machines.
// Browsers only allow sound after a tap, click or key, so nothing is created until then.
import { BASE, engineLoops, meshLoop, pipe, room, hissLoop, crackleLoop, rumbleLoop, ONCE } from './waves.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const LEVELS = { volume: 0.8, machines: 1, tools: 1 };

export class Sound {
  constructor(make) { this.make = make || (() => { const C = globalThis.AudioContext || globalThis.webkitAudioContext; return C ? new C({ latencyHint: 'interactive' }) : null; }); this.bufs = new Map(); this.level = { ...LEVELS }; this.on = true; this.voices = []; this.count = 0; }
  get can() { return !!(this.make && (this.ctx || globalThis.AudioContext || globalThis.webkitAudioContext)) && !this.broken; }
  get live() { return !!this.ctx && this.ctx.state === 'running' && this.on; }
  get now() { return this.ctx.currentTime; }
  // Call from a tap, click or key press.
  wake() {
    if (!this.on || this.broken) return; if (!this.ctx) { try { this.ctx = this.make(); if (!this.ctx) { this.broken = true; return; } this.build(); } catch { this.broken = true; this.ctx = null; return; } }
    if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume?.()?.catch?.(() => {});
  }
  rest() { if (this.ctx?.state === 'running') this.ctx.suspend?.()?.catch?.(() => {}); }
  build() {
    const c = this.ctx, g = (v = 1) => { const n = c.createGain(); n.gain.value = v; return n; };
    this.master = g(0); this.limit = c.createDynamicsCompressor(); Object.entries({ threshold: -10, knee: 8, ratio: 14, attack: 0.003, release: 0.16 }).forEach(([k, v]) => { this.limit[k].value = v; });
    this.limit.connect(this.master); this.master.connect(c.destination);
    this.bus = { machines: g(), tools: g() }; for (const k in this.bus) this.bus[k].connect(this.limit);
    this.wet = c.createConvolver(); this.wet.normalize = false; const sr = c.sampleRate, b = c.createBuffer(2, room(sr, 31).length, sr); b.copyToChannel(room(sr, 31), 0); b.copyToChannel(room(sr, 57), 1); this.wet.buffer = b; this.send = g(0.16); this.send.connect(this.wet); this.wet.connect(this.limit); for (const k in this.bus) this.bus[k].connect(this.send);
    this.setLevels();
  }
  setLevels(l = {}) { Object.assign(this.level, l); if (!this.ctx) return; const t = this.now, to = (p, v) => p.setTargetAtTime(v, t, 0.03); to(this.master.gain, this.on ? this.level.volume ** 1.6 * 1.25 : 0); to(this.bus.machines.gain, this.level.machines ** 1.6); to(this.bus.tools.gain, this.level.tools ** 1.6); }
  setOn(v) { this.on = v; clearTimeout(this.offT); if (v) { this.wake(); this.setLevels(); } else { this.setLevels(); this.offT = setTimeout(() => { if (!this.on) this.rest(); }, 250); } }
  // Samples are worked out the first time they are needed, then kept.
  buf(name, f) { let b = this.bufs.get(name); if (!b) { const a = f(this.ctx.sampleRate); b = this.ctx.createBuffer(1, a.length, this.ctx.sampleRate); b.copyToChannel(a, 0); this.bufs.set(name, b); } return b; }
  loops(key, spec) { if (!this.bufs.has(key + 'exhaust')) { const L = engineLoops(this.ctx.sampleRate, spec); for (const k in L) this.buf(key + k, () => L[k]); } return (k) => this.bufs.get(key + k); }
  // Gets the common ones ready a few at a time, so that the first click is not late.
  warm() { const q = Object.keys(ONCE), next = () => { const k = q.shift(); if (!k || !this.ctx) return; this.buf(k, ONCE[k]); setTimeout(next, 12); }; next(); }

  // One sound, once. at: { g, pan } from Ears.place
  play(name, { gain = 1, rate = 1, at, bus = 'tools', when = 0, vary = 0.05 } = {}) {
    if (!this.live || this.count > 40) return false; const c = this.ctx, s = c.createBufferSource(), g = c.createGain(), v = gain * (at ? at.g : 1); if (v < 0.004) return false;
    s.buffer = this.buf(name, ONCE[name]); s.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * vary); g.gain.value = v; s.connect(g); let o = g; if (at && c.createStereoPanner) { o = c.createStereoPanner(); o.pan.value = at.pan; g.connect(o); }
    o.connect(this.bus[bus]); this.count++; s.onended = () => { this.count--; o.disconnect(); g.disconnect(); }; s.start(this.now + when); this.heard?.(name); return true;
  }
  add(v) { this.voices.push(v); return v; }
}

// A looping sound that costs nothing while it is silent: its nodes exist only between fade-in and fade-out.
export class Voice {
  constructor(S, bus = 'machines') { this.S = S; this.bus = bus; this.n = null; this.quiet = 0; }
  // build(ctx, out) -> object with set(params, t). Called again each time the voice wakes.
  update(p, dt) {
    const S = this.S, want = p && p.gain * (p.at ? p.at.g : 1) > 0.002; if (!S.live) return; if (want) this.quiet = 0; else if (this.n && (this.quiet += dt) > 0.5) this.stop();
    if (!want && !this.n) return; const c = S.ctx, t = c.currentTime;
    if (!this.n) { const out = c.createGain(), pan = c.createStereoPanner ? c.createStereoPanner() : null; out.gain.value = 0; const srcs = [], loop = (b, dest) => { const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.connect(dest); s.start(t, Math.random() * b.duration); srcs.push(s); return s; }, osc = (type, f, dest) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.connect(dest); o.start(t); srcs.push(o); return o; };
      const filt = (type, f, q, dest) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(dest); return b; }, gain = (v, dest) => { const g = c.createGain(); g.gain.value = v; g.connect(dest); return g; };
      this.n = { out, pan, srcs, parts: this.build(out, { loop, osc, filt, gain, c }) }; const o = pan || out; if (pan) out.connect(pan); o.connect(S.bus[this.bus]); }
    const to = (q, v, k = 0.02) => q.setTargetAtTime(v, t, k); to(this.n.out.gain, want ? p.gain * (p.at ? p.at.g : 1) : 0, want ? p.rise || 0.03 : p?.fall || 0.06); if (this.n.pan && p?.at) to(this.n.pan.pan, p.at.pan, 0.05); if (want) this.set(this.n.parts, p, to, t);
  }
  stop() { if (!this.n) return; for (const s of this.n.srcs) { try { s.stop(); } catch { /* already ended */ } s.disconnect(); } (this.n.pan || this.n.out).disconnect(); this.n.out.disconnect(); this.n = null; }
}

// Gas leaving a valve chokes at the speed of sound, which squares off the loudest pulses
const CURVE = new Float32Array(1025).map((_, i) => Math.tanh(((i - 512) / 512) * 1.5) / Math.tanh(1.5));
const clampRate = (r) => clamp(r, 0.002, 12);
// A piston engine. spec: { key, fires, seed, pipe, body: [[Hz, Q, gain]], ... }
export class EngineVoice extends Voice {
  constructor(S, spec) { super(S); this.spec = spec; }
  build(end, { loop, filt, gain, c }) {
    const out = filt('highpass', 32, 0.7, end), S = this.S, q = this.spec, L = S.loops(q.key, q), n = {}, conv = c.createConvolver(); conv.normalize = false; conv.buffer = S.buf(q.key + 'pipe', (sr) => pipe(sr, q.pipe)); 
    n.muffled = gain(0, out); conv.connect(n.muffled); n.bright = filt('lowpass', 1500, 0.5, conv); n.open = gain(0, out); const thin = filt('highpass', 90, 0.6, n.open); n.src = c.createWaveShaper(); n.src.curve = CURVE; n.src.connect(n.bright); n.src.connect(thin); n.fire = gain(0, n.src);
    n.ex = loop(L('exhaust'), n.fire); n.suck = gain(0, out); n.air = filt('bandpass', 420, 0.8, n.suck); n.in = loop(L('intake'), n.air);
    n.mech = gain(0, out); const metal = q.body.map(([f, k, g]) => filt('bandpass', f, k, gain(g, n.mech))); n.tick = loop(L('ticks'), metal[0]); for (const m of metal.slice(1)) n.tick.connect(m);
    n.gear = gain(0, out); n.mesh = loop(S.buf('mesh' + q.teeth, (sr) => meshLoop(sr, q.teeth)), filt('lowpass', 3800, 0.5, n.gear));
    n.bad = gain(0, out); const dull = filt('bandpass', 640, 2.2, n.bad), sharp = filt('bandpass', 1450, 3, n.bad); n.kn = loop(L('knock'), dull); n.kn.connect(sharp);
    n.fan = gain(0, out); n.wind = filt('bandpass', 700, 0.6, n.fan); loop(S.buf('hiss', hissLoop), n.wind);
    n.start = gain(0, out); n.pin = loop(S.buf('mesh52', (sr) => meshLoop(sr, 52, 9)), filt('lowpass', 2600, 0.7, n.start));
    return n;
  }
  // p: rpm as heard (slow motion included), fire 0..1 strength of the exhaust pulse, load 0..1, air 0..1, open 0..1, knock, tick, fan, starter
  set(n, p, to, t) {
    const r = clampRate(p.rpm / BASE), hum = clamp((p.rpm - 150) / 80, 0, 1), sp = clamp(p.rpm / 3000, 0, 2.4); for (const k of ['ex', 'in', 'tick', 'mesh', 'kn']) to(n[k].playbackRate, r, 0.012); to(n.pin.playbackRate, clampRate((p.rpm / BASE) * 2), 0.012);
    if (p.dip) { n.fire.gain.cancelScheduledValues(t); n.fire.gain.setTargetAtTime(p.fire * 0.35 * hum, t, 0.004); n.fire.gain.setTargetAtTime(p.fire * hum, t + p.dip, 0.004); this.dipT = t + p.dip; } else if (t > (this.dipT || 0)) to(n.fire.gain, p.fire * hum, 0.03);
    to(n.muffled.gain, (1 - p.open) * this.spec.loud); to(n.open.gain, p.open * 1.5 + 0.05); to(n.bright.frequency, 1500 + 3200 * p.load + 900 * sp, 0.05);
    to(n.suck.gain, p.air * (0.12 + 0.5 * sp) * hum); to(n.air.frequency, 300 + 380 * sp, 0.05); to(n.mech.gain, hum * p.tick * (0.3 + 0.7 * Math.min(1.4, sp)) * this.spec.rattle); to(n.gear.gain, hum * 0.035 * Math.min(1.5, sp) * this.spec.whine); to(n.bad.gain, hum * p.knock * 1.3);
    to(n.fan.gain, p.fan * Math.min(1.4, sp) ** 2 * 0.3); to(n.wind.frequency, 500 + 700 * sp, 0.05); to(n.start.gain, p.starter * 0.24, 0.02);
  }
}
// Mains hum: iron tugged by the field twice a cycle, and by the slots many times more.
export class Hum extends Voice {
  build(out, { osc, gain, filt }) { const n = { o: [] }; const f = filt('lowpass', 1500, 0.4, out); for (const [m, g] of [[1, 0.25], [2, 1], [4, 0.5], [6, 0.32], [12, 0.12]]) n.o.push([m, osc('sine', 100, gain(g * 0.4, f))]); n.bz = gain(0, out); n.saw = osc('sawtooth', 100, filt('bandpass', 900, 0.8, n.bz)); return n; }
  set(n, p, to) { for (const [m, o] of n.o) to(o.frequency, Math.max(0.5, p.hz * m), 0.02); to(n.saw.frequency, Math.max(0.5, p.hz * 2), 0.02); to(n.bz.gain, p.strain * 0.5, 0.05); }
}
// Small electric motors, fans, winches.
export class Motor extends Voice {
  constructor(S, o = {}, bus) { super(S, bus); this.o = { whine: 1, wind: 0.5, tone: 1400, ...o }; }
  build(out, { osc, gain, filt, loop }) { const n = {}, f = filt('lowpass', this.o.tone, 0.7, gain(0.16 * this.o.whine, out)); n.a = osc('sawtooth', 50, f); n.b = osc('triangle', 100, f); n.w = filt('bandpass', 600, 0.7, gain(this.o.wind, out)); loop(this.S.buf('hiss', hissLoop), n.w); return n; }
  set(n, p, to) { to(n.a.frequency, clamp(p.hz, 1, 4000), 0.02); to(n.b.frequency, clamp(p.hz * 2.02, 1, 6000), 0.02); to(n.w.frequency, clamp(200 + p.hz * 1.6, 100, 3000), 0.04); }
}
// Any looped texture through one filter: sizzle, steam, crackle, rollers.
export class Texture extends Voice {
  constructor(S, kind, type, f, q, bus) { super(S, bus); Object.assign(this, { kind, type, f, q }); }
  build(out, { filt, loop }) { const n = { f: filt(this.type, this.f, this.q, out) }; n.s = loop(this.S.buf(this.kind, { hiss: hissLoop, crackle: crackleLoop, rumble: rumbleLoop }[this.kind]), n.f); return n; }
  set(n, p, to) { if (p.rate) to(n.s.playbackRate, p.rate, 0.03); if (p.f) to(n.f.frequency, p.f, 0.03); }
}
export class Beep extends Voice {
  constructor(S, f, bus = 'tools') { super(S, bus); this.f = f; }
  build(out, { osc, filt }) { osc('square', this.f, filt('lowpass', this.f * 2.2, 0.5, out)); return {}; }
  set() {}
}
