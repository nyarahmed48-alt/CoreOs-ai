// In-car radio: procedurally composed music stations (WebAudio, no recordings) + rain ambience.
const STATIONS = [
  { name: 'Off' },
  { name: 'Meridian FM · chill', bpm: 84, swing: 0.12, prog: [[0, 4, 7, 11], [9, 12, 16, 19], [5, 9, 12, 16], [7, 11, 14, 17]], root: 50, kick: [0, 7, 10], snare: [4, 12], hat: 2, keys: 'rhodes', bass: [0, null, null, 0, null, null, 7, null] },
  { name: 'Neon 88 · synthwave', bpm: 104, swing: 0, prog: [[0, 3, 7], [8, 12, 15], [3, 7, 10], [10, 14, 17]], root: 45, kick: [0, 4, 8, 12], snare: [4, 12], hat: 1, keys: 'saw', bass: [0, 0, 12, 0, 0, 12, 0, 12], arp: true },
  { name: 'Route 9 · rock', bpm: 128, swing: 0, prog: [[0, 7, 12], [5, 12, 17], [3, 10, 15], [10, 17, 22]], root: 40, kick: [0, 6, 8, 10], snare: [4, 12], hat: 2, keys: 'power', bass: [0, 0, 0, 0, 0, 0, 0, 0] },
  { name: 'Harbor Jazz', bpm: 96, swing: 0.2, prog: [[2, 5, 9, 12], [7, 11, 14, 17], [0, 4, 7, 11], [9, 13, 16, 19]], root: 48, kick: [0, 10], snare: [], hat: 3, keys: 'rhodes', bass: [0, 4, 7, 9, 12, 9, 7, 4], walk: true },
];
const hz = m => 440 * Math.pow(2, (m - 69) / 12);

export class Radio {
  constructor(audio) { this.a = audio; this.i = 0; this.vol = 0.5; this.step = 0; this.bar = 0; }
  get name() { return STATIONS[this.i].name; }
  init() {
    const C = this.a.ctx; if (!C || this.bus) return;
    this.bus = C.createGain(); this.bus.gain.value = 0;
    const lp = C.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;   // "in-car speaker" tone
    this.bus.connect(lp); lp.connect(this.a.out);
    const len = C.sampleRate; const buf = C.createBuffer(1, len, C.sampleRate), d = buf.getChannelData(0);
    for (let k = 0; k < len; k++) d[k] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    // rain bed
    const src = C.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = C.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 0.4;
    this.rainG = C.createGain(); this.rainG.gain.value = 0;
    src.connect(f); f.connect(this.rainG); this.rainG.connect(this.a.out); src.start();
    this.next = C.currentTime + 0.1;
  }
  cycle() { this.init(); this.i = (this.i + 1) % STATIONS.length; this.step = 0; this.bar = Math.floor(Math.random() * 4); return this.name; }
  setRain(w) { if (this.rainG) this.rainG.gain.setTargetAtTime(w * 0.22, this.a.ctx.currentTime, 0.5); }
  update() {
    const C = this.a.ctx; if (!C || !this.bus) return;
    const st = STATIONS[this.i];
    this.bus.gain.setTargetAtTime(this.i ? this.vol * 0.5 : 0, C.currentTime, 0.1);
    if (!this.i) { this.next = C.currentTime + 0.05; return; }
    const sx = 60 / st.bpm / 4;
    while (this.next < C.currentTime + 0.25) {
      const k = this.step % 16, t = this.next + (k % 2 ? st.swing * sx : 0);
      const chord = st.prog[this.bar % st.prog.length];
      if (st.kick.includes(k)) this.kick(t);
      if (st.snare.includes(k)) this.snare(t);
      if (k % st.hat === 0) this.hat(t, k % 4 === 2 ? 0.05 : 0.025);
      if (k === 0 || (st.keys === 'power' && k % 4 === 0)) this.chord(t, chord.map(n => st.root + 12 + n), st, sx * (st.keys === 'power' ? 3.5 : 15));
      if (st.arp && k % 2 === 0) this.tone(t, hz(st.root + 24 + chord[(k / 2) % chord.length]), 'square', sx * 1.6, 0.03, 2400);
      const b = st.bass[k % 8 === 0 || k % 2 === 0 ? (k / 2) % 8 : 99];
      if (k % 2 === 0 && b != null) this.tone(t, hz(st.root - 12 + chord[0] + (st.walk ? b : b)), st.keys === 'power' ? 'sawtooth' : 'triangle', sx * 1.8, st.keys === 'power' ? 0.08 : 0.16, 700);
      this.next += sx; this.step++;
      if (this.step % 16 === 0) this.bar++;
    }
  }
  tone(t, f, type, dur, vol, cut) {
    const C = this.a.ctx, o = C.createOscillator(), g = C.createGain(), lp = C.createBiquadFilter();
    o.type = type; o.frequency.value = f; lp.frequency.value = cut;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(lp); lp.connect(g); g.connect(this.bus); o.start(t); o.stop(t + dur + 0.05);
  }
  chord(t, notes, st, dur) {
    for (const n of notes) {
      if (st.keys === 'rhodes') { this.tone(t, hz(n), 'sine', dur, 0.05, 3000); this.tone(t, hz(n) * 2, 'triangle', dur * 0.4, 0.012, 3000); }
      else if (st.keys === 'saw') this.tone(t, hz(n), 'sawtooth', dur, 0.025, 1600);
      else { this.tone(t, hz(n - 12), 'sawtooth', dur, 0.05, 1200); this.tone(t, hz(n - 12) * 1.005, 'square', dur, 0.03, 1100); }
    }
  }
  kick(t) {
    const C = this.a.ctx, o = C.createOscillator(), g = C.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g); g.connect(this.bus); o.start(t); o.stop(t + 0.32);
  }
  noise(t, dur, vol, type, f) {
    const C = this.a.ctx, s = C.createBufferSource(), g = C.createGain(), fl = C.createBiquadFilter();
    s.buffer = this.noiseBuf; fl.type = type; fl.frequency.value = f;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(fl); fl.connect(g); g.connect(this.bus); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }
  snare(t) { this.noise(t, 0.18, 0.22, 'bandpass', 1800); this.tone(t, 190, 'triangle', 0.1, 0.08, 2000); }
  hat(t, v) { this.noise(t, 0.04, v * 2, 'highpass', 7000); }
}
