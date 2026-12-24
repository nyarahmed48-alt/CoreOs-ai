// The standby diesel generator as a machine you can run, load, open and rebuild. It is the many-cylinder engine with
// an alternator behind it, and a panel and transfer switch that decide for themselves what to do about the mains.
import * as THREE from 'three';
import { Builder, PI, rbox, cyl, pipe } from '../core/geo.js';
import { num } from '../core/store.js';
import { canvasTexture } from '../core/textures.js';
import { followCut } from '../engine/skin.js';
import { DIESEL } from '../engine/multi.js';
import { Multi, FIX } from '../engine/multi3d.js';
import { TURBO, STACK, PANEL, ATS, SPOTS, RADZ } from '../engine/dieselParts.js';
import { DieselGen, DRATED, BANK, ALARMS } from './dieselGen.js';

const clamp = THREE.MathUtils.clamp, Z = PI / 2, make = (fn) => { const b = new Builder(), g = new THREE.Group(); fn(b); b.build(g); return g; };
const OVER = {
  noun: 'generator', ui: 'diesel', voice: 'diesel', bench: 'd-pad', scale: 1.2, lift: 0.30, tray: { w: 0.62, d: 0.34 }, stays: 'The chassis, the block and the switch cabinet stay where they are. Everything else comes off them.',
  fix: { ...FIX, injector: 'Clean and reset the nozzle', pump: 'Fit new seals and plungers', turbo: 'Balance the wheels and fit new bearings', stator: null },
  closed: ['rocker', 'timing', 'sump', 'head', 'intake', 'exhaust', 'pulley', 'fly', 'oilpump', 'inj1', 'inj2', 'inj3', 'inj4'].map((q) => 'd-' + q),
  moving: ['pulley', 'sprocketI', 'sprocketE', 'rodcap1', 'rodcap2', 'rodcap3', 'rodcap4', 'fly', 'fan', 'altrotor'].map((q) => 'd-' + q),
  cutBox: { at: { z: 0.0415, x: 0, y: 0.17 }, x: [-0.76, 0.36], y: [-0.36, 1.02], z: [-0.96, 0.48], c: [0, 0.10, -0.24], h: [0.40, 0.46, 0.74], names: { z: 'Front', x: 'Side', y: 'Top' } },
  worn: [['filter', 0, 0.8], ['strain', 0.2, 0.75], ['inj2', 0.5, 0.6], ['inj4', 0.2, 0.7], ['turbo', 0.45, 0], ['rings1', 0.4, 0], ['rings3', 0.7, 0], ['valveE2', 0.55, 0.5], ['valveI4', 0.3, 0.5], ['mains', 0.35, 0], ['water', 0.5, 0], ['gasket', 0.35, 0], ['pump', 0.3, 0], ['alt', 0.25, 0]].map(([q, ...v]) => ['d-' + q, ...v]),
};

// A steel box full of heating wire. It turns the generator's whole output into hot air, so it can be tested without a building.
class LoadBank {
  constructor(m) {
    const w = 0.300, h = 0.440, d = 0.250, x = -0.580, z = -0.190, y0 = m.table, g = make((b) => {
      const y = y0 + 0.055 + h / 2; for (const s of [-1, 1]) { b.add(rbox(0.008, h, d, 0.003), 'red', s * (w / 2 - 0.004), y, 0); b.add(rbox(w, 0.008, d, 0.003), 'red', 0, y + s * (h / 2 - 0.004), 0); for (const q of [-1, 1]) { b.add(cyl(0.024, 0.018, 22), 'rubber', s * 0.115, y0 + 0.024, q * 0.095, 0, 0, Z); b.add(rbox(0.010, 0.036, 0.030, 0.002), 'steel', s * 0.099, y0 + 0.043, q * 0.095); } }
      b.add(rbox(w - 0.010, h - 0.010, 0.006, 0.002), 'galv', 0, y, -d / 2 + 0.004); b.add(rbox(w - 0.010, 0.100, 0.010, 0.002), 'graphite', 0, y0 + 0.112, d / 2 - 0.006); for (let k = 0; k <= 12; k++) b.rod([-w / 2 + 0.008, y0 + 0.172 + k * 0.0255, d / 2 - 0.004], [w / 2 - 0.008, y0 + 0.172 + k * 0.0255, d / 2 - 0.004], 0.0016, 'chrome', 6); for (const s of [-1, 0, 1]) b.rod([s * 0.095, y0 + 0.166, d / 2 - 0.007], [s * 0.095, y0 + 0.486, d / 2 - 0.007], 0.0016, 'chrome', 6);
      b.add(pipe([[-0.060, y0 + 0.500, 0], [-0.060, y0 + 0.530, 0], [0.060, y0 + 0.530, 0], [0.060, y0 + 0.500, 0]], 0.007, 12), 'steel'); b.add(rbox(0.060, 0.040, 0.004, 0.001), 'plastic', -0.085, y0 + 0.112, d / 2 + 0.001);
      b.add(pipe([[0.10, y0 + 0.090, -d / 2], [0.10, y0 + 0.060, -d / 2 - 0.040], [0.080, y0 + 0.012, -d / 2 - 0.120], [0.040, y0 + 0.012, -d / 2 - 0.200], [0.020, y0 + 0.030, -d / 2 - 0.262], [0.020, y0 + 0.080, -d / 2 - 0.300]], 0.0085, 12), 'rubber');
    });
    this.rods = [0, 1, 2].map((k) => { const mat = new THREE.MeshStandardMaterial({ color: 0xa79e92, roughness: 0.6, emissive: 0xff3a0a, emissiveIntensity: 0 }), b = new Builder(); for (let i = 0; i < 4; i++) for (const q of [0, 1]) b.add(cyl(0.0050, w - 0.024, 10), mat, 0, y0 + 0.190 + (k * 4 + i) * 0.0265, 0.045 - q * 0.075, 0, 0, Z); g.add(b.build()); return mat; });
    g.position.set(x, 0, z); m.root.add(g); this.group = g; const gen = m.gen; this.T = 293;
    m.shop.item('d-bank', g, { machine: m, name: 'Load bank', kind: 'Test equipment', big: true, text: 'Heating wire in a box: it turns electricity into hot air. Slide the load up and watch the engine sag, the governor add fuel, and the turbo catch up.', facts: [['Largest load', `${BANK} kW`], ['Generator rating', `${DRATED.kw} kW`]], view: { t: m.at(x, y0 + 0.28, z), th: 0.35, ph: 1.2, fit: 0.42 },
      controls: [{ type: 'slider', label: 'Load', unit: 'kW', min: 0, max: BANK, step: 1, get: () => gen.bank, set: (v) => { gen.bank = v; gen.poke(); } }, { type: 'readout', label: 'Drawing now', get: () => `${m.bankKw.toFixed(1)} kW` }] });
  }
  frame(dt, kw) { // the wire warms and cools with what it is really given
    const to = 293 + 760 * Math.pow(kw / BANK, 0.42); this.T += (to - this.T) * Math.min(1, dt / 2.2); const g = clamp((this.T - 720) / 330, 0, 1), k = Math.round(g * 60); if (k !== this.k) { this.k = k; for (const m of this.rods) m.emissiveIntensity = g * 2.2; return true; } return false;
  }
}

export class DieselSet extends Multi {
  constructor(shop, bench) { const gen = new DieselGen(); super(shop, bench, DIESEL, 'd', OVER, gen); }
  stage(gen) {
    this.gen = gen; this.bankBox = new LoadBank(this); this.rig = this.bankBox.group;
    // Cables between the cabinet, the alternator and the wall. They stay when parts come off, like the wiring in a real plant room.
    const y = this.table + 0.012, c = make((b) => { b.add(pipe([[-0.079, 0.207, -0.440], [-0.110, 0.206, -0.440], [-0.210, 0.10, -0.440], [-0.290, -0.10, -0.450], [-0.330, y + 0.04, -0.470], [-0.380, y, -0.520], [-0.460, y, -0.620], [ATS.x + 0.050, y + 0.002, ATS.z + 0.02], [ATS.x + 0.050, y + 0.080, ATS.z - 0.04]], 0.0110, 12), 'rubber'); b.add(pipe([[ATS.x - 0.050, y + 0.080, ATS.z - 0.04], [ATS.x - 0.050, y + 0.002, ATS.z - 0.04], [ATS.x - 0.090, y, ATS.z - 0.16], [ATS.x - 0.300, y, ATS.z - 0.32], [-1.200, y, -1.040], [-1.460, y, -1.050], [-1.500, y + 0.06, -1.050], [-1.500, y + 0.32, -1.050]], 0.0110, 12, 90), 'rubber'); b.add(rbox(0.070, 0.180, 0.140, 0.006), 'plasticGrey', -1.488, y + 0.40, -1.050); b.add(rbox(0.012, 0.050, 0.030, 0.003), 'plasticRed', -1.449, y + 0.41, -1.050); }); c.traverse((o) => { o.userData.noPick = true; }); this.root.add(c);
  }
  dress() {
    super.dress(); const P = this.get('d-panel').group, plane = (w, h, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.rotation.y = Z; m.position.set(x, y, z); m.userData.noPick = true; m.raycast = () => {}; P.add(m); return m; }, x = PANEL.x + 0.0062;
    this.lcd = document.createElement('canvas'); this.lcd.width = 512; this.lcd.height = 256; this.lcdTex = new THREE.CanvasTexture(this.lcd); this.lcdTex.colorSpace = THREE.SRGBColorSpace; this.lcdTex.anisotropy = 4;
    this.screen = plane(0.160, 0.080, new THREE.MeshBasicMaterial({ map: this.lcdTex, toneMapped: false, name: 'glass' }), x + 0.0003, ...SPOTS.lcd);
    const [y0, y1, z0, z1] = [PANEL.y0, PANEL.y1, PANEL.z0, PANEL.z1], tex = canvasTexture(1024, Math.round((1024 * (y1 - y0)) / (z1 - z0)), (c, w, h) => {
      const k = w / (z1 - z0), at = (py, pz) => [(z1 - pz) * k, (y1 - py) * k], t = (s, py, pz, f = 30) => { c.font = `600 ${f}px Arial`; const [a, b] = at(py, pz); c.fillText(s, a, b); }; c.clearRect(0, 0, w, h); c.fillStyle = '#eef1ef'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const [ly, lz] = SPOTS.leds; ['Alarm', 'Mains', 'Running', 'On load'].forEach((s, i) => t(s, ly - 0.0185, lz[i], 27)); const [ky, kz] = SPOTS.knob; t('Off', ky + 0.030, kz + 0.018); t('Manual', ky + 0.040, kz); t('Auto', ky + 0.030, kz - 0.020); t('Emergency stop', SPOTS.stop[0] - 0.038, SPOTS.stop[1] + 0.004, 28);
    });
    this.print = plane(z1 - z0, y1 - y0, new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, name: 'glass' }), PANEL.x + 0.0032, (y0 + y1) / 2, (z0 + z1) / 2);
    this.leds = [0xff2a14, 0x35d060, 0x35d060, 0xffb020].map((c, i) => { const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(c).multiplyScalar(0.12), emissive: c, emissiveIntensity: 0, roughness: 0.3 }), l = new THREE.Mesh(new THREE.SphereGeometry(0.0052, 16, 10), m); l.position.set(PANEL.x + 0.0045, SPOTS.leds[0], SPOTS.leds[1][i]); l.userData.noPick = true; P.add(l); return m; });
    // Printed on the cabinet door
    const dt = canvasTexture(512, 256, (c, w, h) => { c.fillStyle = '#d99b12'; c.fillRect(0, 0, w, h); c.fillStyle = '#17212b'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '700 74px Arial'; c.fillText('400 volts', w / 2, 88); c.font = '600 44px Arial'; c.fillText('Two live supplies', w / 2, 176); }), s = new THREE.Mesh(new THREE.PlaneGeometry(0.120, 0.060), new THREE.MeshStandardMaterial({ map: dt, roughness: 0.5, name: 'glass' })); s.position.set(ATS.x, 0.020, ATS.z + ATS.d / 2 + 0.0074); s.userData.noPick = true; s.raycast = () => {}; this.get('d-atsdoor').group.add(s);
    this.flat = [this.screen, this.print, s]; for (const q of this.flat) followCut(q); this.lcdKey = ''; this.cap = 0; this.kpos = { kn: 0, kg: 1 };
  }
  sliced() { super.sliced(); const cut = this.cut; for (const q of this.flat) { q.material.clippingPlanes = cut.on ? [cut.plane] : null; q.material.needsUpdate = true; } }
  tailAt() { if (this.on('d-stack')) return [STACK[0], STACK[1] + 0.004, STACK[2]]; if (this.on('d-turbo')) return [TURBO.x, TURBO.y, -0.115]; return [TURBO.x, TURBO.y - 0.045, -0.045]; }
  get steamAt() { return [0.12, 0.33, RADZ]; }
  get bankKw() { const g = this.gen, v = g.powered ? g.out.load : 0; return g.bank * (v / 230) ** 2; }

  // --- what may come off, and what the sheet offers ---
  whyNot(p) {
    const g = this.gen; if ((p.id === 'd-kn' || p.id === 'd-kg') && (g.mains || g.out.v > 40)) return 'Both sides of it may be live. Switch the mains off first.'; if (p.id === 'd-rad' && this.sim.Tc > 353) return 'The coolant is hot and under pressure. Let it cool first.'; return super.whyNot(p);
  }
  get cutLabel() { return 'Plugged in'; }
  canCut(k) { return /^inj\d$/.test(k); }
  sigMore(p) { const g = this.gen; return super.sigMore(p) + [g.mode, g.mains, g.estop, g.tripped, g.alarm, g.source, this.still].join(); }
  offers(p, c, btn, note) {
    super.offers(p, c, btn, note); const g = this.gen, live = this.inEngine(p), tog = (label, get, set) => c.push({ type: 'toggle', label, get, set: (v) => { set(v); g.poke(); this.dirtyPose = true; } });
    if (p.id === 'd-panel' && live) { c.push({ type: 'readout', label: 'Controller', get: () => this.says() }); tog('Emergency stop pressed', () => g.estop, (v) => { g.estop = v; }); if (g.alarm && g.alarm !== 'breaker') btn('Reset the alarm', () => this.tell(g.press('reset'))); if (g.tripped) btn('Reset the breaker', () => this.resetBreaker()); }
    if (p.id === 'd-battery') { c.push({ type: 'readout', label: 'Meter on Volts', get: () => `${(g.hw.battery ? g.vb : g.battery.e).toFixed(1)} V` }, { type: 'readout', label: 'Charge', get: () => `${Math.round(g.battery.soc * 100)}%` }); btn(g.battery.soc > 0.4 ? 'Leave the lights on overnight' : 'Charge it fully', () => { g.battery.soc = g.battery.soc > 0.4 ? 0.02 : 1; this.say(g.battery.soc > 0.4 ? 'Battery fully charged.' : 'The battery is flat now. See what the controller makes of that.'); this.refit(); }, true); }
    if (p.id === 'd-ats' || p.id === 'd-atsdoor') { tog('Mains switched on', () => g.mains, (v) => { g.mains = v; }); c.push({ type: 'readout', label: 'Feeding the workshop', get: () => ({ mains: 'Mains', gen: 'Generator', gap: 'Changing over', none: 'Nothing' })[g.source] }); }
    if (p.id === 'd-alt') { c.push({ type: 'readout', label: 'Meter on Volts', get: () => `${Math.round(g.out.v)} V` }, { type: 'readout', label: 'Meter on Ohms', get: () => (!this.still ? 'Stop the engine first' : p.broken ? '0.60 Ω, uneven' : `${(0.10 * (1 + 0.0039 * (g.Tw - 293))).toFixed(2)} Ω a phase`) }); }
  }
  tell(t) { if (t) this.say(t); this.dirtyPose = true; }
  says() {
    const g = this.gen; if (!g.hw.panel) return 'The panel is off'; if (!g.brain) return 'No battery voltage'; if (g.alarm) return ALARMS[g.alarm]; if (g.hold && g.mode === 'auto' && !g.mains && g.state === 'ready') return 'Waiting: work in progress';
    return { ready: g.mode === 'off' ? 'Off' : g.mode === 'auto' ? (g.mains ? 'Mains healthy, standing by' : 'Mains lost') : 'Ready to start', crank: `Starting, try ${g.tries} of 3`, rest: 'Resting before another try', run: g.source === 'gen' ? 'Running, on load' : 'Running, off load', cool: 'Cooling down before it stops', stopping: 'Stopping', dead: 'No battery voltage' }[g.state];
  }
  resetBreaker() { if (!this.gen.resetBreaker()) this.say('It is still hot and will not latch. Give it half a minute.'); this.dirtyPose = true; }
  hurt(w, a, i) {
    if (w === 'stator') { const p = this.get('d-alt'); p.wearV = Math.min(1, p.wearV + a); if (p.wearV >= 1 && !p.broken) { p.broken = 'Burnt out'; this.say('The alternator has burnt out. The varnish melted and the coils have shorted together.'); this.refit(); } this.stale = true; return; } super.hurt(w, a, i);
  }
  wornBy(w, a) { if (w === 'bearings' && a < 1) { const p = this.get('d-turbo'); p.wearV = Math.min(1, p.wearV + a * 0.7); } } // the turbo runs on the same oil
  feel(h, on, e, cl) {
    const q = (n) => on(n), H = this.gen.hw; h.hoses = q('hoseT') && q('hoseB') && q('rad'); h.draught = q('fan') && q('pulley') ? 1 : 0.08; h.pump = q('pump') && q('belt') && q('water') && q('strain') ? 1 : 0; h.turbo = q('turbo') && q('charge') && q('exhaust') && cl('turbo') > 0.2 ? 1 : 0; h.w.turbo = e('turbo'); h.w.pump = e('pump'); if (!q('stack')) h.exhaust = 0;
    const spin = q('altrotor') && q('fly') && q('altrear'); Object.assign(H, { rotor: spin ? 1 : 0, stator: q('alt'), avr: q('avr') && !this.get('d-avr').broken ? 1 : 0, exciter: q('altrear'), panel: q('panel'), battery: q('battery'), kn: q('kn'), kg: q('kg'), fuelFilter: q('strain'), burnt: this.get('d-alt').broken ? 1 : 0 }); H.w.fuelFilter = e('strain'); H.w.turbo = e('turbo'); this.gen.poke();
  }

  // --- running ---
  advance(dt) { const g = this.gen; g.hold = !!(this.moves.length || this.jobs.length || this.held || this.explode > 0 || this.hanging()); g.step(dt); }
  start() { const g = this.gen, w = (g.state === 'ready' && this.startWhy()) || g.press('start'); if (w) return this.say(w); this.paused = false; }
  startWhy() { if (this.explode > 0) return 'Close the exploded view first.'; const h = this.sim.hw, w = !h.crank ? 'There is no crankshaft to turn.' : null; if (this.moves.length || this.jobs.length || this.held) return 'Finish what you are doing first.'; if (this.sim.seized) return 'The engine is seized. It will not turn until the damaged parts are replaced.'; return w || this.hanging(); }
  fluids() { const s = this.sim, S = s.S; return [['Oil', 'oil', () => s.oil, S.oil], ['Coolant', 'coolant', () => s.coolant, S.coolant], ['Diesel', 'fuel', () => s.fuel, S.tank]]; }
  cool() { super.cool(); const g = this.gen; if (!this.still) return; g.Tw = 293; for (const q of g.ph) q.B.heat = 0; }
  fresh() { super.fresh(); const g = this.gen; g.clear(); g.reset(); this.lcdKey = ''; }
  stopNow() { super.stopNow(); const g = this.gen; g.order = false; if (!g.mains && g.mode === 'auto') g.mode = 'off'; g.reset(); if (!g.mains) g.source = 'none'; }
  more(r) { const g = this.gen; return { ...super.more(r), D: { mode: g.mode, on: [g.mains, g.lights, g.motor.want, g.bypass, g.estop, g.tripped], bank: g.bank, set: g.set, soc: r(g.battery.soc), Tw: r(g.Tw, 0), bar: r(g.motor.bar, 1) } }; }
  recall(d) {
    super.recall(d); const g = this.gen, q = d.D && typeof d.D === 'object' ? d.D : {}, o = Array.isArray(q.on) ? q.on : [];
    g.mode = ['off', 'manual', 'auto'].includes(q.mode) ? q.mode : 'auto'; g.order = false; g.mains = o[0] !== false; g.lights = o[1] !== false; g.motor.want = o[2] === true; g.bypass = o[3] === true; g.estop = o[4] === true; if (o[5] === true) { g.tripped = true; g.alarm = 'breaker'; for (const p of g.ph) p.B.on = false; }
    g.bank = num(q.bank, 0, BANK, 0); g.set = num(q.set, 1300, 1800, DRATED.rpm); g.battery.soc = num(q.soc, 0, 1, 0.95); g.Tw = num(q.Tw, 280, 600, 293); g.motor.bar = num(q.bar, 0, 8.2, 5.5); g.source = g.mains ? 'mains' : 'none'; this.sim.ign = false; g.poke();
  }

  // --- positions, all from the simulation ---
  also() {
    const g = this.gen, u = (id) => this.get(id).group.userData, P = u('d-panel'); u('d-turbo').spin.rotation.z = g.spin % (2 * PI); u('d-stack').cap.rotation.x = -this.cap * 1.25;
    P.knob.rotation.x = { off: 0.72, manual: 0, auto: -0.72 }[g.mode]; P.stop.position.x = PANEL.x + 0.004 - (g.estop ? 0.006 : 0); for (const k of ['kn', 'kg']) u('d-' + k).arm.position.z = ATS.z - 0.020 + 0.047 - this.kpos[k] * 0.007;
  }
  stirring() { return super.stirring() || this.gen.gapT > 0 || !!this.moved; }
  drawScreen() {
    const g = this.gen, o = g.out, s = this.sim, lit = g.brain ? 1 : 0, L = lit ? [this.says(), `${Math.round(s.rpm)} rpm`, `${o.hz.toFixed(1)} Hz`, `${Math.round(o.v)} V`, `${o.i.toFixed(0)} A`, `${Math.max(0, o.kw).toFixed(1)} kW`, `${Math.round(s.Tc - 273)} °C`, `${(s.oilP / 1e5).toFixed(1)} bar`] : [], key = lit + L.join('|') + g.alarm; if (key === this.lcdKey) return false; this.lcdKey = key;
    const c = this.lcd.getContext('2d'); c.fillStyle = lit ? (g.alarm ? '#f0c9c2' : '#c9dccb') : '#39423c'; c.fillRect(0, 0, 512, 256); if (lit) { c.fillStyle = '#132019'; c.textAlign = 'left'; c.textBaseline = 'middle'; let f = 36; do c.font = `700 ${f}px Arial`; while (c.measureText(L[0]).width > 476 && --f > 18); c.fillText(L[0], 18, 38); c.fillRect(18, 66, 476, 3); c.font = '600 38px Arial'; L.slice(1).forEach((t, i) => c.fillText(t, 18 + (i % 2) * 250, 98 + Math.floor(i / 2) * 44)); }
    this.lcdTex.needsUpdate = true; return true;
  }
  after(dt, live) {
    super.after(dt, live); const g = this.gen, s = this.sim, ease = Math.min(1, dt * 14); let move = false;
    // The rain cap is held up by the gas, and rattles at low flow; the contactors snap across
    const flow = clamp(s.mdot / 0.045, 0, 1), to = this.on('d-stack') && s.turning ? clamp(Math.sqrt(flow) * 1.1 + (s.paused ? 0 : (Math.random() - 0.5) * 0.10 * (1 - flow)), 0, 1) : 0; if (Math.abs(to - this.cap) > 0.004) { this.cap += (to - this.cap) * ease; move = true; }
    const closed = { kn: g.source === 'mains' && g.mains ? 1 : 0, kg: g.source === 'gen' ? 1 : 0 }; for (const k of ['kn', 'kg']) { const d = closed[k] - this.kpos[k]; if (Math.abs(d) > 0.002) { this.kpos[k] += d * Math.min(1, dt * 30); move = true; } }
    this.moved = move; if (move) this.dirtyPose = true;
    this.lcdT = (this.lcdT || 0) + dt; if (this.lcdT > 0.2) { this.lcdT = 0; if (this.drawScreen()) move = true; }
    const on = [g.brain && g.alarm ? 1 : 0, g.brain && g.mains ? 1 : 0, g.brain && g.running ? 1 : 0, g.brain && g.source === 'gen' ? 1 : 0], key = on.join(); if (key !== this.ledKey) { this.ledKey = key; on.forEach((v, i) => { this.leds[i].emissiveIntensity = v * 3.2; }); move = true; }
    return this.bankBox.frame(dt * this.rate, this.bankKw) || move;
  }
}
