// The portable generator as a machine you can run, load, open and rebuild. The parts that are fitted, and how
// worn they are, decide what is simulated; the simulation decides how everything moves.
import * as THREE from 'three';
import { PI, V } from '../core/geo.js';
import { num } from '../core/store.js';
import { Genset, GEN, TANK } from './genset.js';
import { PARTS, G, ARM, SPRING, LEVER, ROPE, PULL, SPOT, PZ, PANEL, TANKBOX } from './portableParts.js';
import { makeCut, followCut } from '../engine/skin.js';
import { Machine, list } from '../engine/machine.js';
import { PortableEffects } from './portableEffects.js';
import { LoadBoard } from './loadBoard.js';
import { canvasTexture } from '../core/textures.js';

const RAD = PI / 180, clamp = THREE.MathUtils.clamp, UP = V(0, 1, 0), SPOOL = 0.055;
const FIX = { filter: null, carb: 'Clean out the jet', plug: 'Clean the tip and set the gap', cams: 'Polish the lobes', seats: 'Lap the valve to its seat', head: 'Skim the face flat', gasket: null, piston: 'Dress the skirt', rings: null, bearings: null, brush: null, stator: null };
const INSIDE = ['g-cam', 'g-gov', 'g-tapI', 'g-tapE', 'g-pushI', 'g-pushE', 'g-rockI', 'g-rockE', 'g-springI', 'g-springE', 'g-valveI', 'g-valveE', 'g-piston', 'g-ring1', 'g-ring2', 'g-ring3', 'g-pin', 'g-rod', 'g-rodcap', 'g-crank', 'g-bearL', 'g-bearR', 'g-float', 'g-element'];
const CLOSED = ['g-head', 'g-gasket', 'g-cover', 'g-cover2', 'g-carb', 'g-muffler', 'g-plug', 'g-airbox', 'g-aircover', 'g-adapt', 'g-stator', 'g-rotor', 'g-rear', 'g-endcover', 'g-fly', 'g-fan', 'g-shroud', 'g-recoil', 'g-drain'];

const DEF = {
  pre: 'g', noun: 'generator', ui: 'genset', bench: 'genbench', lift: 0.0, axis: 'x', parts: PARTS, closed: CLOSED, inside: INSIDE, fix: FIX, tray: { w: 0.46, d: 0.30 }, gap: 0.004,
  moving: ['g-rodcap', 'g-cup', 'g-rotor', 'g-rockI', 'g-rockE'], carry: ['g-piston', 'g-head', 'g-rod', 'g-panel', 'g-cover2', 'g-rear', 'g-crank', 'g-carb', 'g-airbox', 'g-shroud'],
  stays: 'The frame and crankcase stay on the bench. Everything else comes off them.',
  cutBox: { at: { z: 0, x: 0, y: 0.10 }, x: [-0.22, 0.34], y: [-0.11, 0.38], z: [-0.18, 0.18], c: [0.06, 0.13, 0], h: [0.31, 0.27, 0.21], names: { z: 'Front', x: 'Side', y: 'Top' } },
  worn: [['g-element', 0, 0.85], ['g-carb', 0.35, 0.75], ['g-plug', 0.45, 0.5], ['g-brush', 0.75, 0], ['g-ring1', 0.5, 0], ['g-ring2', 0.45, 0], ['g-ring3', 0.6, 0], ['g-valveE', 0.45, 0.5], ['g-valveI', 0.3, 0.45], ['g-gasket', 0.3, 0], ['g-bearR', 0.35, 0], ['g-piston', 0.25, 0.5], ['g-head', 0.15, 0.5], ['g-cam', 0.3, 0]],
};

export class Portable extends Machine {
  constructor(shop, bench) {
    const gen = new Genset(); super(shop, bench, DEF, gen.sim, makeCut('max(0.0, position.x - 0.053) + abs(position.z) * 0.5'), gen);
  }
  stage(gen) { this.gen = gen; this.board = new LoadBoard(this); }
  dress() {
    this.fx = new PortableEffects(this);
    const liquid = (w, d, x, y, z, color, host) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1, d).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.78, name: 'oil' })); m.position.set(x, y, z); m.userData.noPick = true; host.add(m); return m; };
    this.oilMesh = liquid(0.098, 0.128, 0.004, -0.0775, -0.019, 0xb06a10, this.core); this.fuelMesh = liquid(0.440, 0.270, (TANKBOX.x0 + TANKBOX.x1) / 2, TANKBOX.y0 + 0.0025, 0, 0xd8b45a, this.get('g-tank').group);
    // Printing on the panel, and the low-oil warning lamp
    const label = canvasTexture(1024, 952, (c, w, h) => {
      const k = w / (PANEL.x1 - PANEL.x0), at = ([x, y]) => [(x - PANEL.x0) * k, (PANEL.y1 - y) * k]; c.clearRect(0, 0, w, h); c.fillStyle = '#eef1ef'; c.textAlign = 'center'; c.textBaseline = 'middle'; const t = (s, p, dy, f = 34) => { const [x, y] = at(p); c.font = `600 ${f}px Arial`; c.fillText(s, x, y + dy * k); };
      t('A  230 V', SPOT.outA, 0.0440); t('B  230 V', SPOT.outB, 0.0440); t('10 A', SPOT.breaker, 0.0440); t('Engine', SPOT.sw, 0.0310); t('Low oil', SPOT.led, -0.0140, 30); t('12 V DC', [SPOT.dc[0], SPOT.dc[1]], 0.0165, 30); t('Fuse 10 A', [SPOT.dc[0], SPOT.dc[1] - 0.030], 0.0150, 28);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(PANEL.x1 - PANEL.x0, PANEL.y1 - PANEL.y0), new THREE.MeshStandardMaterial({ map: label, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, name: 'glass' })); m.position.set((PANEL.x0 + PANEL.x1) / 2, (PANEL.y0 + PANEL.y1) / 2, PZ + 0.0018); m.raycast = () => {}; m.userData.noPick = true; this.printing = m; this.get('g-panel').group.add(m);
    this.lampMat = new THREE.MeshStandardMaterial({ color: 0x3a0d0a, emissive: 0xff2a14, emissiveIntensity: 0, roughness: 0.3 }); const l = new THREE.Mesh(new THREE.SphereGeometry(0.0044, 16, 10), this.lampMat); l.position.set(SPOT.led[0], SPOT.led[1], PZ + 0.0055); l.userData.noPick = true; this.get('g-panel').group.add(l);
    for (const q of [this.oilMesh, this.fuelMesh, this.printing, this.dial()]) followCut(q);
  }
  dial() { return this.get('g-meter').group.children.find((o) => o.material?.name === 'dial'); }
  hid(hide) { this.oilMesh.visible = !hide; }
  sliced() { this.board.key = ''; for (const q of [this.oilMesh, this.fuelMesh, this.printing, this.dial()]) { const m = q.material, cut = this.cut; m.clippingPlanes = cut.on ? [cut.plane] : null; m.side = cut.on ? THREE.DoubleSide : THREE.FrontSide; m.needsUpdate = true; } }

  // --- what may come off, and what the sheet offers ---
  plugged() { const g = this.gen; return [g.plugA.on && this.on('g-outA') && 'plug A', g.plugB.on && this.on('g-outB') && 'plug B', g.plug12.on && 'the battery lead'].filter(Boolean); }
  whyNot(p) {
    const g = this.gen; if (p.needsDry && this.sim.oil > 0.03) return 'Drain the oil first. Undo the brass plug low on the front of the crankcase.';
    if (p.id === 'g-panel' && this.on('g-panel') && this.plugged().length) return `Pull out ${list(this.plugged())} first.`;
    if ((p.id === 'g-outA' && g.plugA.on) || (p.id === 'g-outB' && g.plugB.on)) return `Pull out plug ${p.id.at(-1)} first.`;
    if (p.id === 'g-hose' && g.tap && g.tank > 0.01) return 'Close the fuel tap first, or the tank will empty itself over the bench.'; return null;
  }
  sigMore() { const g = this.gen; return [g.plugA.on, g.plugB.on, g.plug12.on, g.tap, g.choke, g.sw, g.poles, this.on('g-rotor'), this.on('g-stator'), g.B.on, g.fuse.blown, !!g.pull].join(''); }
  // What a multimeter on Ohms reads across an electrical part with the engine stopped
  ohms(p) {
    const g = this.gen, H = g.hw, w = H.w, warm = (T) => 1 + 0.0039 * (T - 293), t = (r) => (r === null ? 'OL, no path' : r < 100 ? `${r.toFixed(1)} Ω` : `${Math.round(r)} Ω`);
    if (p.id === 'g-stator') return t(0.9 * warm(g.Tw) * (p.broken ? 3 : 1)); if (p.id === 'g-rotor') return t(p.broken ? null : 22 * warm(g.Tr)); if (p.id === 'g-brush') return t(0.2 + 150 * Math.max(0, w.brush - 0.25) ** 1.5); if (p.id === 'g-breaker') return t(g.B.on ? 0.02 : null); if (p.id === 'g-rect') return `Fuse: ${t(g.fuse.blown ? null : 0.01)}`; return null;
  }
  offers(p, c, btn, note) {
    const g = this.gen, live = this.inEngine(p), tog = (label, get, set) => c.push({ type: 'toggle', label, get, set: (v) => { set(v); this.dirtyPose = true; } });
    if (this.ohms(p)) c.push({ type: 'readout', label: 'Meter on Ohms', get: () => (this.still ? this.ohms(p) : 'Stop the engine first') }); if (['g-outA', 'g-outB'].includes(p.id) && live) c.push({ type: 'readout', label: 'Meter on Volts', get: () => `${Math.round(g.out.v)} V` });
    if (['g-panel', 'g-outA', 'g-outB'].includes(p.id) && live && this.plugged().length && this.still) btn('Pull out the plugs', () => { g.plugA.on = g.plugB.on = g.plug12.on = false; this.dirtyPose = true; }, true);
    if (['g-tank', 'g-hose'].includes(p.id) && this.on('g-tank')) tog('Fuel tap open', () => g.tap, (v) => { g.tap = v; });
    if (p.id === 'g-carb') tog('Choke', () => g.choke, (v) => { g.choke = v; }); if (p.id === 'g-switch' && live) tog('Engine switch', () => g.sw, (v) => { g.sw = v; });
    if (p.id === 'g-breaker' && live) { c.push({ type: 'readout', label: 'Breaker', get: () => (g.B.on ? (g.B.heat > 0.6 ? 'On, and getting warm' : 'On') : 'Tripped') }); if (!g.B.on) btn('Reset the breaker', () => this.resetBreaker()); }
    if (p.id === 'g-recoil' && live) btn('Pull the cord', () => this.pull());
    if (p.id === 'g-rect' && g.fuse.blown) btn('Fit a new 12 V fuse', () => this.newFuse(), true);
    if (p.id === 'g-rotor' || p.id === 'g-stator') {
      c.push({ type: 'readout', label: 'Magnetic poles', get: () => `${g.poles}, so ${g.poles === 2 ? 3000 : 1500} rpm for 50 Hz` });
      if (!this.on('g-rotor') && !this.on('g-stator')) btn(`Swap to a ${g.poles === 2 ? 4 : 2}-pole rotor and stator`, () => this.setPoles(g.poles === 2 ? 4 : 2), true); else if (!live) note('With the rotor and stator both off, you can swap them for a set with a different number of poles.');
    }
  }
  setPoles(n) { const g = this.gen; g.poles = n; g.set = n === 2 ? 3000 : 1500; const u = this.get('g-rotor').group.userData; u.two.visible = n === 2; u.four.visible = n === 4; this.dirtyPose = true; this.say(`${n}-pole set ready. The governor is now set for ${g.set} rpm.`); }
  landed(p) { if (p.id === 'g-cam') { const s = this.sim; s.cam = 0; s.camPhi = s.phi; } }
  renewed(p) { if (p.id === 'g-valveI' || p.id === 'g-valveE') this.sim.bent[p.id.at(-1)] = false; }
  hurt(w, a) {
    const add = (ids) => ids.forEach((id) => { const p = this.get(id); p.wearV = Math.min(1, p.wearV + a); }), brk = (id, t) => { this.get(id).broken = t; };
    if (w === 'rings') add(['g-ring1', 'g-ring2', 'g-ring3']); if (w === 'gasket') add(['g-gasket']); if (w === 'bearings') { if (a >= 1) { brk('g-bearL', 'Welded solid'); brk('g-bearR', 'Welded solid'); brk('g-rod', 'Seized to the crank'); } else add(['g-bearL', 'g-bearR']); }
    if (w === 'valveI' || w === 'valveE') brk('g-' + w, 'Bent'); if (w === 'rod') brk('g-rod', 'Snapped'); if (w === 'piston') brk('g-piston', 'Scuffed and jammed');
    if (w === 'stator') { add(['g-stator']); const p = this.get('g-stator'); if (p.wearV >= 1 && !p.broken) { brk('g-stator', 'Burnt out'); this.say('The stator has burnt out. Its varnish melted and the turns have shorted together.'); this.refit(); } }
    this.stale = true; if (a >= 1) this.refit();
  }
  // Tells the physics exactly what is bolted together.
  sense() {
    const h = this.sim.hw, g = this.gen, H = g.hw, on = (id) => (this.inEngine(this.get(id)) ? 1 : 0), w = h.w, c = h.c, e = (id) => this.eff(id), shaft = on('g-crank') && on('g-cover2') && on('g-bearL') && on('g-bearR');
    Object.assign(h, { crank: shaft, piston: shaft && on('g-piston') && on('g-pin') && on('g-rod') && on('g-rodcap'), flywheel: on('g-fly'), starter: 0, head: on('g-head'), chain: on('g-cam'), plug: on('g-plug') && this.get('g-plug').self.T > 1, coil: on('g-coil') && on('g-lead') && on('g-fly'), injector: on('g-carb'), intake: on('g-carb'), exhaust: on('g-muffler'), filter: on('g-element') && on('g-airbox'), gasket: on('g-gasket'), liner: 1, rings: [on('g-ring1'), on('g-ring2'), on('g-ring3')], oilPump: 1, dipper: on('g-rodcap'), sump: on('g-cover2'), drain: on('g-drain') ? Math.min(1, this.get('g-drain').self.T / 18) : 0, shells: on('g-bearL') && on('g-bearR'), tensioner: 1, fan: on('g-fan') && on('g-fly'), shroud: on('g-shroud') });
    for (const k of ['I', 'E']) Object.assign(h, { ['cam' + k]: on('g-cam'), ['spring' + k]: on('g-spring' + k), ['valve' + k]: on('g-valve' + k), ['bucket' + k]: on('g-tap' + k) && on('g-push' + k) && on('g-rock' + k) });
    Object.assign(w, { rings: (e('g-ring1') * 2 + e('g-ring2') + e('g-ring3')) / 4, liner: 0, seats: Math.max(e('g-valveI'), e('g-valveE')), gasket: e('g-gasket'), plug: e('g-plug'), filter: e('g-element'), injector: 0, bearings: Math.max(e('g-bearL'), e('g-bearR')), oilPump: 0, waterPump: 0, piston: e('g-piston'), cams: e('g-cam') });
    Object.assign(c, { head: this.clampOf('g-head') * (1 - 0.45 * e('g-head')), rod: this.clampOf('g-rodcap'), sump: this.clampOf('g-cover2'), intake: this.clampOf('g-carb'), ladder: Math.min(this.clampOf('g-rockI'), this.clampOf('g-rockE')), exhaust: this.clampOf('g-muffler'), main: this.clampOf('g-cover2'), flywheel: Math.min(1, this.clampOf('g-cup') * 2) });
    const field = on('g-rotor') && on('g-rear');
    Object.assign(H, { rotor: field, stator: on('g-stator'), avr: on('g-avr') && !this.get('g-avr').broken, brush: on('g-brush'), panel: on('g-panel'), breaker: on('g-breaker'), outA: on('g-outA'), outB: on('g-outB'), rect: on('g-rect'), gov: on('g-gov'), arm: on('g-arm') && this.clampOf('g-arm') > 0.1, hose: on('g-hose') && on('g-tank') && on('g-carb'), tank: on('g-tank'), recoil: on('g-recoil'), cup: on('g-cup'), float: on('g-float'), sw: on('g-switch') && on('g-panel'), burnt: this.get('g-stator').broken ? 1 : 0 });
    H.w.brush = e('g-brush'); H.w.carb = e('g-carb');
  }

  // --- running ---
  get live() { return super.live || !!this.gen?.pull; }
  advance(dt) { this.gen.step(dt); }
  stirring() { return this.board.busy; }
  pullWhy() {
    const h = this.gen.hw; if (this.moves.length || this.jobs.length || this.held) return 'Finish what you are doing first.'; if (this.explode > 0) return 'Close the exploded view first.';
    if (!this.on('g-recoil') || !this.on('g-shroud')) return 'The recoil starter is off, so there is no cord to pull.'; if (!this.sim.hw.crank) return 'There is no crankshaft to turn.'; if (!h.cup || !this.on('g-fly')) return 'The cord spins freely: the starter cup is off the crankshaft.';
    if (this.on('g-piston') && this.on('g-rod') && !this.on('g-rodcap')) return 'The connecting rod is hanging loose. Fit its cap before turning the crank.'; return null;
  }
  pull() {
    const g = this.gen, w = this.pullWhy() || g.yank(); if (w) return this.say(w); this.paused = false; if (!g.sw && !this.warnedSw) { this.warnedSw = true; this.say('The engine switch is off, so it will turn over but not fire.'); }
    else if (g.sw && this.sim.Tw < 303 && !g.choke && !this.warnedCold) { this.warnedCold = true; this.say('The engine is cold. Pull the choke out to start it.'); }
  }
  resetBreaker() { if (!this.gen.resetBreaker()) this.say('Its strip is still hot and will not latch. Give it half a minute.'); this.dirtyPose = true; }
  newFuse() { const f = this.gen.fuse; f.blown = false; f.heat = 0; this.dirtyPose = true; this.say('New 10 A fuse fitted.'); }
  turnBy(deg) { const s = this.sim; if (this.gen.pull) return; if (s.turning) { this.paused = true; s.stepAngle(deg); } else { const w = s.seized ? 'Seized solid. It will not turn.' : !s.hw.crank ? 'There is no crankshaft to turn.' : this.on('g-piston') && this.on('g-rod') && !this.on('g-rodcap') ? 'The connecting rod is hanging loose. Fit its cap before turning the crank.' : null; if (w) return this.say(w); s.nudge(deg); } this.dirtyPose = true; }
  fluids() { const s = this.sim, g = this.gen; return [['Oil', 'oil', () => s.oil, GEN.oil], ['Petrol', 'fuel', () => g.tank + s.fuel, TANK]]; }
  fill(what) {
    const s = this.sim, g = this.gen; if (what === 'oil') { if (!s.hw.sump || !s.hw.drain) return this.say(s.hw.sump ? 'It would run straight out of the drain hole.' : 'The side of the crankcase is open.'); s.oil = GEN.oil; }
    if (what === 'fuel') { if (!this.on('g-tank')) return this.say('Fit the fuel tank first.'); g.tank = TANK - s.fuel; } this.dirtyPose = true;
  }
  cool() { const s = this.sim, g = this.gen; if (!this.still) return this.say('Stop the engine first.'); s.Tw = s.Tc = s.To = s.Tb = s.Tx = s.ambient; g.Tw = g.Tr = 293; g.B.heat = 0; s.film = 1; this.dirtyPose = true; }
  fresh() { const g = this.gen; if (!g) return; const n = g.poles; g.clear(); g.reset(); g.poles = n; g.set = n === 2 ? 3000 : 1500; }
  stopNow() { super.stopNow(); if (this.gen) { this.gen.pull = null; this.gen.sw = false; this.gen.cord = 0; this.sim.pushing = 0; } }
  more(r) { const g = this.gen; return { G: { tank: r(g.tank), set: Math.round(g.set), poles: g.poles, on: [g.choke, g.tap, g.sw && this.live, g.plugA.on, g.plugB.on, g.plug12.on, g.B.on, g.fuse.blown, g.run, g.reversed], lamps: g.lamps.map((l) => [l.on ? 1 : 0, l.blown ? 1 : 0]), heaters: g.heaters.map((q) => (q.on ? 1 : 0)), soc: r(g.battery.soc), T: [r(g.Tw, 0), r(g.Tr, 0)] } }; }
  recall(d) {
    const g = this.gen, s = this.sim, q = d.G && typeof d.G === 'object' ? d.G : {}, o = Array.isArray(q.on) ? q.on : [], arr = (x) => (Array.isArray(x) ? x : []); s.bent.I = this.get('g-valveI').broken === 'Bent'; s.bent.E = this.get('g-valveE').broken === 'Bent';
    g.poles = q.poles === 4 ? 4 : 2; g.tank = num(q.tank, 0, TANK, TANK); g.set = num(q.set, 1300, 3600, g.poles === 2 ? 3000 : 1500); g.choke = o[0] === true; g.tap = o[1] !== false; g.sw = false; g.plugA.on = o[3] !== false; g.plugB.on = o[4] !== false; g.plug12.on = o[5] !== false; g.B.on = o[6] !== false; g.fuse.blown = o[7] === true; g.run = o[8] === true; g.reverse(o[9] === true);
    g.lamps.forEach((l, i) => { const v = arr(arr(q.lamps)[i]); l.on = !!v[0]; l.blown = !!v[1]; }); g.heaters.forEach((h, i) => { h.on = !!arr(q.heaters)[i]; }); g.battery.soc = num(q.soc, 0, 1, 0.4); const T = arr(q.T); g.Tw = num(T[0], 280, 600, 293); g.Tr = num(T[1], 280, 600, 293);
    const u = this.get('g-rotor').group.userData; u.two.visible = g.poles === 2; u.four.visible = g.poles === 4;
  }

  // --- positions, all from the simulation ---
  poseTarget(p, m) { const a = this.sim.phi * RAD; if (p.id === 'g-piston') m.setPosition(0, G.pinHeight(a) + p.exv.y * this.explodeNow, 0); if (p.id === 'g-crank') m.multiply(new THREE.Matrix4().makeRotationX(a)); if (p.id === 'g-cam') m.multiply(new THREE.Matrix4().makeRotationX(-(this.sim.phi * RAD) / 2)); }
  crankTurns(phi) { return ((this.sim.cycles * 2) % 5760) + phi / 360; }
  pose(phi, camPhi) {
    const a = phi * RAD, k = this.explodeNow, g = (id) => this.get(id).group, live = (id) => { const p = this.get(id); return p.attached && !p.move; }, s = this.sim, n = this.gen;
    if (live('g-crank')) g('g-crank').rotation.set(a, 0, 0);
    if (live('g-piston')) g('g-piston').position.set(0, G.pinHeight(a) + this.get('g-piston').exv.y * k, 0);
    if (this.on('g-rod')) g('g-rod').rotation.x = live('g-piston') ? -G.rodAngle(a) : 0;
    if (live('g-cam')) g('g-cam').rotation.set(-(camPhi * RAD) / 2, 0, 0);
    const was = s.camPhi; s.camPhi = camPhi; const lift = s.lifts(); s.camPhi = was;
    for (const q of ['I', 'E']) {
      const l = (this.on('g-cam') && s.hw['bucket' + q]) || s.bent[q] ? lift[q] : 0;
      for (const [id, d] of [['g-tap', l], ['g-push', l], ['g-valve', -l]]) if (live(id + q)) { const p = this.get(id + q); this.home(p, p.group.position).y += d; }
      if (live('g-rock' + q)) g('g-rock' + q).rotation.set(Math.asin(l / ARM), 0, 0);
      const sp = g('g-spring' + q).userData, H = SPRING.y1 - SPRING.y0, z = live('g-spring' + q) && this.on('g-valve' + q) ? l : 0; sp.coil.scale.y = (H - z) / H; sp.top.position.y = -z;
    }
    // Governor: the weights swing out with speed, the lever follows, and the link turns the throttle
    const rpm = s.rpm, gv = g('g-gov'), out = clamp((rpm / 3600) ** 2, 0, 1.15) * 0.62; if (live('g-gov')) gv.rotation.set(-((this.crankTurns(phi) * 2 * PI * 20) / 18), 0, 0); gv.userData.weights.forEach((w, i) => { w.rotation.z = (i ? 1 : -1) * out; });
    const u = g('g-carb').userData, A = g('g-arm').userData, open = n.gx, th = -PI / 2 + (open - 0.5) * 1.5; u.t.rotation.y = th; u.flap.rotation.y = 0.06 + open * 1.46; u.c.rotation.y = u.cflap.rotation.y = n.choke ? 0.05 : 1.45;
    A.lever.rotation.z = -Math.asin(clamp((0.020 * Math.cos(th)) / 0.086, -0.5, 0.5)); this.stretch(A, live('g-arm') && live('g-carb') && k < 0.01 ? u.t : null);
    // Starter cord
    const R = g('g-recoil').userData, x = n.cord, dir = PULL; R.rope.visible = x > 0.004; R.rope.scale.y = Math.max(0.001, x); R.rope.quaternion.setFromUnitVectors(UP, dir); R.grip.position.copy(ROPE).addScaledVector(V(0, 0, 1), 0.018 * clamp(1 - x * 6, 0, 1)).addScaledVector(dir, x); R.spool.rotation.x = x / SPOOL;
    if (x > 0.004) R.grip.quaternion.setFromUnitVectors(V(0, 0, 1), dir); else R.grip.quaternion.identity();
    g('g-tank').userData.tap.rotation.z = n.tap ? 0 : PI / 2; g('g-switch').userData.rocker.rotation.x = n.sw ? -0.16 : 0.16; g('g-breaker').userData.toggle.rotation.x = n.B.on ? -0.30 : 0.34;
  }
  // Governor link and spring, drawn between the points they join.
  stretch(A, lever) {
    const tip = V(-0.004, 0.086, 0.004).applyMatrix4(new THREE.Matrix4().makeRotationZ(A.lever.rotation.z)), to = lever ? V(0.020, 0.003, 0).applyEuler(lever.rotation).add(lever.position).sub(V(LEVER.x, LEVER.y, LEVER.z)) : tip.clone().add(V(-0.022, 0.014, 0)), d = to.clone().sub(tip), L = d.length();
    A.link.position.copy(tip); A.link.scale.y = L; A.link.quaternion.setFromUnitVectors(UP, d.divideScalar(L));
    const p = V(-0.0024, 0.052, 0.001).applyMatrix4(new THREE.Matrix4().makeRotationZ(A.lever.rotation.z)), e = V(0.050, 0.052, -0.006).sub(p), M = e.length(); A.coil.position.copy(p); A.coil.scale.x = M; A.coil.quaternion.setFromUnitVectors(V(1, 0, 0), e.divideScalar(M));
  }
  after(dt) {
    const s = this.sim, g = this.gen, set = (m, y, max) => { m.scale.y = Math.max(0.0004, y * max); }; set(this.oilMesh, clamp(s.oil / GEN.oil, 0, 1), 0.044); this.oilMesh.visible = !this.insideHidden && s.oil > 0.004; set(this.fuelMesh, clamp(g.tank / TANK, 0, 1), 0.086); this.fuelMesh.visible = g.tank > 0.01 && (this.cut.on || this.cut.xray);
    const n = this.get('g-meter').group.userData.needle, v = this.inEngine(this.get('g-meter')) ? Math.min(310, g.mv.rms) : 0; this.shownV = (this.shownV || 0) + (v - (this.shownV || 0)) * Math.min(1, dt * 9); n.rotation.z = -((this.shownV / 300) * 2 - 1) * 0.86;
    const lit = g.cut && g.sw && (s.turning || g.pull) ? 1 : 0; if (lit !== this.lit) { this.lit = lit; this.lampMat.emissiveIntensity = lit * 5; }
    return this.board.frame(dt) || Math.abs(v - this.shownV) > 0.5;
  }
}
