// Listens to the workshop. Every frame it reads the simulations and tells the sound what is going on.
// Nothing here is a recording set off by a button: an engine is loud because its cylinder pressure is high,
// uneven because a cycle did not fire, and deep because it is turning slowly.
import * as THREE from 'three';
import { evenFire } from './waves.js';
import { EngineVoice, Hum, Motor, Texture, Beep } from './sound.js';
import { CARS } from '../engine/multi.js';
import { RATED } from '../generator/genset.js';
import { DRATED } from '../generator/dieselGen.js';
const { abs, min, max, hypot } = Math, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), V = (x, y, z) => new THREE.Vector3(x, y, z);

const SPEC = {
  single: { key: 'single', fires: evenFire(1), seed: 5, teeth: 38, loud: 1.25, rattle: 0.9, whine: 1, body: [[2300, 5, 1], [3900, 6, 0.8], [1150, 4, 0.5]], pipe: { length: 1.05, loss: 0.66, dull: 0.50, open: 0.42, box: [[118, 0.030, 0.7], [246, 0.022, 0.6], [430, 0.016, 0.8], [690, 0.011, 0.9], [1080, 0.007, 0.8]], tail: 0.17 } },
  genset: { key: 'genset', fires: evenFire(1), seed: 9, teeth: 44, loud: 1.35, rattle: 1.2, whine: 0.8, body: [[2900, 4, 1], [4700, 5, 0.7], [1500, 4, 0.6]], pipe: { length: 0.26, loss: 0.55, dull: 0.55, open: 0.45, box: [[205, 0.018, 0.8], [540, 0.013, 0.9], [1180, 0.008, 0.8], [1720, 0.005, 0.5]], tail: 0.10 } },
};

// The car engines fire in their real order. Each bank breathes through its own pipe, so the two sides never sound quite alike:
// on a V8 one bank's shots come unevenly spaced, and that is the burble.
const car = (key, quiet, o) => { const S = CARS[key], q = S.off.map((f, i) => [f, S.bank[i] ? quiet : 1]).sort((a, b) => a[0] - b[0]); return { key, fires: q.map((v) => v[0]), gains: q.map((v) => v[1]), teeth: 38, loud: 1.3, rattle: 0.8, whine: 0.7, body: [[2300, 5, 1], [3700, 6, 0.8], [1250, 4, 0.5]], ...o }; };
const pipeOf = (length, box) => ({ length, loss: 0.62, dull: 0.42, open: 0.42, box, tail: 0.18 });
SPEC.i4 = car('i4', 1, { seed: 13, pipe: pipeOf(1.5, [[96, 0.030, 0.7], [205, 0.022, 0.7], [410, 0.015, 0.8], [820, 0.009, 0.8]]) });
SPEC.v6 = car('v6', 0.86, { seed: 17, pipe: pipeOf(1.3, [[112, 0.028, 0.7], [262, 0.020, 0.8], [520, 0.013, 0.8], [990, 0.008, 0.7]]) });
SPEC.v8 = car('v8', 0.58, { seed: 19, loud: 1.5, pipe: pipeOf(1.7, [[72, 0.040, 0.9], [150, 0.028, 0.9], [330, 0.017, 0.7], [640, 0.010, 0.6]]) });
// Four big cylinders through a silencer. The clatter is the sudden pressure rise when the spray lights itself.
SPEC.diesel = { key: 'diesel', fires: evenFire(4), seed: 23, teeth: 104, loud: 1.45, rattle: 1.3, whine: 0.6, body: [[1500, 4, 1], [2500, 5, 0.9], [820, 4, 0.7]], pipe: { length: 1.2, loss: 0.60, dull: 0.50, open: 0.42, box: [[64, 0.040, 0.9], [138, 0.028, 0.8], [290, 0.017, 0.7], [560, 0.010, 0.6]], tail: 0.22 } };

export class Ears {
  constructor(app) {
    const S = (this.S = app.sound), sh = (this.shop = app.shop); this.app = app; this.at = new Map(); this.was = new Map(); this.alarms = true; this.right = V(); this.tmp = V();
    this.m = sh.machines.map((m) => this.hear(m));
    this.hum = new Hum(S); this.grinder = new Motor(S, { whine: 1.3, wind: 0.9, tone: 2600 }); this.genArc = new Texture(S, 'crackle', 'highpass', 500, 0.4, 'tools'); this.genFry = new Texture(S, 'hiss', 'bandpass', 5200, 0.7, 'tools'); this.cord = new Texture(S, 'hiss', 'bandpass', 1500, 1.2, 'tools');
    this.hum3 = new Hum(S); this.turbo = new Motor(S, { whine: 0.9, wind: 0.9, tone: 3200 }); this.pumpAir = new Motor(S, { whine: 0.8, wind: 0.5, tone: 700 }); this.arc3 = new Texture(S, 'crackle', 'highpass', 500, 0.4, 'tools'); this.bankFan = new Texture(S, 'hiss', 'bandpass', 900, 0.6);
    this.radFan = new Motor(S, { whine: 0.35, wind: 1.1, tone: 900 }); this.cell = [new Motor(S, { whine: 0.6, wind: 0.6 }), new Motor(S, { whine: 0.6, wind: 0.6 }), new Motor(S, { whine: 0.9, wind: 0.25 })];
    this.sizzle = new Texture(S, 'hiss', 'bandpass', 4800, 0.8, 'tools'); this.benchArc = new Texture(S, 'crackle', 'highpass', 700, 0.4, 'tools'); this.beep = new Beep(S, 2350); this.siren = new Beep(S, 880, 'machines'); this.horn = new Beep(S, 620, 'machines');
    this.door = new Texture(S, 'rumble', 'lowpass', 900, 0.4, 'tools'); this.doorMotor = new Motor(S, { whine: 0.9, wind: 0.3, tone: 700 }, 'tools'); this.winch = new Motor(S, { whine: 1.1, wind: 0.25, tone: 1500 }, 'tools'); this.roll = new Texture(S, 'rumble', 'bandpass', 520, 0.6, 'tools');
    this.S.warmed = false;
  }
  hear(m) { const S = this.S; return { m, id: m.def.pre, v: new EngineVoice(S, SPEC[m.def.voice || m.def.ui]), cyc: m.sim.cycles, phi: m.sim.phi, moves: new Set(), amp: 0, steam: new Texture(S, 'hiss', 'highpass', 2600, 0.5), alarm: { t: 0, n: 0 } }; }
  // One engine has made way for another
  swap(m, was) { const i = this.m.findIndex((q) => q.m === was); if (i < 0) return; const q = this.m[i], off = { gain: 0, at: { g: 0, pan: 0 } }; if (this.S.live) { q.v.update(off, 0.02); q.steam.update(off, 0.02); q.v.stop?.(); q.steam.stop?.(); } this.at.delete(was.root); this.m[i] = this.hear(m); for (const k of [...this.was.keys()]) if (k.startsWith(q.id + 'dead') || k.startsWith(q.id + 'bent') || k === q.id + 'st') this.was.delete(k); }
  // Loudness and side from where the camera is
  place(key) {
    let p = this.at.get(key); const c = this.shop.camera, o = key === 'wiring' ? this.shop.wiring.group : typeof key === 'string' ? this.shop.items.get(key)?.group : key; if (!o) return { g: 1, pan: 0 };
    if (!p || p.f !== this.frameN) { const w = o.getWorldPosition(this.tmp).sub(c.position), d = w.length(); p = { f: this.frameN, g: 1.5 / (1 + 0.45 * d), pan: d > 0.05 ? clamp((w.dot(this.right) / d) * 0.75, -0.8, 0.8) : 0 }; this.at.set(key, p); } return p;
  }
  // True once each time a value changes. The first look, and the first after loading, only takes note.
  edge(k, v) { const a = this.was.get(k), seen = this.was.has(k); this.was.set(k, v); return seen && a !== v; }
  reset() { this.was.clear(); for (const q of this.m) { q.moves.clear(); q.job = null; q.cyc = q.m.sim.cycles; q.alarm = { t: 0, n: 0 }; } }

  frame(dt) {
    const S = this.S; if (!S.live) { this.stale = true; return; } if (this.stale) { this.stale = false; this.reset(); } if (!S.warmed) { S.warmed = true; S.warm(); }
    this.frameN = (this.frameN || 0) + 1; this.right.setFromMatrixColumn(this.shop.camera.matrixWorld, 0);
    let warn = null; for (const q of this.m) { this.engine(q, dt); this.bench(q, dt); const w = this.fault(q.m); if (w) warn = { w, q }; }
    this.alarm(warn, dt); this.generator(dt); this.diesel(dt); this.trainer(dt); this.board(dt); this.building(dt);
  }

  // --- engines ----------------------------------------------------------------------------------------------------
  engine(q, dt) {
    const { m } = q, s = m.sim, h = s.hw, o = s.out, S = this.S, at = this.place(m.root), rate = m.paused ? 0 : m.rate, rpm = abs(s.rpm) * rate, turning = s.turning && !m.paused && h.crank, w = h.w;
    if (this.edge(q.id + 'dead', !!s.seized) && s.seized) S.play('seize', { at, gain: 1.6 }); for (const k of ['I', 'E']) { const n = s.cyl ? s.cyl.filter((c) => c.bent[k]).length : +s.bent[k]; if (this.edge(q.id + 'bent' + k, n) && n) S.play('snap', { at, gain: 1.3, rate: 0.8 }); }
    if (this.edge(q.id + 'st', !!s.starter) && m.def.ui !== 'genset') S.play('engage', { at, gain: s.starter ? 0.9 : 0.6 });
    // How hard each cylinder bangs: average pressure on the piston, gone the moment a cycle fails to fire
    const push = clamp(o.imep / 9.5e5, 0, 1.15), fired = o.fired && s.w > 20; let dip = 0;
    if (fired) q.amp += (0.18 + 0.82 * push - q.amp) * min(1, dt * 7); else if (s.cycles !== q.cyc && !(s.ign && s.misfires > 0.02 && s.misfires < 0.9)) q.amp *= 0.35;
    if (s.cycles !== q.cyc) { if (!fired && q.amp > 0.1 && s.ign && rpm > 300) dip = 120 / max(200, rpm); if (s.cyl && fired && rpm > 200) { const lost = s.cyl.filter((c) => !c.out.fired).length; if (lost) dip = ((120 / rpm) * lost) / s.cyl.length; } q.cyc = s.cycles; } if (!turning) q.amp *= 1 - min(1, dt * 6);
    const tight = h.piston && h.head, open = !h.exhaust || !h.plug || !h.head ? 1 : clamp((0.8 - (h.c.exhaust ?? 1)) * 0.6, 0, 0.5), worn = max(w.bearings, w.piston * 0.7), dry = 1 - s.film, metal = clamp(max(0, worn - 0.35) * 0.9 + dry * 0.9, 0, 1) * clamp(rpm / 900, 0, 1);
    const oily = s.S.diesel, breath = h.piston ? (oily ? 0.35 + 0.35 * push : clamp(s.throttle * 1.2 + 0.12, 0, 1)) : 0;
    q.v.update(turning && rpm > 40 ? { gain: 0.62, at, rpm, dip, rise: 0.02, fall: 0.05, fire: tight ? max(q.amp, 0.13 + 0.07 * breath) : 0.02, load: clamp(push * (oily ? 1 : 0.35 + 0.65 * s.throttle), 0, 1), air: breath * (h.filter ? 0.6 : 1.5), open, knock: metal * (0.4 + 0.6 * push) + (oily && fired ? 0.16 + 0.10 * push : 0), tick: h.head && h.chain ? 0.6 + 0.9 * w.cams + 0.5 * max(0, 0.8 - h.c.ladder) : 0.15, fan: m.def.ui === 'genset' && h.fan !== 0 ? 1 : oily && h.draught === 1 ? 0.8 : 0.06, starter: s.starter && h.flywheel ? 1 : 0 } : { gain: 0, at }, dt);
    q.steam.update({ gain: turning || s.steam > 0 ? clamp(s.steam * 60, 0, 0.25) : 0, at }, dt);
    // In slow motion or barely turning, every event is heard on its own
    if (turning && rpm > 0.5 && rpm < 230) { const a = q.phi, b = s.phi, over = (d) => (a <= b ? a < d && d <= b : d > a || d <= b), k = clamp((230 - rpm) / 70, 0.1, 1);
      if (s.cyl ? s.cyl.some((c) => over((131 + c.off) % 720)) && tight : over(131) && tight) S.play('chuff', { at, gain: k * (0.3 + 1.3 * q.amp), rate: 1.25 - 0.35 * push, bus: 'machines' }); if (s.sparkAt !== q.spark) S.play('spark', { at, gain: 0.35 * k, bus: 'machines' });
      if (h.chain && (over(372) || over(588))) S.play('valve', { at, gain: 0.22 * k, bus: 'machines' }); }
    q.phi = s.phi; q.spark = s.sparkAt; if (m.def.ui === 'single' || m.def.ui === 'car') (q.fan ||= m.def.ui === 'single' ? this.radFan : new Motor(S, { whine: 0.35, wind: 1.1, tone: 900 })).update({ gain: s.Tc > 355 && (turning || m.still) ? 0.30 : 0, at, hz: 41, rise: 0.4, fall: 0.6 }, dt);
  }
  // What a warning light would come on for
  fault(m) {
    const s = m.sim, g = m.gen; if (!s.turning || m.paused || s.rpm < 500) return null;
    if (m.def.ui !== 'genset') { if (s.running && s.oilP < 4e4) return 'No oil pressure. Stop the engine.'; if (s.Tc > 380) return 'The coolant is boiling. Stop the engine.'; if (s.coolant < s.S.coolant * 0.12 && s.Tw > 420) return 'There is no coolant and the engine is overheating. Stop it.'; }
    if (m.def.ui === 'diesel') { if (g.Tw > 428) return 'The alternator is overheating. Take some load off.'; if (g.source === 'gen' && !g.tripped && g.out.i > DRATED.amps * 1.12) return 'Overload. Take some load off before the breaker trips.'; return null; }
    if (g) { if (g.Tw > 388) return 'The alternator is overheating. Take some load off.'; if (g.B.on && g.out.i > RATED.amps * 1.12) return 'Overload. Take some load off before the breaker trips.'; } return null;
  }
  // Two beeps, five times over, then only a reminder now and then.
  alarm(f, dt) {
    const a = this.al || (this.al = { t: -2, wait: 0 }); if (!f || !this.alarms) { a.t = -2; a.told = null; this.siren.update({ gain: 0 }, dt); return; }
    a.t += dt; if (a.t < 0) return; if (a.told !== f.w) { a.told = f.w; this.shop.onNotice?.(f.w); }
    const n = a.t < 7 ? a.t % 1.4 : (a.t - 7) % 9, on = n < 0.16 || (n > 0.26 && n < 0.42); this.siren.update({ gain: on ? 0.11 : 0, at: { g: 1, pan: this.place(f.q.m.root).pan }, rise: 0.003, fall: 0.004 }, dt);
  }

  // --- taking things apart ------------------------------------------------------------------------------------------
  bench(q) {
    const { m } = q, S = this.S, big = (p) => { if (!p.bulk) { const b = new THREE.Box3().setFromObject(p.group), v = b.getSize(V()); p.bulk = clamp(hypot(v.x, v.y, v.z), 0.02, 0.7); } return p.bulk; }, tone = (p) => clamp(1.9 - 1.9 * big(p) ** 0.6, 0.62, 1.7), loud = (p) => 0.35 + 0.9 * big(p);
    for (const v of m.moves) if (!q.moves.has(v)) { q.moves.add(v); if (v.dir === 'off' && v.t < 0.3) S.play('lift', { at: this.place(m.root), gain: loud(v.p) * 0.7, rate: tone(v.p) }); }
    for (const v of q.moves) if (!m.moves.includes(v)) { q.moves.delete(v); if (v.t >= 1) S.play(v.dir === 'on' ? 'seat' : 'thud', { at: this.place(v.p.group), gain: loud(v.p), rate: tone(v.p) }); }
    // Tools: a ratchet clicks as it turns, a tight bolt creaks, a torque wrench clicks once
    const j = m.jobs[0], f = j?.f, at = () => this.place(m.root), p = q.job;
    if (p && (f !== p.f || !j)) { const b = p.f; if (b.state !== p.state) this.ruined(b, at()); else if (p.dir > 0 && b.T > 0.5 && !b.out) S.play(m.tool === 'torque' ? 'torque' : 'creak', { at: at(), gain: m.tool === 'torque' ? 0.8 : 0.4 }); else if (b.out && p.dir < 0 && !b.self) S.play('boltdrop', { at: at(), gain: 0.28, rate: 1.05, when: 0.40 }); q.job = null; }
    if (f) { if (!q.job) q.job = { f, dir: j.dir, turns: f.turns, T: f.T, state: f.state }; const r = q.job, step = j.hand ? 1 / 12 : 0.3, kind = m.tool === 'screwdriver' ? 'driver' : m.tool === 'wrench' ? 'creak' : 'ratchet', every = m.tool === 'wrench' ? step * 3 : step;
      if (f.state !== r.state) { r.state = f.state; this.ruined(f, at()); } if (abs(f.turns - r.turns) >= every) { r.turns = f.turns; S.play(kind, { at: at(), gain: kind === 'creak' ? 0.12 : 0.24, vary: 0.08 }); }
      if (abs(f.T - r.T) >= max(2, f.spec * 0.16)) { r.T = f.T; S.play('creak', { at: at(), gain: 0.18 + 0.3 * min(1, f.T / f.spec), rate: 0.85 + 0.4 * min(1.6, f.T / f.spec), vary: 0.1 }); } }
  }
  ruined(b, at) { this.S.play(b.state === 'snapped' ? 'snap' : 'creak', { at, gain: b.state === 'snapped' ? 1.2 : 0.8, rate: b.state === 'snapped' ? 1 : 0.6 }); }

  // --- generator ------------------------------------------------------------------------------------------------------
  generator(dt) {
    const m = this.shop.gen, g = m.gen, s = m.sim, S = this.S, at = this.place(m.root), board = this.place('g-board'), rate = m.paused ? 0 : m.rate, w = s.turning ? s.w : 0, i = g.out.i, u = g.flux || 0, B = g.B;
    this.hum.update({ gain: rate && w > 20 && g.hw.stator && g.hw.rotor ? clamp(u * 0.045 + i * 0.013, 0, 0.30) : 0, at, hz: g.hz * rate, strain: clamp(i / RATED.amps - 0.6, 0, 1.4) * 0.35 }, dt);
    this.grinder.update({ gain: rate ? 0.5 * clamp(g.motor.w / 300, 0, 1) ** 1.4 : 0, at: this.place('g-grinder'), hz: (g.motor.w / 6.283) * 4 * rate }, dt); if (this.edge('gm', g.motor.w > 5) && g.motor.w > 5) S.play('relay', { at: board, gain: 0.6, rate: 0.7 });
    this.genArc.update({ gain: rate && g.arc > 0 ? 0.55 : 0, at: board, rise: 0.003, fall: 0.03 }, dt); this.genFry.update({ gain: clamp((g.Tw - 395) / 60, 0, 1) * 0.10, at }, dt);
    if (this.edge('gb', B.on)) S.play('breaker', { at, gain: B.on ? 0.6 : 1 }); if (this.edge('gf', g.fuse.blown) && g.fuse.blown) S.play('pop', { at, gain: 0.6 }); g.lamps.forEach((l, k) => { if (this.edge('gl' + k, l.blown) && l.blown) S.play('tink', { at: board, gain: 0.8 }); });
    // Recoil starter: pawls click over the cup, the cord whips back
    const c = g.pull, v = c ? (c.back ? 2.6 : clamp(s.w * 0.055, 0, 4.2)) : 0; this.cord.update({ gain: c ? (c.back ? 0.10 : 0.05 + v * 0.055) : 0, at, f: 700 + v * 520 }, dt);
    if (c) { if (!this.pulled) S.play('engage', { at, gain: 0.5, rate: 1.4 }); if (abs(c.x - (this.cordX || 0)) > (c.back ? 0.10 : 0.055)) { this.cordX = c.x; S.play('ratchet', { at, gain: c.back ? 0.16 : 0.22, rate: 0.8 }); } } else if (this.pulled) { S.play('switch', { at, gain: 0.5, rate: 0.8 }); this.cordX = 0; } this.pulled = !!c;
  }

  // The big one: hum of three phases, the turbo's whistle, the contactors slamming over, and its own horn when it shuts down
  diesel(dt) {
    const m = this.shop.diesel, g = m.gen, s = m.sim, S = this.S, at = this.place(m.root), sw = this.place('d-ats'), bank = this.place('d-bank'), rate = m.paused ? 0 : m.rate, i = g.out.i;
    this.hum3.update({ gain: rate && g.hz > 8 && g.hw.rotor && g.hw.stator ? clamp((g.flux || 0) * 0.030 + (g.source === 'gen' ? i * 0.0028 : 0), 0, 0.30) : 0, at, hz: g.hz * rate, strain: clamp(i / DRATED.amps - 0.7, 0, 1.4) * 0.35 }, dt);
    this.turbo.update({ gain: rate ? 0.16 * clamp(s.Nt / 9000, 0, 1) ** 1.6 : 0, at, hz: (s.Nt / 6.283) * rate, rise: 0.15, fall: 0.25 }, dt); this.pumpAir.update({ gain: rate ? 0.42 * clamp(g.motor.w / 150, 0, 1) ** 1.4 : 0, at: this.place('compressor'), hz: (g.motor.w / 6.283) * 2 * rate }, dt);
    this.arc3.update({ gain: rate && g.arc > 0 ? 0.6 : 0, at: bank, rise: 0.003, fall: 0.03 }, dt); this.bankFan.update({ gain: rate && m.bankKw > 0.5 ? 0.05 + 0.10 * clamp(m.bankKw / 60, 0, 1) : 0, at: bank, rise: 0.4, fall: 0.8 }, dt);
    if (this.edge('d3s', g.source)) S.play('relay', { at: sw, gain: g.source === 'gap' ? 1.1 : 1.4, rate: 0.55 }); if (this.edge('d3b', g.tripped)) S.play('breaker', { at, gain: g.tripped ? 1.2 : 0.7, rate: 0.8 }); if (this.edge('d3c', g.motor.on)) S.play('relay', { at: this.place('compressor'), gain: 0.6, rate: 0.7 }); if (this.edge('d3e', g.estop)) S.play('switch', { at, gain: 0.8, rate: 0.7 });
    const al = g.brain && g.alarm && this.alarms; this.hornT = al ? (this.hornT ?? 0) + dt : undefined; const T = this.hornT ?? 0; this.horn.update({ gain: al && !m.paused && (T < 6 ? T % 0.8 < 0.4 : (T - 6) % 10 < 0.3) ? 0.07 : 0, at, rise: 0.004, fall: 0.006 }, dt);
  }

  // --- circuits -------------------------------------------------------------------------------------------------------
  burst(id, parts, at) { for (const [k, name, gain, rate = 1] of parts) { const p = id.q[k]; if (p && this.edge(id.n + k, p.blown && !p.quiet) && p.blown && !p.quiet) this.S.play(name, { at, gain, rate }); } }
  trainer(dt) {
    const t = this.shop.trainer, q = t.q, at = this.place('trainer'), S = this.S; this.burst({ q, n: 't' }, [['fuse', 'pop', 0.8], ['l1', 'tink', 0.8], ['l2', 'tink', 0.8], ['l3', 'tink', 0.8], ['l4', 'tink', 0.8], ['d3', 'pop', 0.35, 1.5], ['d5', 'pop', 0.35, 1.5]], at);
    if (this.edge('tr', q.relay.on)) S.play('relay', { at, gain: 0.8 }); this.genTrainer(q, at, dt); if (t.spark > 0 && !this.tsp) S.play('spark', { at, gain: 1 }); this.tsp = t.spark > 0;
  }
  genTrainer(q, at, dt) { this.cell[0].update({ gain: 0.22 * clamp(q.fan.w / 250, 0, 1), at, hz: (q.fan.w / 6.283) * 5 }, dt); this.cell[2].update({ gain: 0.20 * clamp(q.mot.w / 250, 0, 1), at, hz: (q.mot.w / 6.283) * 6 }, dt); }
  board(dt) {
    const W = this.shop.wiring, h = W.h, q = h.q, at = this.place('wiring'), S = this.S, M = h.meter; if (this.last !== h.wires.length) { const d = h.wires.length - (this.last ?? h.wires.length); this.last = h.wires.length; if (d && this.was.has('ws')) S.play(d > 0 ? 'plug' : 'unplug', { at, gain: 0.7 }); } this.was.set('ws', 1);
    this.burst({ q, n: 'w' }, [['F1', 'pop', 0.9], ['F2', 'pop', 0.9], ['H1', 'tink', 0.9], ['H2', 'tink', 0.9], ['H3', 'tink', 0.7], ['D1', 'pop', 0.4, 1.5], ['V1', 'pop', 0.5, 1.4], ['R1', 'pop', 0.6, 0.9], ['C1', 'bang', 1.2]], at);
    if (this.edge('wc', q.CB.on)) S.play('breaker', { at, gain: q.CB.on ? 0.6 : 1 }); if (this.edge('wk', q.K1.on)) S.play('relay', { at, gain: 0.9 }); if (this.edge('wt', q.TS.on)) S.play('relay', { at, gain: 0.45, rate: 1.4 }); if (this.edge('wm', M.fuse.blown) && M.fuse.blown) S.play('pop', { at, gain: 0.6, rate: 1.3 }); if (this.edge('wp', `${M.red},${M.black}`) && (M.red || M.black)) S.play('ratchet', { at, gain: 0.45, rate: 0.7 });
    let hot = 0, gone = 0, amps = 0; for (const w of h.wires) { hot = max(hot, w.smoke); if (w.burnt) gone++; amps = max(amps, abs(w.i)); } if (this.edge('wb', gone) && gone > (this.gone || 0)) S.play('pop', { at, gain: 1.2, rate: 0.7 }); this.gone = gone;
    const hold = W.paused ? 0 : 1; this.sizzle.update({ gain: hold * Math.sqrt(hot) * 0.32, at }, dt); this.benchArc.update({ gain: hold && amps > 200 ? 0.35 : 0, at, rise: 0.004 }, dt); this.cell[1].update({ gain: hold * 0.26 * clamp(abs(q.M1.w) / 250, 0, 1), at, hz: (abs(q.M1.w) / 6.283) * 6 }, dt);
    this.beep.update({ gain: M.beeping ? 0.10 : 0, at, rise: 0.004, fall: 0.006 }, dt);
  }

  // --- the building ----------------------------------------------------------------------------------------------------
  building(dt) {
    const s = this.shop, S = this.S, D = s.door.drive, H = s.hoist, at = this.place('door'), v = abs(D.v); this.door.update({ gain: v * 1.5, at, rate: 0.6 + v * 1.4 }, dt); this.doorMotor.update({ gain: v > 0.004 ? 0.10 + v * 0.5 : 0, at, hz: 42 + v * 90 }, dt);
    if (this.edge('dm', D.moving) && !D.moving) S.play(D.x < 0.02 ? 'gate' : 'thud', { at, gain: D.x < 0.02 ? 1.5 : 0.7 });
    const hv = abs(H.chain.v), tv = abs(H.trolley.v), ha = this.place('hoist'); this.winch.update({ gain: hv > 0.004 || tv > 0.004 ? 0.16 + 0.35 * max(hv, tv * 0.6) : 0, at: ha, hz: 60 + hv * 420 + tv * 180 - (H.chain.v < 0 ? -14 : 0) }, dt);
    if (this.edge('hm', hv > 0.004)) S.play('relay', { at: ha, gain: 0.8, rate: 0.7 }); this.links = (this.links || 0) + hv * dt; if (this.links > 0.035) { this.links = 0; S.play('ratchet', { at: ha, gain: 0.22, rate: 0.55, vary: 0.12 }); }
    let r = 0, ra = at; s.chest.drives.forEach((d, i) => { if (abs(d.v) > r) { r = abs(d.v); ra = this.place('chest'); } if (this.edge('dr' + i, d.moving) && !d.moving) S.play('slide', { at: this.place('chest'), gain: 0.8, rate: d.x > 0.1 ? 1.15 : 0.9 }); }); this.roll.update({ gain: clamp(r * 0.8, 0, 0.5), at: ra, rate: 0.8 + r }, dt);
    const step = (k, x, n, id, rate, gain) => { const c = Math.floor(x / n); if (this.edge(k, c)) S.play('ratchet', { at: this.place(id), gain, rate }); }; step('sd', s.standRig.drive.x, 0.12, 'stand', 0.6, 0.35); step('vi', s.vice.drive.x, 0.004, 'vice', 0.5, 0.22);
  }
  ui(kind) { this.S.play(kind, { gain: kind === 'switch' ? 0.34 : 0.13 }); }
}
