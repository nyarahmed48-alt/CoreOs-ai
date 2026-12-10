// Procedural audio (WebAudio). All sounds are synthesised here; no recordings are used.
const PROFILES = {
  i4: { cyl: 4, saw: 0.5, sq: 0.25, cut: 1.0, burble: 0.05, gain: 0.8 },
  i4t: { cyl: 4, saw: 0.55, sq: 0.3, cut: 1.2, burble: 0.08, gain: 0.85, turbo: 0.25 },
  i6: { cyl: 6, saw: 0.6, sq: 0.2, cut: 1.3, burble: 0.05, gain: 0.85, turbo: 0.2 },
  v8na: { cyl: 8, saw: 0.6, sq: 0.55, cut: 0.8, burble: 0.35, gain: 1.0 },
  v8tt: { cyl: 8, saw: 0.6, sq: 0.45, cut: 0.95, burble: 0.28, gain: 1.0, turbo: 0.3 },
  v10: { cyl: 10, saw: 0.7, sq: 0.3, cut: 1.6, burble: 0.12, gain: 1.0 },
  v12: { cyl: 12, saw: 0.5, sq: 0.2, cut: 1.4, burble: 0.04, gain: 0.8 },
  diesel: { cyl: 4, saw: 0.4, sq: 0.6, cut: 0.6, burble: 0.2, gain: 0.9, clatter: 0.35 },
  ev: { ev: true, gain: 0.6 },
};

export class Audio {
  constructor() { this.ctx = null; this.vol = 0.8; this.env = { wet: 0, cabin: false, off: 0 }; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = C.createGain(); this.master.gain.value = this.vol; this.master.connect(C.destination);
    const comp = C.createDynamicsCompressor(); comp.connect(this.master); this.out = comp;
    // shared noise buffer
    const nb = C.createBuffer(1, C.sampleRate * 2, C.sampleRate), d = nb.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { const wn = Math.random() * 2 - 1; last = (last + 0.02 * wn) / 1.02; d[i] = i % 2 ? wn : last * 3.5; }
    this.noiseBuf = nb;
    const noise = (type, f, q, g) => {
      const s = C.createBufferSource(); s.buffer = nb; s.loop = true;
      const fl = C.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
      const ga = C.createGain(); ga.gain.value = g; s.connect(fl); fl.connect(ga); ga.connect(this.out); s.start();
      return { fl, ga };
    };
    this.tyre = noise('bandpass', 1300, 4, 0);
    this.wind = noise('lowpass', 500, 0.7, 0);
    this.city = noise('lowpass', 220, 0.5, 0.05);
    this.gravel = noise('lowpass', 380, 0.9, 0);      // off-road rumble
    this.roof = noise('highpass', 2200, 0.5, 0);      // rain drumming on the roof
    // engine graph
    this.eng = {};
    const e = this.eng;
    e.saw = C.createOscillator(); e.saw.type = 'sawtooth';
    e.sq = C.createOscillator(); e.sq.type = 'square';
    e.sub = C.createOscillator(); e.sub.type = 'triangle';
    e.sawG = C.createGain(); e.sqG = C.createGain(); e.subG = C.createGain();
    e.shaper = C.createWaveShaper(); const cur = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = i / 128 - 1; cur[i] = Math.tanh(2.2 * x); } e.shaper.curve = cur;
    e.lp = C.createBiquadFilter(); e.lp.type = 'lowpass'; e.lp.Q.value = 2.5;
    e.am = C.createGain(); e.lfo = C.createOscillator(); e.lfoG = C.createGain();
    e.lfo.connect(e.lfoG); e.lfoG.connect(e.am.gain);
    e.vol = C.createGain(); e.vol.gain.value = 0;
    e.saw.connect(e.sawG); e.sq.connect(e.sqG); e.sub.connect(e.subG);
    [e.sawG, e.sqG, e.subG].forEach(n => n.connect(e.shaper));
    e.bass = C.createBiquadFilter(); e.bass.type = 'lowshelf'; e.bass.frequency.value = 130; e.bass.gain.value = 14;
    e.body = C.createBiquadFilter(); e.body.type = 'peaking'; e.body.frequency.value = 75; e.body.Q.value = 1.1; e.body.gain.value = 8;
    e.cab = C.createBiquadFilter(); e.cab.type = 'lowpass'; e.cab.frequency.value = 18000; e.cab.Q.value = 0.5;
    e.shaper.connect(e.lp); e.lp.connect(e.bass); e.bass.connect(e.body); e.body.connect(e.am); e.am.connect(e.vol); e.vol.connect(e.cab); e.cab.connect(this.out);
    e.rum = C.createOscillator(); e.rum.type = 'sine'; e.rumG = C.createGain(); e.rumG.gain.value = 0; e.rum.connect(e.rumG); e.rumG.connect(e.cab); e.rum.start();
    e.rn = noise('lowpass', 65, 1.2, 0);
    e.turbo = noise('bandpass', 3000, 8, 0);
    e.clat = noise('highpass', 2500, 1, 0);
    [e.saw, e.sq, e.sub, e.lfo].forEach(o => o.start());
    this.horn = null;
    this.setProfile(this.profileName || 'i4');
  }
  setCabin(on) { if (this.eng && this.eng.cab) this.eng.cab.frequency.setTargetAtTime(on ? 1100 : 18000, this.ctx.currentTime, 0.15); }
  siren(kind) {
    if (!this.ctx) return;
    const C = this.ctx;
    if (this.sir) { this.sir.o.stop(); this.sir.l.stop(); this.sir = null; }
    if (!kind) return;
    const o = C.createOscillator(), l = C.createOscillator(), lg = C.createGain(), g = C.createGain(), f = C.createBiquadFilter();
    o.type = 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 2600; g.gain.value = 0.07;
    if (kind === 'medic') { l.type = 'square'; l.frequency.value = 1.1; o.frequency.value = 760; lg.gain.value = 190; }
    else { l.type = 'triangle'; l.frequency.value = 0.32; o.frequency.value = 1000; lg.gain.value = 380; }
    l.connect(lg); lg.connect(o.frequency); o.connect(f); f.connect(g); g.connect(this.out); o.start(); l.start();
    this.sir = { o, l, g };
  }
  wiper() { this.burst(400, 0.12, 0.05, 'lowpass'); }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }
  setProfile(name) { this.profileName = name; this.p = PROFILES[name] || PROFILES.i4; }
  update(veh, dt, active) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, p = this.p, e = this.eng, s = veh.spec;
    const spd = veh.speed, thr = active ? veh.throttle : 0;
    const set = (param, v, k = 0.05) => param.setTargetAtTime(v, t, k);
    if (p.ev) {
      const f = 120 + Math.abs(veh.rpm) * 0.09;
      set(e.saw.frequency, f); set(e.sq.frequency, f * 2.01); set(e.sub.frequency, f * 0.5);
      set(e.sawG.gain, 0.05); set(e.sqG.gain, 0.02); set(e.subG.gain, 0.15);
      set(e.lp.frequency, 900 + f * 3); set(e.lfoG.gain, 0); e.am.gain.value = 1;
      set(e.vol.gain, active ? p.gain * (0.03 + 0.12 * Math.min(1, spd / 25) + 0.06 * thr) : 0);
      set(e.turbo.ga.gain, 0); set(e.clat.ga.gain, 0);
    } else {
      const fire = veh.rpm / 60 * p.cyl / 2 * (s.pitch || 1);   // per-car pitch: <1 = deeper
      set(e.saw.frequency, fire * 0.5, 0.02); set(e.sq.frequency, fire * 0.25, 0.02); set(e.sub.frequency, Math.max(22, fire * 0.125), 0.02);
      set(e.sawG.gain, p.saw * 0.8); set(e.sqG.gain, p.sq * (1 - thr * 0.3)); set(e.subG.gain, 0.95);
      set(e.lp.frequency, (110 + fire * 0.95 + thr * 650) * p.cut * (s.tone || 1), 0.03);
      set(e.rum.frequency, Math.max(20, fire * 0.25), 0.02);
      set(e.rumG.gain, active ? 0.22 * (0.6 + thr) * (1.15 - veh.rpm / s.redline) : 0, 0.05);
      set(e.rn.ga.gain, active ? 0.25 * (0.35 + thr) * (1 - 0.5 * veh.rpm / s.redline) : 0, 0.05);
      set(e.lfo.frequency, veh.rpm / 120, 0.02);
      const burb = (p.burble + 0.12) * (1 - thr * 0.7) * (veh.rpm < s.redline * 0.6 ? 1 : 0.4);
      e.am.gain.value = 1 - burb; set(e.lfoG.gain, burb);
      set(e.vol.gain, active ? p.gain * (0.10 + 0.22 * thr + 0.06 * veh.rpm / s.redline) : 0, 0.03);
      set(e.turbo.ga.gain, active && p.turbo ? p.turbo * thr * Math.min(1, veh.rpm / s.redline) * 0.12 : 0);
      set(e.turbo.fl.frequency, 2000 + veh.rpm * 0.6);
      set(e.clat.ga.gain, active && p.clatter ? p.clatter * 0.04 * (0.4 + thr) : 0);
    }
    const off = this.env.off, onRoad = off ? 0.25 : 1;
    set(this.tyre.ga.gain, active ? Math.min(0.38, veh.slip * 0.45) * Math.min(1, spd / 4) * onRoad : 0, 0.04);
    set(this.tyre.fl.frequency, 900 + Math.min(1, veh.slip) * 700 + (veh.lockF || 0) * 300, 0.05);
    set(this.gravel.ga.gain, active ? off * Math.min(0.45, spd / 30) * (off > 1 ? 0.7 : 1) : 0, 0.08);
    set(this.roof.ga.gain, this.env.wet * (this.env.cabin ? 0.22 : 0.07), 0.3);
    set(this.wind.ga.gain, active ? Math.min(0.3, spd * spd / 3600) * (this.env.cabin ? 0.6 : 1) : 0);
    set(this.wind.fl.frequency, 350 + spd * 12);
    if (veh.shifted) { set(e.vol.gain, 0.02, 0.01); this.click(); veh.shifted = 0; }
  }
  burst(freq, dur, gain, type = 'lowpass') {
    if (!this.ctx) return;
    const C = this.ctx, s = C.createBufferSource(); s.buffer = this.noiseBuf;
    const f = C.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = C.createGain(); g.gain.setValueAtTime(gain, C.currentTime); g.gain.exponentialRampToValueAtTime(0.001, C.currentTime + dur);
    s.connect(f); f.connect(g); g.connect(this.out); s.start(); s.stop(C.currentTime + dur);
  }
  squelch() { this.burst(1700, 0.14, 0.22, 'bandpass'); }
  click() { this.burst(3000, 0.05, 0.15, 'highpass'); }
  crash(power) { this.burst(250, 0.5, Math.min(1, power), 'lowpass'); this.burst(1800, 0.25, Math.min(0.5, power * 0.5), 'bandpass'); }
  chime() {
    if (!this.ctx) return;
    const C = this.ctx;
    [660, 880, 1320].forEach((f, i) => {
      const o = C.createOscillator(), g = C.createGain(); o.type = 'sine'; o.frequency.value = f;
      const t0 = C.currentTime + i * 0.09; g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.2, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.5); o.connect(g); g.connect(this.out); o.start(t0); o.stop(t0 + 0.6);
    });
  }
  hornOn(on) {
    if (!this.ctx) return;
    const C = this.ctx;
    if (on && !this.horn) {
      const g = C.createGain(); g.gain.value = 0.18; const lp = C.createBiquadFilter(); lp.frequency.value = 1800;
      const o1 = C.createOscillator(), o2 = C.createOscillator(); o1.type = o2.type = 'square';
      o1.frequency.value = 392; o2.frequency.value = 494; o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(this.out);
      o1.start(); o2.start(); this.horn = { o1, o2, g };
    } else if (!on && this.horn) {
      this.horn.o1.stop(); this.horn.o2.stop(); this.horn = null;
    }
  }
  distantHorn() {
    if (!this.ctx) return;
    const C = this.ctx, o = C.createOscillator(), g = C.createGain(), lp = C.createBiquadFilter();
    o.type = 'square'; o.frequency.value = 330 + Math.random() * 120; lp.frequency.value = 600;
    g.gain.setValueAtTime(0.03, C.currentTime); g.gain.setTargetAtTime(0, C.currentTime + 0.3, 0.05);
    o.connect(lp); lp.connect(g); g.connect(this.out); o.start(); o.stop(C.currentTime + 0.6);
  }
}
