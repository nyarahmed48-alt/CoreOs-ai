// An engine with several cylinders as a machine you can run, open and rebuild. Every cylinder reports its own parts
// to the physics, so one dead coil, one bent valve or one loose rod cap troubles that cylinder and no other.
import * as THREE from 'three';
import { PI, V } from '../core/geo.js';
import { num } from '../core/store.js';
import { SPEC, pinHeight, rodAngle } from './physics.js';
import { MultiSim, order } from './multi.js';
import { chainLoop, LINKS, CHAINZ, PULLEY, R19, SPRING, D } from './singleParts.js';
import { buildParts, buildRig, lean } from './multiParts.js';
import { makeCut, followCut } from './skin.js';
import { Machine, wrap, list } from './machine.js';
import { MultiEffects } from './multiEffects.js';

const RAD = PI / 180, clamp = THREE.MathUtils.clamp, TOOTH = 360 / 19;
export const FIX = { filter: null, injector: 'Flush the nozzle', plug: 'Clean the tip and set the gap', waterPump: 'Fit a new seal', cams: 'Polish the lobes', seats: 'Lap the valve to its seat', head: 'Skim the face flat', gasket: null, oilPump: 'Reface the gears', piston: 'Dress the skirt', rings: null, bearings: null };
const away = (d) => (d > 360 ? d - 720 : d), plural = (n) => `${n} ${n > 1 ? 'teeth' : 'tooth'}`;

export function carDef(spec, pre, over = {}) {
  const { L, parts } = buildParts(spec, pre), ids = parts.map((p) => p.id), like = (...k) => ids.filter((id) => k.some((q) => new RegExp(`^${pre}-${q}\\d?$`).test(id))), a = Math.abs(spec.lean[0]) * RAD, z = L.zp(0) + L.zo(0), zr = L.zf + 0.10;
  return {
    pre, noun: 'engine', ui: 'car', voice: spec.key, L, spec, bench: 'carbench', lift: 0.34, axis: 'z', parts, fix: FIX, tray: { w: 0.62, d: 0.30 }, gap: 0.008, snug: true,
    closed: like('rocker', 'timing', 'sump', 'head', 'intake', 'exhaust', 'plug', 'pulley', 'fly', 'coil', 'injector', 'oilpump'),
    inside: like('chain', 'tension', 'guide', 'sprocketI', 'sprocketE', 'ladder', 'camI', 'camE', 'bucketI', 'bucketE', 'springI', 'springE', 'valveI', 'valveE', 'piston', 'rings', 'pin', 'rod', 'rodcap', 'shells', 'crank', 'mains', 'oilpump', 'gasket'),
    moving: like('pulley', 'sprocketI', 'sprocketE', 'rodcap', 'fly'), carry: like('piston', 'head', 'rod', 'intake', 'camI', 'camE'), stays: 'The block stays on its mounts. Everything else comes off it.',
    cutBox: { at: { z, x: 0, y: 0.17 }, x: [-0.3, 0.3], y: [-0.14, 0.46], z: [-zr, zr], c: [0, 0.15, 0], h: [L.banks > 1 ? 0.34 : 0.22, 0.32, zr], names: { z: 'Front', x: 'Side', y: 'Top' } },
    along: `max(0.0, abs(position.x) * ${Math.cos(a).toFixed(4)} - position.y * ${Math.sin(a).toFixed(4)} - 0.073) + max(0.0, -position.z - ${(L.HL + 0.01).toFixed(4)}) + max(0.0, position.y - 0.36)`,
    worn: [['filter', 0, 0.8], ['plug2', 0.42, 0.5], ['plug4', 0.7, 0.3], ['injector3', 0.2, 0.6], ['rings1', 0.5, 0], ['rings3', 0.75, 0], ['valveE2', 0.6, 0.55], ['valveI4', 0.35, 0.5], ['shells2', 0.5, 0], ['mains', 0.4, 0], ['water', 0.5, 0], ['piston3', 0.4, 0.5], ...like('gasket', 'head', 'camE').map((q) => [q.slice(pre.length + 1), 0.35, 0.3])].map(([q, ...v]) => [`${pre}-${q}`, ...v]).filter(([q]) => ids.includes(q)), ...over,
  };
}

export class Multi extends Machine {
  constructor(shop, bench, spec, pre, over, gen) { const def = carDef(spec, pre, over); super(shop, bench, def, gen ? gen.sim : new MultiSim(spec), makeCut(def.along), gen); }
  bk(k) { return this.def.L.banks === 1 ? '' : k + 1; }
  build(x) { this.id = (s) => `${this.def.pre}-${s}`; super.build(x); }
  stage() {
    const L = this.def.L, S = this.def.spec, rig = buildRig(L, this.table); this.root.add(rig); this.rig = rig;
    this.shop.item(this.id('rig'), rig, { machine: this, name: `${S.name} test rig`, kind: 'Test equipment', text: `The ${S.name} on rubber mounts, with a radiator, fuel and a pair of brake calipers gripping the flywheel, so it has something to work against.`, facts: [['Firing order', order(S).join(', ')], ['Brake', `0 to ${S.brakeMax} Nm`]], view: { t: this.at(0, 0.14, 0), th: 0.5, ph: 1.12, fit: L.banks > 1 ? 0.56 : 0.52 }, big: true });
  }
  dress() {
    const L = this.def.L; this.fx = new MultiEffects(this);
    this.oilMesh = new THREE.Mesh(new THREE.BoxGeometry(0.179, 1, L.zf * 2 - 0.011).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0xb06a10, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.78, name: 'oil' }));
    this.oilMesh.position.y = -0.1298; this.oilMesh.userData.noPick = true; followCut(this.oilMesh); this.get(this.id('sump')).group.add(this.oilMesh);
    this.outs = new Map(); for (const p of this.parts.values()) if (/-bucket/.test(p.id)) this.outs.set(p.id.split('-bucket')[1], p.outv.clone());
  }
  hid(hide) { this.oilMesh.visible = !hide; }
  sliced() { const m = this.oilMesh.material, cut = this.cut; m.clippingPlanes = cut.on ? [cut.plane] : null; m.side = cut.on ? THREE.DoubleSide : THREE.FrontSide; m.needsUpdate = true; }

  // --- where the parts are ---------------------------------------------------------------
  cylOf(id) { const m = /(\d)$/.exec(id); return m ? this.sim.cyl[m[1] - 1] : null; }
  bankOf(p) { return this.def.L.banks === 1 ? 0 : +p.id.at(-1) - 1; }
  seat(c, phi, into) { const L = this.def.L, q = L.cyl[c.i], [x, y, z] = lean(L.lean[c.bank], [0, pinHeight(this.sim.at(c, phi) * RAD), q.z]); return into.set(x, y, z); } // where a piston's pin is at this crank angle
  camTurn(k, v, cam) { const s = (v === 'I' ? -1 : 1) * this.def.L.side(k); return -(((cam - SPEC.cam[v]) / 2) * RAD) + PI - s * SPEC.valve.tilt; }
  camNow(k, phi) { const s = this.sim; return s.bankHw[k].chain ? wrap(phi + s.cams[k]) : s.camAt[k]; }
  poseTarget(p, m) {
    const s = this.sim, [, k] = p.id.split('-'); if (/^piston\d/.test(k)) { const v = this.seat(this.cylOf(k), s.phi, V()).addScaledVector(p.exv, this.explodeNow); m.setPosition(v); }
    if (k === 'crank') m.multiply(new THREE.Matrix4().makeRotationZ(-s.phi * RAD)); const c = /^cam([IE])/.exec(k); if (c) m.multiply(new THREE.Matrix4().makeRotationZ(this.camTurn(this.bankOf(p), c[1], this.camNow(this.bankOf(p), s.phi))));
  }
  crankTurns(phi) { return ((this.sim.cycles * 2) % 5720) + phi / 360; }
  pose(phi) {
    const L = this.def.L, s = this.sim, id = this.id, k = this.explodeNow, P = (n) => this.get(id(n)), live = (n) => { const p = P(n); return p.attached && !p.move; }, v = this._v || (this._v = V());
    if (live('crank')) P('crank').group.rotation.set(0, 0, -phi * RAD);
    for (const c of s.cyl) {
      const n = c.i + 1, b = this.bk(c.bank), ph = s.at(c, phi), up = live('piston' + n); if (up) { const p = P('piston' + n); this.seat(c, phi, p.group.position).addScaledVector(p.exv, k); }
      if (P('rod' + n).attached) P('rod' + n).group.rotation.z = up ? rodAngle(ph * RAD) : 0;
      const L0 = s.liftsOf(c, phi, this.camNow(c.bank, phi)), lift = { I: L0.I / this.k, E: L0.E / this.k }, head = P('head' + b).attached;
      for (const w of ['I', 'E']) {
        const l = head && P('spring' + w + n).attached && P('valve' + w + n).attached ? lift[w] : 0, out = this.outs.get(w + n);
        for (const q of ['bucket', 'valve']) if (live(q + w + n)) { const p = P(q + w + n); this.home(p, p.group.position).addScaledVector(out, -(q === 'bucket' && !P(`cam${w}${b}`).attached ? 0 : l)); }
        const sp = P('spring' + w + n).group.userData, H = SPRING.y1 - SPRING.y0; sp.coil.scale.y = (H - l) / H; sp.top.position.y = -l;
      }
    }
    for (let b = 0; b < L.banks; b++) { const q = this.bk(b), cam = this.camNow(b, phi); for (const w of ['I', 'E']) if (live('cam' + w + q)) P('cam' + w + q).group.rotation.set(0, 0, this.camTurn(b, w, cam)); if (live('chain' + q)) this.poseChain(P('chain' + q), phi); }
    const turns = this.crankTurns(phi) * 2 * PI, belt = this.on(id('belt')); P('belt').group.userData.map.offset.x = -(((turns * PULLEY) / L.belt.length) * 24) % 24; void v;
    P('water').group.userData.spin.rotation.z = belt ? (-turns * PULLEY) / L.pump.r : 0; P('oilpump').group.userData.spin.rotation.z = (turns * 22) / 25;
    const pn = P('starter').group.userData.pinion; this.pin = clamp((this.pin || 0) + (s.starter ? 0.2 : -0.2), 0, 1); pn.position.z = -0.074 - this.pin * 0.0135; if (this.pin > 0.9) pn.rotation.z = turns * (104 / 11); this.also(phi, turns);
  }
  also() { this.get(this.id('intake')).group.userData.flap.rotation.z = PI / 2 - 0.06 - this.sim.throttle * 1.48; }
  poseChain(p, phi) {
    const { links } = p.group.userData, m = this._m || (this._m = new THREE.Matrix4()), len = chainLoop.length, run = (this.crankTurns(phi) * 2 * PI * R19) % len;
    for (let i = 0; i < LINKS; i++) { const [x, y, a] = chainLoop.at(run + (i / LINKS) * len), c = Math.cos(a - PI / 2), s = Math.sin(a - PI / 2), z = i % 2 ? 1 : 0.74; m.set(c, -s, 0, x, s, c, 0, y, 0, 0, z, CHAINZ, 0, 0, 0, 1); for (const l of links) l.setMatrixAt(i, m); }
    for (const l of links) { l.instanceMatrix.needsUpdate = true; l.boundingSphere = null; }
  }
  stirring() { return this.pin > 0; }
  after(dt, live) {
    const s = this.sim, lvl = clamp(s.oil / s.S.oil, 0, 1); this.oilMesh.scale.y = Math.max(0.0004, lvl * 0.048); this.oilMesh.visible = !this.insideHidden && s.oil > 0.004;
    if (this.rig.userData.fan && (s.Tc > 355 || live)) this.rig.userData.fan.rotation.z -= dt * (s.Tc > 355 ? 26 : 0);
  }

  // --- what the player can do to it ----------------------------------------------------------
  whyNot(p) { return p.needsDry && this.sim.oil > 0.05 ? 'Drain the oil first. Undo the drain plug on the right-hand side.' : null; }
  landed(p) {
    if (!/-chain\d?$/.test(p.id)) return; const s = this.sim, b = this.bankOf(p), teeth = Math.round(away(wrap(s.camAt[b] - s.phi)) / TOOTH); s.cams[b] = teeth * TOOTH;
    this.say(teeth ? `Chain fitted ${plural(Math.abs(teeth))} out. Take it off and line up the marks before you start the engine.` : 'Timing marks line up.');
  }
  sigMore(p) { return `${p.off}${/chain|cam|sprocket/.test(p.id) ? this.on(this.id('chain' + this.bk(this.bankOf(p)))) : ''}`; }
  offers(p, c, btn) {
    const k = p.id.split('-')[1];
    if (/^(chain|cam[IE]|sprocket[IE])\d?$/.test(k)) {
      const b = this.bankOf(p); if (this.on(this.id('chain' + this.bk(b))) || !this.still) return; const s = this.sim, off = () => Math.round(away(wrap(s.camAt[b] - s.phi)) / TOOTH);
      c.push({ type: 'readout', label: 'Timing marks', get: () => { const t = off(); return t ? `${plural(Math.abs(t))} ${t > 0 ? 'ahead' : 'behind'}` : 'In line'; } }, { type: 'slider', label: 'Turn the camshafts', unit: '°', min: 0, max: 720, step: 1, get: () => s.camAt[b], set: (v) => this.turnCams(v, b) }); btn('Line up the marks', () => { s.camAt[b] = s.phi; this.dirtyPose = true; }, true);
    }
    if (this.canCut(k) && p.attached) c.push({ type: 'toggle', label: this.cutLabel, get: () => !p.off, set: (v) => { p.off = !v; this.refit(); } });
  }
  get cutLabel() { return 'Wire plugged in'; }
  canCut(k) { return /^(coil|injector)\d$/.test(k); } // one cylinder can be silenced while the engine runs, the way a mechanic finds a weak one
  turnCams(deg, b) {
    const s = this.sim, was = s.camAt[b]; s.camAt[b] = wrap(deg);
    for (const c of s.cyl) if (c.bank === b && c.hw.piston && s.bankHw[b].head) { const l = s.liftsOf(c, s.phi, s.camAt[b]); if (Math.max(l.I, l.E) * s.S.meet > s.S.gap + s.G.drop(s.at(c) * RAD)) { s.camAt[b] = was; this.say(`A valve is touching the piston in cylinder ${c.i + 1}.`); break; } } this.dirtyPose = true;
  }
  renewed(p) { const m = /-valve([IE])(\d)$/.exec(p.id); if (m) this.sim.cyl[m[2] - 1].bent[m[1]] = false; }
  hurt(w, a, i) {
    const id = this.id, add = (re) => { for (const p of this.parts.values()) if (re.test(p.id)) p.wearV = Math.min(1, p.wearV + a); }, brk = (n, t) => { this.get(id(n)).broken = t; }, worst = (f) => this.sim.cyl.reduce((x, c) => (f(c) > f(x) ? c : x)).i + 1;
    if (w === 'rings') add(/-rings/); if (w === 'gasket') add(/-gasket/); if (w === 'bearings') { if (a >= 1) { brk('mains', 'Welded solid'); for (const c of this.sim.cyl) brk('shells' + (c.i + 1), 'Welded solid'); } else add(/-(shells|mains)/); }
    if (w === 'valveI' || w === 'valveE') brk(w + (i + 1), 'Bent'); if (w === 'rod') { const n = worst((c) => 1 - c.hw.cap); brk('rod' + n, 'Bent'); brk('shells' + n, 'Smashed'); } if (w === 'piston') brk('piston' + worst((c) => c.hw.w.piston + (c.i === 1 ? 0.01 : 0)), 'Scuffed and jammed'); this.wornBy?.(w, a);
    this.stale = true; if (a >= 1) this.refit();
  }
  // Tells the physics exactly what is bolted together, cylinder by cylinder and bank by bank.
  sense() {
    const s = this.sim, h = s.hw, L = this.def.L, id = this.id, has = (n) => this.parts.has(id(n)), on = (n) => (this.inEngine(this.get(id(n))) ? 1 : 0), wired = (n) => (on(n) && !this.get(id(n)).off ? 1 : 0), e = (n) => this.eff(id(n)), cl = (n) => this.clampOf(id(n)), top = (f) => Math.max(...s.cyl.map(f)), least = (f) => Math.min(...L.lean.map((_, k) => f(this.bk(k)))), d = L.diesel;
    const crank = on('crank') && on('bed');
    for (const c of s.cyl) {
      const n = c.i + 1, x = c.hw; x.cap = cl('rodcap' + n); Object.assign(x, { piston: on('piston' + n) && on('pin' + n) && on('rod' + n) && on('rodcap' + n) && crank ? 1 : 0, rings: on('rings' + n), coil: d ? 1 : wired('coil' + n), plug: d ? on('inj' + n) : on('plug' + n) && this.get(id('plug' + n)).self.T > 1 ? 1 : 0, injector: d ? wired('inj' + n) && on('pipes') : wired('injector' + n) });
      for (const v of ['I', 'E']) for (const q of ['valve', 'spring', 'bucket']) x[q + v] = on(q + v + n); Object.assign(x.w, { rings: e('rings' + n), piston: e('piston' + n), plug: d ? 0 : e('plug' + n), injector: e((d ? 'inj' : 'injector') + n), seats: Math.max(e('valveI' + n), e('valveE' + n)) });
    }
    s.bankHw.forEach((b, k) => { const q = this.bk(k); Object.assign(b, { chain: on('chain' + q), head: on('head' + q), gasket: on('gasket' + q), ladder: cl('ladder' + q), clamp: cl('head' + q) * (1 - 0.45 * e('head' + q)), exhaust: on('exhaust' + q) }); for (const v of ['I', 'E']) b['cam' + v] = on('cam' + v + q) && on(`sprocket${v}${q}`) && on('ladder' + q) ? 1 : 0; });
    const all = (n) => s.bankHw.every((b) => b[n]), any = (n) => s.cyl.some((c) => c.hw[n]);
    Object.assign(h, { crank, piston: any('piston'), flywheel: on('fly'), starter: on('starter') && cl('starter') > 0.2, head: all('head') ? 1 : 0, gasket: all('gasket') ? 1 : 0, chain: s.bankHw[0].chain, plug: s.cyl.every((c) => c.hw.plug) ? 1 : 0, exhaust: all('exhaust') ? 1 : 0, intake: on('intake'), filter: on('filter'), rings: s.cyl.every((c) => c.hw.rings || !c.hw.piston) ? [1, 1, 1] : [1, 0, 0], oilPump: on('oilpump'), sump: on('sump'), drain: on('drain') ? Math.min(1, this.get(id('drain')).self.T / 30) : 0, waterPump: on('water'), belt: on('belt'), hoses: on('hoseT') && on('hoseB'), shells: on('mains') && s.cyl.every((c) => !c.hw.piston || on('shells' + (c.i + 1))) ? 1 : 0, tensioner: L.lean.every((_, k) => on('tension' + this.bk(k))) ? 1 : 0 });
    Object.assign(h.w, { rings: s.cyl.reduce((q, c) => q + c.hw.w.rings, 0) / L.n, liner: 0, seats: top((c) => c.hw.w.seats), gasket: Math.max(...L.lean.map((_, k) => e('gasket' + this.bk(k)))), plug: top((c) => c.hw.w.plug), filter: e('filter'), bearings: Math.max(e('mains'), top((c) => e('shells' + (c.i + 1)))), oilPump: e('oilpump'), waterPump: e('water'), piston: top((c) => c.hw.w.piston), cams: Math.max(...L.lean.flatMap((_, k) => ['camI', 'camE'].map((n) => e(n + this.bk(k))))) });
    Object.assign(h.c, { head: least((q) => cl('head' + q)), rod: Math.min(1, ...s.cyl.filter((c) => c.hw.piston).map((c) => c.hw.cap)), sump: cl('sump'), water: cl('water'), hoses: Math.min(cl('hoseT'), cl('hoseB')), intake: cl('intake'), ladder: least((q) => cl('ladder' + q)), exhaust: least((q) => cl('exhaust' + q)), oilPump: cl('oilpump'), pulley: Math.min(1, cl('pulley') * 2), main: cl('bed'), flywheel: cl('fly') }); this.feel?.(h, on, e, cl); void has;
  }

  // --- running --------------------------------------------------------------------------------
  hanging() { const n = this.sim.cyl.filter((c) => this.on(this.id('piston' + (c.i + 1))) && !this.on(this.id('rodcap' + (c.i + 1)))).map((c) => c.i + 1); return n.length ? `Connecting rod ${list(n.map(String))} ${n.length > 1 ? 'are' : 'is'} hanging loose. Fit the ${n.length > 1 ? 'caps' : 'cap'} before turning the crank.` : null; }
  startWhy() {
    const h = this.sim.hw, s = this.sim; if (this.moves.length || this.jobs.length || this.held) return 'Finish what you are doing first.'; if (this.explode > 0) return 'Close the exploded view first.'; if (s.seized) return 'The engine is seized. It will not turn until the damaged parts are replaced.';
    if (!h.crank) return 'There is no crankshaft to turn.'; if (!this.inEngine(this.get(this.id('starter')))) return 'The starter motor is off the engine.'; if (!h.starter) return 'The starter motor is loose. Tighten its bolts.'; if (!h.flywheel) return 'The starter turns the flywheel, and the flywheel is off.'; return this.hanging();
  }
  crankIt(on) { if (on) { const w = this.startWhy(); if (w) { this.say(w); return; } this.paused = false; if (!this.sim.ign && !this.warnedIgn) { this.warnedIgn = true; this.say('Ignition is off, so it will turn over but not fire.'); } } this.sim.starter = on; }
  turnBy(deg) { const s = this.sim; if (s.turning) { this.paused = true; s.stepAngle(deg); } else { if (s.seized) return this.say('Seized solid. It will not turn.'); if (!s.hw.crank) return this.say('There is no crankshaft to turn.'); const w = this.hanging(); if (w) return this.say(w); s.nudge(deg); if (s.blocked) this.say('It stops solid: a valve is touching a piston. The timing is out.'); } this.dirtyPose = true; }
  fluids() { const s = this.sim, S = s.S; return [['Oil', 'oil', () => s.oil, S.oil], ['Coolant', 'coolant', () => s.coolant, S.coolant], [S.diesel ? 'Diesel' : 'Petrol', 'fuel', () => s.fuel, S.tank]]; }
  fill(what) {
    const s = this.sim, h = s.hw; if (what === 'oil' && (!h.sump || !h.drain)) return this.say(h.sump ? 'It would run straight out of the drain hole.' : 'There is no sump to hold it.'); if (what === 'coolant' && (!h.hoses || !h.waterPump || !h.head || !h.gasket)) return this.say('The cooling system is open. Fit the hoses, pump, heads and gaskets first.');
    s[what] = s.S[what === 'fuel' ? 'tank' : what]; this.dirtyPose = true;
  }
  cool() { const s = this.sim; if (!this.still) return this.say('Stop the engine first.'); s.Tw = s.Tc = s.To = s.Tb = s.Tx = s.ambient; s.film = 1; this.dirtyPose = true; }
  fresh() { for (const p of this.parts.values()) p.off = false; for (const c of this.sim.cyl) c.bent.I = c.bent.E = false; }
  more(r) { const s = this.sim; return { cams: s.cams.map((v) => r(v, 2)), camAt: s.camAt.map((v) => r(v, 1)), off: [...this.parts.values()].filter((p) => p.off).map((p) => p.id) }; }
  recall(d) {
    const s = this.sim, a = (v) => (Array.isArray(v) ? v : []); s.cams.forEach((_, b) => { s.cams[b] = num(a(d.cams)[b], -360, 360, 0); s.camAt[b] = num(a(d.camAt)[b], 0, 719.9, s.phi); }); for (const id of a(d.off)) if (this.parts.has(id)) this.get(id).off = true;
    for (const c of s.cyl) for (const v of ['I', 'E']) c.bent[v] = this.get(this.id('valve' + v + (c.i + 1))).broken === 'Bent';
  }
}
export { D };
