// The single-cylinder engine as a machine you can run, open and rebuild. Joins the parts to the physics:
// the simulation decides how the parts move, and the parts that are fitted decide what is simulated.
import * as THREE from 'three';
import { PI, V } from '../core/geo.js';
import { EngineSim, SPEC, pinHeight, rodAngle } from './physics.js';
import { PARTS, buildRig, chainLoop, beltLoop, LINKS, CHAINZ, PULLEY, PUMP, R19, SPRING, SUMPBOX } from './singleParts.js';
import { makeCut, followCut } from './skin.js';
import { Machine, wrap } from './machine.js';
import { SingleEffects } from './singleEffects.js';

const RAD = PI / 180, clamp = THREE.MathUtils.clamp, TOOTH = 360 / 19;
const FIX = { filter: null, injector: 'Flush the nozzle', plug: 'Clean the tip and set the gap', waterPump: 'Fit a new seal', cams: 'Polish the lobe', seats: 'Lap the valve to its seat', head: 'Skim the face flat', gasket: null, oilPump: 'Reface the gears', piston: 'Dress the skirt', rings: null, bearings: null, liner: 'Hone the bore' };
const CLOSED = ['e-rocker', 'e-timing', 'e-sump', 'e-head', 'e-intake', 'e-exhaust', 'e-plug', 'e-pulley', 'e-fly', 'e-coil', 'e-injector', 'e-oilpump'];
const INSIDE = ['e-chain', 'e-tension', 'e-guide', 'e-sprocketI', 'e-sprocketE', 'e-ladder', 'e-camI', 'e-camE', 'e-bucketI', 'e-bucketE', 'e-springI', 'e-springE', 'e-valveI', 'e-valveE', 'e-piston', 'e-ring1', 'e-ring2', 'e-ring3', 'e-pin', 'e-rod', 'e-rodcap', 'e-shells', 'e-liner', 'e-crank', 'e-mains', 'e-oilpump'];

const DEF = {
  pre: 'e', noun: 'engine', ui: 'single', bench: 'testbench', lift: 0.30, axis: 'z', parts: PARTS, closed: CLOSED, inside: INSIDE, fix: FIX, tray: { w: 0.44, d: 0.27 },
  moving: ['e-pulley', 'e-sprocketI', 'e-sprocketE', 'e-rodcap', 'e-fly'], carry: ['e-piston', 'e-head', 'e-rod', 'e-intake', 'e-camI', 'e-camE'],
  stays: 'The block stays on the rig. Everything else comes off it.',
  cutBox: { at: { z: 0, x: 0, y: 0.17 }, x: [-0.2, 0.2], y: [-0.14, 0.42], z: [-0.13, 0.13], c: [0, 0.13, 0], h: [0.16, 0.30, 0.16], names: { z: 'Front', x: 'Side', y: 'Top' } },
  worn: [['e-filter', 0, 0.8], ['e-plug', 0.42, 0.5], ['e-injector', 0.15, 0.4], ['e-ring1', 0.55, 0], ['e-ring2', 0.5, 0], ['e-ring3', 0.65, 0], ['e-liner', 0.45, 0], ['e-valveE', 0.5, 0.55], ['e-valveI', 0.3, 0.5], ['e-gasket', 0.35, 0], ['e-shells', 0.5, 0], ['e-mains', 0.4, 0], ['e-water', 0.45, 0], ['e-piston', 0.3, 0.5], ['e-head', 0.2, 0.45], ['e-camE', 0.35, 0]],
};

export class Single extends Machine {
  constructor(shop, bench) { super(shop, bench, DEF, new EngineSim(), makeCut('max(0.0, position.x - 0.073) + abs(position.z) * 0.7 + max(0.0, position.y - 0.29)')); }
  stage() {
    const rig = buildRig(this.table); this.root.add(rig); this.rig = rig;
    this.shop.item('e-rig', rig, { machine: this, name: 'Engine test rig', kind: 'Test equipment', text: 'Holds the engine on rubber mounts and gives it what a car would: a radiator with an electric fan, fuel, and a load. The yellow caliper squeezes the flywheel, so the engine has something to work against.', facts: [['Brake', '0 to 45 Nm'], ['Mounts', 'Rubber, 8 Hz']], view: { t: this.at(0, 0.12, 0), th: 0.5, ph: 1.2, fit: 0.42 }, big: true });
  }
  dress() {
    this.fx = new SingleEffects(this);
    // Oil you can see through a cut or X-rayed sump
    this.oilMesh = new THREE.Mesh(new THREE.BoxGeometry(SUMPBOX.w, 1, SUMPBOX.d).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0xb06a10, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.78, name: 'oil' }));
    this.oilMesh.position.y = SUMPBOX.y; this.oilMesh.userData.noPick = true; followCut(this.oilMesh); this.parts.get('e-sump').group.add(this.oilMesh);
  }
  hid(hide) { this.oilMesh.visible = !hide; }
  sliced() { const m = this.oilMesh.material, cut = this.cut; m.clippingPlanes = cut.on ? [cut.plane] : null; m.side = cut.on ? THREE.DoubleSide : THREE.FrontSide; m.needsUpdate = true; }
  poseTarget(p, m) { const a = this.sim.phi * RAD; if (p.id === 'e-piston') m.setPosition(p.home.p.x, pinHeight(a) + p.exv.y * this.explodeNow, 0); if (p.id === 'e-crank') m.multiply(new THREE.Matrix4().makeRotationZ(-a)); if (p.id === 'e-camI' || p.id === 'e-camE') m.multiply(new THREE.Matrix4().makeRotationZ(this.camRot(p.id.at(-1)))); }
  whyNot(p) { return p.needsDry && this.sim.oil > 0.03 ? 'Drain the oil first. Undo the drain plug on the right-hand side.' : null; }
  landed(p) {
    if (p.id === 'e-chain') {
      const s = this.sim; let d = wrap(s.camPhi - s.phi); if (d > 360) d -= 720; const teeth = Math.round(d / TOOTH); s.cam = teeth * TOOTH;
      this.say(teeth ? `Chain fitted ${Math.abs(teeth)} ${Math.abs(teeth) > 1 ? 'teeth' : 'tooth'} out. Take it off and line up the marks before you start the engine.` : 'Timing marks line up.');
    }
  }
  sigMore() { return this.on('e-chain'); }
  offers(p, c, btn) {
    if (['e-chain', 'e-camI', 'e-camE', 'e-sprocketI', 'e-sprocketE'].includes(p.id) && !this.on('e-chain') && this.still) {
      c.push({ type: 'readout', label: 'Timing marks', get: () => { let d = wrap(this.sim.camPhi - this.sim.phi); if (d > 360) d -= 720; const t = Math.round(d / TOOTH); return t ? `${Math.abs(t)} ${Math.abs(t) > 1 ? 'teeth' : 'tooth'} ${t > 0 ? 'ahead' : 'behind'}` : 'In line'; } });
      c.push({ type: 'slider', label: 'Turn the camshafts', unit: '°', min: 0, max: 720, step: 1, get: () => this.sim.camPhi, set: (v) => this.turnCams(v) }); btn('Line up the marks', () => this.align(), true);
    }
  }
  renewed(p) { if (p.id === 'e-valveI' || p.id === 'e-valveE') this.sim.bent[p.id.at(-1)] = false; }
  hurt(w, a) {
    const add = (ids) => ids.forEach((id) => { const p = this.get(id); p.wearV = Math.min(1, p.wearV + a); }), brk = (id, t) => { this.get(id).broken = t; };
    if (w === 'rings') add(['e-ring1', 'e-ring2', 'e-ring3', 'e-liner']); if (w === 'gasket') add(['e-gasket']); if (w === 'bearings') { if (a >= 1) { brk('e-shells', 'Welded solid'); brk('e-mains', 'Welded solid'); } else add(['e-shells', 'e-mains']); }
    if (w === 'valveI' || w === 'valveE') brk('e-' + w, 'Bent'); if (w === 'rod') { brk('e-rod', 'Bent'); brk('e-shells', 'Smashed'); } if (w === 'piston') { brk('e-piston', 'Scuffed and jammed'); brk('e-liner', 'Scored'); }
    this.stale = true; if (a >= 1) { this.refit();  }
  }
  // Tells the physics exactly what is bolted together.
  sense() {
    const h = this.sim.hw, on = (id) => (this.inEngine(this.get(id)) ? 1 : 0), w = h.w, c = h.c, e = (id) => this.eff(id), linked = on('e-piston') && on('e-pin') && on('e-rod') && on('e-rodcap') && on('e-crank');
    Object.assign(h, { crank: on('e-crank') && on('e-bed'), piston: linked, flywheel: on('e-fly'), starter: on('e-starter') && this.clampOf('e-starter') > 0.2, head: on('e-head'), chain: on('e-chain'), plug: on('e-plug') && this.get('e-plug').self.T > 1, coil: on('e-coil'), injector: on('e-injector'), intake: on('e-intake'), exhaust: on('e-exhaust'), filter: on('e-filter'), gasket: on('e-gasket'), liner: on('e-liner'), rings: [on('e-ring1'), on('e-ring2'), on('e-ring3')], oilPump: on('e-oilpump'), sump: on('e-sump'), drain: on('e-drain') ? Math.min(1, this.get('e-drain').self.T / 30) : 0, waterPump: on('e-water'), belt: on('e-belt'), hoses: on('e-hoseT') && on('e-hoseB'), shells: on('e-shells') && on('e-mains'), tensioner: on('e-tension') });
    for (const k of ['I', 'E']) Object.assign(h, { ['cam' + k]: on('e-cam' + k) && on('e-sprocket' + k) && on('e-ladder'), ['spring' + k]: on('e-spring' + k), ['valve' + k]: on('e-valve' + k), ['bucket' + k]: on('e-bucket' + k) });
    Object.assign(w, { rings: (e('e-ring1') * 2 + e('e-ring2') + e('e-ring3')) / 4, liner: e('e-liner'), seats: Math.max(e('e-valveI'), e('e-valveE')), gasket: e('e-gasket'), plug: e('e-plug'), filter: e('e-filter'), injector: e('e-injector'), bearings: Math.max(e('e-shells'), e('e-mains')), oilPump: e('e-oilpump'), waterPump: e('e-water'), piston: e('e-piston'), cams: Math.max(e('e-camI'), e('e-camE')) });
    Object.assign(c, { head: this.clampOf('e-head') * (1 - 0.45 * e('e-head')), rod: this.clampOf('e-rodcap'), sump: this.clampOf('e-sump'), water: this.clampOf('e-water'), hoses: Math.min(this.clampOf('e-hoseT'), this.clampOf('e-hoseB')), intake: this.clampOf('e-intake'), ladder: this.clampOf('e-ladder'), exhaust: this.clampOf('e-exhaust'), oilPump: this.clampOf('e-oilpump'), pulley: Math.min(1, this.clampOf('e-pulley') * 2), main: this.clampOf('e-bed'), flywheel: this.clampOf('e-fly') });
  }
  recall() { const s = this.sim; s.bent.I = this.get('e-valveI').broken === 'Bent'; s.bent.E = this.get('e-valveE').broken === 'Bent'; }

  // --- running --------------------------------------------------------------------------
  startWhy() {
    const h = this.sim.hw, s = this.sim; if (this.moves.length || this.jobs.length || this.held) return 'Finish what you are doing first.';
    if (this.explode > 0) return 'Close the exploded view first.'; if (s.seized) return 'The engine is seized. It will not turn until the damaged parts are replaced.';
    if (!h.crank) return 'There is no crankshaft to turn.'; if (!this.inEngine(this.get('e-starter'))) return 'The starter motor is off the engine.'; if (!h.starter) return 'The starter motor is loose. Tighten its bolts.';
    if (!h.flywheel) return 'The starter turns the flywheel, and the flywheel is off.'; if (this.on('e-piston') && !this.on('e-rodcap')) return 'The connecting rod is hanging loose. Fit its cap before turning the crank.'; return null;
  }
  crankIt(on) { if (on) { const w = this.startWhy(); if (w) { this.say(w); return; } if (this.paused) this.paused = false; if (!this.sim.ign && !this.warnedIgn) { this.warnedIgn = true; this.say('Ignition is off, so it will turn over but not fire.'); } } this.sim.starter = on; }
  turnBy(deg) { const s = this.sim; if (s.turning) { this.paused = true; s.stepAngle(deg); } else { if (s.seized) return this.say('Seized solid. It will not turn.'); if (!s.hw.crank) return this.say('There is no crankshaft to turn.'); if (this.on('e-piston') && !this.on('e-rodcap')) return this.say('The connecting rod is hanging loose. Fit its cap before turning the crank.'); s.nudge(deg); if (s.blocked) this.say('It stops solid: a valve is touching the piston. The timing is out.'); } this.dirtyPose = true;  }
  align() { this.sim.camPhi = this.sim.phi; this.dirtyPose = true; }
  turnCams(deg) { const s = this.sim, was = s.camPhi; s.camPhi = wrap(deg); const l = s.lifts(); if (s.hw.head && s.hw.piston && Math.max(l.I, l.E) * 0.961 > 0.0083 + 0.195 - pinHeight(s.phi * RAD)) { s.camPhi = was; this.say('The valve is touching the piston.'); } this.dirtyPose = true; }
  fluids() { const s = this.sim; return [['Oil', 'oil', () => s.oil, SPEC.oil], ['Coolant', 'coolant', () => s.coolant, SPEC.coolant], ['Petrol', 'fuel', () => s.fuel, SPEC.tank]]; }
  fill(what) {
    const s = this.sim; if (what === 'oil') { if (!s.hw.sump || !s.hw.drain) return this.say(s.hw.sump ? 'It would run straight out of the drain hole.' : 'There is no sump to hold it.'); s.oil = SPEC.oil; } if (what === 'coolant') { if (!s.hw.hoses || !s.hw.waterPump || !s.hw.head || !s.hw.gasket || !s.hw.liner) return this.say('The cooling system is open. Fit the hoses, pump, head and gasket first.'); s.coolant = SPEC.coolant; } if (what === 'fuel') s.fuel = SPEC.tank; this.dirtyPose = true; 
  }
  cool() { const s = this.sim; if (!this.still) return this.say('Stop the engine first.'); s.Tw = s.Tc = s.To = s.Tb = s.Tx = s.ambient; s.film = 1; this.dirtyPose = true; }

  // How far each kind of view goes on being an honest picture: positions always come from the simulation.
  camRot(k) { return -(((this.sim.camPhi - SPEC.cam[k]) / 2) * RAD) + PI + (k === 'I' ? 1 : -1) * SPEC.valve.tilt; }
  pose(phi, camPhi) {
    const a = phi * RAD, k = this.explodeNow, g = (id) => this.get(id).group, live = (id) => { const p = this.get(id); return p.attached && !p.move; };
    if (live('e-crank')) { g('e-crank').rotation.set(0, 0, -a); }
    const joined = this.on('e-rodcap') && this.on('e-rod') && this.on('e-pin') && live('e-piston');
    if (live('e-piston')) { const p = g('e-piston'); p.position.set(0, pinHeight(a) + this.get('e-piston').exv.y * k, 0); }
    if (this.on('e-rod')) g('e-rod').rotation.z = live('e-piston') ? rodAngle(a) : 0; void joined;
    const was = this.sim.camPhi; this.sim.camPhi = camPhi; const lift = this.sim.lifts();
    for (const s of ['I', 'E']) {
      if (live('e-cam' + s)) g('e-cam' + s).rotation.set(0, 0, this.camRot(s));
      const l = this.on('e-cam' + s) && this.inEngine(this.get('e-cam' + s)) || this.sim.bent[s] ? lift[s] : 0, d = V(...PARTS.find((q) => q.id === 'e-bucket' + s).out).multiplyScalar(-l);
      for (const n of ['bucket', 'valve']) if (live(`e-${n}${s}`)) { const p = this.get(`e-${n}${s}`); this.home(p, p.group.position).add(d); }
      const sp = g('e-spring' + s).userData, H = SPRING.y1 - SPRING.y0, q = live('e-spring' + s) && this.on('e-valve' + s) ? l : 0; sp.coil.scale.y = (H - q) / H; sp.top.position.y = -q;
    }
    this.sim.camPhi = was;
    if (live('e-chain')) this.poseChain(phi);
    const turn = a; g('e-belt').userData.map.offset.x = -((((turn + (this.sim.odo | 0) % 97 * 0) * PULLEY) / beltLoop.length) * 24) % 24;
    g('e-water').userData.spin.rotation.z = (-(this.crankTurns(phi) * 2 * PI) * PULLEY) / PUMP.r * (this.on('e-belt') ? 1 : 0); g('e-oilpump').userData.spin.rotation.z = (this.crankTurns(phi) * 2 * PI * 22) / 25;
    g('e-intake').userData.flap.rotation.z = PI / 2 - 0.06 - this.sim.throttle * 1.48 + PI / 2 - PI / 2;
    const pn = g('e-starter').userData.pinion; this.pin = clamp((this.pin || 0) + (this.sim.starter ? 0.2 : -0.2), 0, 1); pn.position.z = -0.074 - this.pin * 0.0135; if (this.pin > 0.9) pn.rotation.z = this.crankTurns(phi) * 2 * PI * (104 / 11);
  }
  crankTurns(phi) { return ((this.sim.cycles * 2) % 5720) + phi / 360; }
  poseChain(phi) {
    const { links } = this.get('e-chain').group.userData, m = this._m || (this._m = new THREE.Matrix4()), L = chainLoop.length, run = (this.crankTurns(phi) * 2 * PI * R19) % L;
    for (let i = 0; i < LINKS; i++) { const [x, y, a] = chainLoop.at(run + (i / LINKS) * L), c = Math.cos(a - PI / 2), s = Math.sin(a - PI / 2), z = i % 2 ? 1 : 0.74; m.set(c, -s, 0, x, s, c, 0, y, 0, 0, z, CHAINZ, 0, 0, 0, 1); for (const l of links) l.setMatrixAt(i, m); }
    for (const l of links) { l.instanceMatrix.needsUpdate = true; l.boundingSphere = null; }
  }
  stirring() { return this.pin > 0; }
  after(dt, live) {
    const s = this.sim, lvl = clamp(s.oil / SPEC.oil, 0, 1); this.oilMesh.scale.y = Math.max(0.0004, lvl * 0.048); this.oilMesh.visible = !this.insideHidden && s.oil > 0.004;
    if (s.Tc > 355 || live) this.rig.userData.fan.rotation.z -= dt * (s.Tc > 355 ? 26 : 0);
  }
}
