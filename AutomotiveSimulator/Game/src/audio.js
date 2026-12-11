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
  setCabin(on) { if (this.sir) this.sir.g.gain.setTargetAtTime(on ? 0.05 : 0.08, this.ctx.currentTime, 0.2);
    if (this.eng && this.eng.cab) this.eng.cab.frequency.setTargetAtTime(on ? 1100 : 18000, this.ctx.currentTime, 0.15); }
  // sirens: two detuned oscillators through an overdriven horn speaker. kind: police (wail), yelp (fast), medic (hi-lo)
  sirenGraph(gain) {
    const C = this.ctx, o1 = C.createOscillator(), o2 = C.createOscillator(), l = C.createOscillator(), lg = C.createGain();
    const mix = C.createGain(), sh = C.createWaveShaper(), bp = C.createBiquadFilter(), hp = C.createBiquadFilter(), g = C.createGain(), pan = C.createStereoPanner ? C.createStereoPanner() : C.createGain();
    o1.type = 'square'; o2.type = 'sawtooth'; o2.detune.value = 9; mix.gain.value = 0.5;
    const cur = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 128 - 1; cur[i] = Math.tanh(3 * x); } sh.curve = cur;
    bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.6; hp.type = 'highpass'; hp.frequency.value = 380; g.gain.value = gain;
    l.connect(lg); lg.connect(o1.frequency); lg.connect(o2.frequency);
    o1.connect(mix); o2.connect(mix); mix.connect(sh); sh.connect(bp); bp.connect(hp); hp.connect(g); g.connect(pan); pan.connect(this.out);
    o1.start(); o2.start(); l.start();
    const sg = { o1, o2, l, lg, g, pan, bp, timer: null, stop() { clearTimeout(sg.timer); [o1, o2, l].forEach(o => o.stop()); } };
    return sg;
  }
  sirenMode(sg, kind) {
    const t = this.ctx.currentTime, set = (o, v) => { o.cancelScheduledValues(t); o.setValueAtTime(v, t); };
    clearTimeout(sg.timer); sg.timer = null;
    if (kind === 'medic') { sg.l.type = 'square'; set(sg.l.frequency, 0.9); set(sg.o1.frequency, 720); set(sg.o2.frequency, 720); set(sg.lg.gain, 110); }
    else if (kind === 'yelp') { sg.l.type = 'triangle'; set(sg.l.frequency, 3.6); set(sg.o1.frequency, 1100); set(sg.o2.frequency, 1100); set(sg.lg.gain, 380); }
    else {   // wail: scheduled sweeps, not an LFO, so the rise is quicker than the fall
      set(sg.lg.gain, 0); const lo = 850, hi = 1550;
      const from = sg.started ? null : 600; sg.started = true;
      const cycle = (t0, f0) => {
        for (const o of [sg.o1.frequency, sg.o2.frequency]) { o.cancelScheduledValues(t0); o.setValueAtTime(f0, t0); o.linearRampToValueAtTime(hi, t0 + 1.5); o.exponentialRampToValueAtTime(lo, t0 + 4.0); }
        sg.timer = setTimeout(() => cycle(this.ctx.currentTime, lo), 3950);
      };
      cycle(t, from ?? lo);
    }
  }
  siren(kind) {
    if (!this.ctx) return;
    if (!kind) { if (this.sir) { this.sir.stop(); this.sir = null; } return; }
    if (!this.sir) this.sir = this.sirenGraph(this.env.cabin ? 0.05 : 0.08);
    this.sirenMode(this.sir, kind); this.sirKind = kind;
  }
  // a siren somewhere else in the city (police chases): gain by distance, panned left / right
  farSiren(on, gain = 0, pan = 0) {
    if (!this.ctx) return;
    if (!on) { if (this.far) { this.far.stop(); this.far = null; } return; }
    if (!this.far) { this.far = this.sirenGraph(0); this.sirenMode(this.far, 'police'); }
    const t = this.ctx.currentTime; this.far.g.gain.setTargetAtTime(gain, t, 0.2); if (this.far.pan.pan) this.far.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.2);
    this.far.bp.frequency.setTargetAtTime(700 + gain * 6000, t, 0.3);   // far away = duller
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
      const miss = (veh.damage || 0) > 0.7 && Math.random() < (veh.damage - 0.7) * 0.5 ? 0.25 : 1;   // a wrecked engine misfires
      set(e.vol.gain, active ? miss * p.gain * (0.10 + 0.22 * thr + 0.06 * veh.rpm / s.redline) : 0, 0.03);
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
    if (p.turbo && active && (this.lastThr || 0) > 0.7 && thr < 0.25 && veh.rpm > s.redline * 0.45) this.burst(2600, 0.32, 0.1, 'highpass');
    this.lastThr = thr;
    if (veh.shifted) { this.shiftFx(veh.shifted, thr, p); veh.shifted = 0; }
  }
  shiftFx(dir, thr, p) {
    const C = this.ctx, t = C.currentTime, e = this.eng;
    e.vol.gain.cancelScheduledValues(t); e.vol.gain.setValueAtTime(e.vol.gain.value, t);
    e.vol.gain.linearRampToValueAtTime(e.vol.gain.value * 0.12, t + 0.025);              // ignition cut / clutch in
    e.vol.gain.linearRampToValueAtTime(e.vol.gain.value, t + (dir > 0 ? 0.13 : 0.09));
    const o = C.createOscillator(), g = C.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.07);   // gearbox clunk
    g.gain.setValueAtTime(0.28, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.09); o.connect(g); g.connect(this.out); o.start(t); o.stop(t + 0.1);
    this.burst(2300, 0.035, 0.12, 'bandpass');                                         // selector click
    if (dir > 0 && thr > 0.7 && !p.ev) for (let k = 0; k < 3; k++) setTimeout(() => this.burst(380 + Math.random() * 300, 0.04, 0.16 + (p.burble || 0) * 0.3, 'bandpass'), 15 + k * 28);   // exhaust crackle on a flat-out upshift
    if (p.turbo && dir > 0 && thr > 0.6) this.burst(3000, 0.18, 0.06, 'highpass');       // wastegate chatter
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
  // crunch: body thump + staggered metal crumple + glass for the big ones
  crash(power) {
    if (!this.ctx) return;
    const C = this.ctx, t0 = C.currentTime, pw = Math.min(1, power);
    const o = C.createOscillator(), g = C.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(140, t0); o.frequency.exponentialRampToValueAtTime(38, t0 + 0.25);
    g.gain.setValueAtTime(0.9 * pw, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.35); o.connect(g); g.connect(this.out); o.start(t0); o.stop(t0 + 0.4);
    this.burst(260, 0.45, pw, 'lowpass');
    const n = 3 + Math.round(pw * 5);
    for (let k = 0; k < n; k++) setTimeout(() => this.burst(600 + Math.random() * 2400, 0.06 + Math.random() * 0.12, 0.25 * pw + 0.05, 'bandpass'), k * (18 + Math.random() * 35));
    setTimeout(() => this.burst(900, 0.35, 0.12 * pw, 'bandpass'), 120);   // scrape
    if (power > 0.5) for (let k = 0; k < 7; k++) {   // glass tinkle
      const tt = t0 + 0.08 + Math.random() * 0.45, p = C.createOscillator(), pg = C.createGain(); p.type = 'sine'; p.frequency.value = 3000 + Math.random() * 3500;
      pg.gain.setValueAtTime(0, tt); pg.gain.linearRampToValueAtTime(0.05 * pw, tt + 0.004); pg.gain.exponentialRampToValueAtTime(0.0005, tt + 0.18); p.connect(pg); pg.connect(this.out); p.start(tt); p.stop(tt + 0.2);
    }
  }
  // speed bump / pothole: thunk through the chassis plus a short tyre chirp
  chirp(j) {
    if (!this.ctx) return;
    const C = this.ctx, t0 = C.currentTime, o = C.createOscillator(), g = C.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(95, t0); o.frequency.exponentialRampToValueAtTime(45, t0 + 0.12);
    g.gain.setValueAtTime(Math.min(0.6, j * 1.6), t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18); o.connect(g); g.connect(this.out); o.start(t0); o.stop(t0 + 0.2);
    if (j > 0.18) this.burst(1250 + Math.random() * 350, 0.13, Math.min(0.22, (j - 0.1) * 0.6), 'bandpass');
  }
  chime() {
    if (!this.ctx) return;
    const C = this.ctx;
    [660, 880, 1320].forEach((f, i) => {
      const o = C.createOscillator(), g = C.createGain(); o.type = 'sine'; o.frequency.value = f;
      const t0 = C.currentTime + i * 0.09; g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.2, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.5); o.connect(g); g.connect(this.out); o.start(t0); o.stop(t0 + 0.6);
    });
  }
  airHorn(on) {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime;
    if (on && !this.air) {
      const g = C.createGain(), sh = C.createWaveShaper(), lp = C.createBiquadFilter(), pk = C.createBiquadFilter();
      const cur = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 128 - 1; cur[i] = Math.tanh(2.5 * x); } sh.curve = cur;
      lp.type = 'lowpass'; lp.frequency.value = 2400; pk.type = 'peaking'; pk.frequency.value = 520; pk.Q.value = 1.2; pk.gain.value = 7;
      const os = [233, 277, 311].map((f, i) => { const o = C.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f * 0.86, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.12); o.detune.value = (i - 1) * 6; o.connect(sh); o.start(); return o; });
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.2, t + 0.06);
      sh.connect(pk); pk.connect(lp); lp.connect(g); g.connect(this.out); this.air = { os, g };
    } else if (!on && this.air) {
      const a = this.air; this.air = null; a.g.gain.cancelScheduledValues(t); a.g.gain.setValueAtTime(a.g.gain.value, t); a.g.gain.linearRampToValueAtTime(0, t + 0.12);
      a.os.forEach(o => { o.frequency.exponentialRampToValueAtTime(o.frequency.value * 0.8, t + 0.12); o.stop(t + 0.15); });
    }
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
  // a nearby car leaning on its horn (len: 0.45 short toot, 1.1 long blast); dist in metres
  carHorn(len, dist) {
    if (!this.ctx) return;
    const C = this.ctx, t0 = C.currentTime, g = C.createGain(), lp = C.createBiquadFilter(), f = 360 + Math.random() * 140;
    lp.frequency.value = 1400; const vol = 0.12 * Math.max(0.25, 1 - dist / 40);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.02); g.gain.setValueAtTime(vol, t0 + len); g.gain.linearRampToValueAtTime(0, t0 + len + 0.05);
    for (const m of [1, 1.26]) { const o = C.createOscillator(); o.type = 'square'; o.frequency.value = f * m; o.connect(lp); o.start(t0); o.stop(t0 + len + 0.1); }
    lp.connect(g); g.connect(this.out);
  }
  distantHorn() {
    if (!this.ctx) return;
    const C = this.ctx, o = C.createOscillator(), g = C.createGain(), lp = C.createBiquadFilter();
    o.type = 'square'; o.frequency.value = 330 + Math.random() * 120; lp.frequency.value = 600;
    g.gain.setValueAtTime(0.03, C.currentTime); g.gain.setTargetAtTime(0, C.currentTime + 0.3, 0.05);
    o.connect(lp); lp.connect(g); g.connect(this.out); o.start(); o.stop(C.currentTime + 0.6);
  }
}
