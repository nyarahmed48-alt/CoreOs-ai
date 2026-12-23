// The single-cylinder engine as a machine you can run, open and rebuild. Joins the parts to the physics:
// the simulation decides how the parts move, and the parts that are fitted decide what is simulated.
import * as THREE from 'three';
import { PI, V, Builder, turned, rbox } from '../core/geo.js';
import { itemBox, ownMeshes } from '../core/select.js';
import { num } from '../core/store.js';
import { EngineSim, SPEC, pinHeight, rodAngle, liftAt } from './physics.js';
import { PARTS, buildRig, chainLoop, beltLoop, LINKS, CHAINZ, PULLEY, PUMP, R19, SPRING, SUMPBOX } from './singleParts.js';
import { skin, cut, dressAll, hot, followCut } from './skin.js';
import { Effects } from './effects.js';

const RAD = PI / 180, UP = V(0, 1, 0), clamp = THREE.MathUtils.clamp, TOOTH = 360 / 19;
export const TOOLS = [
  { id: 'wrench', name: 'Wrench', max: 70 }, { id: 'socket', name: 'Socket', max: 135 },
  { id: 'screwdriver', name: 'Screwdriver', max: 6 }, { id: 'torque', name: 'Torque wrench', max: 200 },
];
const PITCHES = { 4: 0.0007, 5: 0.0008, 6: 0.001, 7: 0.001, 8: 0.00125, 9: 0.00125, 10: 0.0015, 12: 0.0015 };
const YIELD = 1.45, SNAP = 0.62;           // torque ratio where a bolt starts to stretch, and turns past snug where it shears
const FIX = { filter: null, injector: 'Flush the nozzle', plug: 'Clean the tip and set the gap', waterPump: 'Fit a new seal', cams: 'Polish the lobe', seats: 'Lap the valve to its seat', head: 'Skim the face flat', gasket: null, oilPump: 'Reface the gears', piston: 'Dress the skirt', rings: null, bearings: null, liner: 'Hone the bore' };
const CLOSED = ['e-rocker', 'e-timing', 'e-sump', 'e-head', 'e-intake', 'e-exhaust', 'e-plug', 'e-pulley', 'e-fly', 'e-coil', 'e-injector', 'e-oilpump'];
const INSIDE = ['e-chain', 'e-tension', 'e-guide', 'e-sprocketI', 'e-sprocketE', 'e-ladder', 'e-camI', 'e-camE', 'e-bucketI', 'e-bucketE', 'e-springI', 'e-springE', 'e-valveI', 'e-valveE', 'e-piston', 'e-ring1', 'e-ring2', 'e-ring3', 'e-pin', 'e-rod', 'e-rodcap', 'e-shells', 'e-liner', 'e-crank', 'e-mains', 'e-oilpump'];
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const list = (a) => (a.length < 2 ? a[0] : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const wrap = (d) => ((d % 720) + 720) % 720;

function boltGeometry(s, d, len, cross) {
  const h = s * 0.62, r = d / 2, p = [[0, 0]], n = Math.min(9, Math.max(3, Math.round(len / 0.004)));
  p[0] = [0, -len]; p.push([r * 0.7, -len]);
  for (let i = 0; i < n; i++) { const y = -len + 0.001 + (i / n) * Math.min(len * 0.62, 0.030); p.push([r, y], [r * 0.86, y + 0.0009]); }
  p.push([r * 0.92, -0.0004], [r * 0.92, 0]);
  const shank = turned(p, 10), out = [shank];
  if (cross) out.push(turned([[0, 0], [s * 0.62, 0], [s * 0.62, h * 0.55], [s * 0.4, h * 0.8], [s * 0.16, h * 0.8], [s * 0.10, h * 0.35], [0, h * 0.35]], 16));
  else { out.push(turned([[0, 0], [s * 0.70, 0], [s * 0.70, h * 0.12], [s * 0.56, h * 0.24], [0, h * 0.24]], 18)); const x = new THREE.CylinderGeometry(s * 0.577, s * 0.577, h * 0.8, 6); x.translate(0, h * 0.6, 0); out.push(x); }
  const b = new Builder(); out.forEach((g) => b.add(g, 'steel')); const m = b.build().children[0]; return m.geometry;
}

export class Single {
  constructor(shop, bench) {
    this.shop = shop; this.sim = new EngineSim(); this.sim.onEvent = (t) => this.say(t); this.sim.damage = (w, a) => this.hurt(w, a);
    this.root = new THREE.Group(); this.root.position.set(bench.x, bench.top + bench.up, bench.z); shop.scene.add(this.root);
    this.core = new THREE.Group(); this.root.add(this.core);
    this.table = -bench.up; this.mat = bench.mat;
    this.parts = new Map(); this.bolts = []; this.moves = []; this.jobs = []; this.tool = 'socket'; this.setTorque = 10; this.guides = true;
    this.rate = 1; this.paused = false; this.explode = 0; this.explodeNow = 0; this.cutAxis = 'z'; this.cutPos = { z: 0, x: 0, y: 0.17 }; this.cutFlip = false; this.gasOn = true;
    this.dirtyPose = true; this.held = null; this.shadowN = 0;
    this.build();
  }
  say(t) { this.shop.onNotice?.(t); }

  // --- construction ------------------------------------------------------------------
  build() {
    const rig = buildRig(this.table); this.root.add(rig); this.rig = rig;
    this.shop.item('e-rig', rig, { name: 'Engine test rig', kind: 'Test equipment', text: 'Holds the engine on rubber mounts and gives it what a car would: a radiator with an electric fan, fuel, and a load. The yellow caliper squeezes the flywheel, so the engine has something to work against.', facts: [['Brake', '0 to 45 Nm'], ['Mounts', 'Rubber, 8 Hz']], view: { t: this.at(0, 0.12, 0), th: 0.5, ph: 1.2, fit: 0.42 }, big: true });
    for (const d of PARTS) {
      const g = d.build ? d.build() : new THREE.Group();
      const p = { ...d, group: g, attached: true, wearV: 0, dirt: 0, broken: null, bolts: [], level: 0, home: { p: V(...(d.at?.p || [0, 0, 0])), q: new THREE.Quaternion() } };
      if (d.at?.tilt) p.home.q.setFromEuler(new THREE.Euler(0, 0, d.at.tilt)); if (d.at?.d) p.home.q.setFromUnitVectors(UP, V(...d.at.d));
      p.exv = V(...(d.ex || [0, 0, 0])); p.outv = V(...(d.out || [0, 1, 0])).normalize();
      p.meshes = []; g.traverse((o) => { if (o.isMesh) { p.meshes.push(o); const u = o.material.userData; if (u?.set) o.userData.skin = [u.set, u.base]; } });
      this.parts.set(d.id, p); this.register(p);
    }
    for (const p of this.parts.values()) { const host = p.on === 'e-block' || p.fixed ? this.core : this.parts.get(p.on).group; p.host = host; host.add(p.group); p.group.position.copy(p.home.p); p.group.quaternion.copy(p.home.q); }
    this.kids = (id) => [...this.parts.values()].filter((p) => p.on === id && p.attached);
    this.makeBolts();
    this.root.updateMatrixWorld(true);
    this.layOut();
    this.fx = new Effects(this);
    // Oil you can see through a cut or X-rayed sump
    this.oilMesh = new THREE.Mesh(new THREE.BoxGeometry(SUMPBOX.w, 1, SUMPBOX.d).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0xb06a10, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.78, name: 'oil' }));
    this.oilMesh.position.y = SUMPBOX.y; this.oilMesh.userData.noPick = true; this.parts.get('e-sump').group.add(this.oilMesh);
    const h = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([V(-1, -1), V(1, -1), V(1, 1), V(-1, 1)]), new THREE.LineBasicMaterial({ color: 0xa8201a, transparent: true, opacity: 0.55 })); h.visible = false; h.userData.noPick = true; h.raycast = () => {}; this.frameLine = h; this.root.add(h);
    // Ghost that shows where a part belongs
    this.ghost = new THREE.Group(); this.ghost.visible = false; this.root.add(this.ghost); this.ghostMat = new THREE.MeshBasicMaterial({ color: 0x1f44d9, transparent: true, opacity: 0.28, depthWrite: false, name: 'glass' });
    this.toolMeshes = this.makeTools();
    for (const p of this.parts.values()) p.meshes.forEach(followCut);
    this.refit();
  }
  at(x, y, z) { return V(x, y, z).add(this.root.position); }
  register(p) {
    const self = this, id = p.id;
    this.shop.item(id, p.group, {
      name: p.name, kind: p.kind, text: p.text, engine: true, part: p, big: p.big, small: p.small, view: { th: 0.5, ph: 1.15, fit: 0.2 },
      get facts() { const f = [...(p.facts || [])]; if (p.wear || p.broken) f.push(['Condition', self.condition(p)]); return f; },
      get controls() { return self.controlsFor(p); }, sig: () => self.sigFor(p),
    });
    const it = this.shop.items.get(id);
    Object.defineProperty(it, 'view', { get: () => self.viewOf(p) });
  }
  viewOf(p) {
    const c = itemBox(p.group), s = c.isEmpty() ? V(0.03, 0.03, 0.03) : c.getSize(V()), mid = c.isEmpty() ? p.group.getWorldPosition(V()) : c.getCenter(V()), r = Math.max(0.045, s.length() * 0.62);
    if (!p.attached) return { t: mid, th: 0.35, ph: 0.85, fit: r * 1.15 };
    const o = p.outv.clone().applyQuaternion(p.group.parent.getWorldQuaternion(new THREE.Quaternion())), back = o.z < -0.4, th = back ? PI - 0.5 : o.x < -0.6 ? -0.75 : o.x > 0.6 ? 0.85 : 0.5;
    return { t: mid, th, ph: o.y < -0.6 ? 1.62 : o.y > 0.6 ? 0.95 : 1.2, fit: Math.max(r, 0.09) };
  }

  makeBolts() {
    const sets = new Map(), moving = new Set(['e-pulley', 'e-sprocketI', 'e-sprocketE', 'e-rodcap', 'e-fly']);
    const add = (p, spec, s, d, len, tool, [x, y, z, dir], i, n) => {
      const node = new THREE.Group(), f = { id: n > 1 || !p.thread ? `${p.id}:${i}` : p.id, part: p, i, n, spec, s: s / 1000, d: d / 1000, len: len / 1000, tool, pitch: PITCHES[d], out: false, turns: 0, T: spec, over: 0, state: 'sound', spin: (i * 0.7) % 1, node, seat: V(x, y, z), dir: V(...dir).normalize(), home: p.group };
      f.free = Math.min(8, Math.max(4, Math.round(f.len / f.pitch / 2.5))); f.q0 = new THREE.Quaternion().setFromUnitVectors(UP, f.dir);
      p.bolts.push(f); this.bolts.push(f); p.group.add(node); return f;
    };
    for (const p of this.parts.values()) {
      if (p.bolts && Array.isArray(PARTS.find((d) => d.id === p.id).bolts)) {
        const [spec, s, d, len, tool, ...at] = PARTS.find((q) => q.id === p.id).bolts; p.bolts = [];
        at.forEach((a, i) => { const f = add(p, spec, s, d, len, tool, Array.isArray(a[3]) ? a : [...a.slice(0, 3), a[3]], i, at.length); const key = [s, d, len, tool === 'screwdriver', moving.has(p.id) ? 'move' : 'fixed'].join('|'); if (!sets.has(key)) sets.set(key, []); f.index = sets.get(key).length; sets.get(key).push(f); f.key = key; });
      } else if (p.thread) { // the part is itself a threaded fastener (spark plug, drain plug)
        const [spec, s, d, len, tool, y] = p.thread; p.bolts = []; const f = add(p, spec, s, d, len, tool, [0, y, 0, [0, 1, 0]], 0, 1); p.self = f; f.self = true;
        if (p.id === 'e-drain') { const key = [s, d, len, false, 'fixed'].join('|') + '|self'; const g = boltGeometry(s / 1000, d / 1000, len / 1000, false), m = new THREE.Mesh(g, skin('fixed', 'brass')); m.castShadow = true; m.userData.skin = ['fixed', 'brass']; p.group.add(m); p.meshes.push(m); void key; }
      } else p.bolts = [];
    }
    this.pools = new Map(); const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const [key, fs] of sets) {
      const [s, d, len, cross, set] = key.split('|'), g = boltGeometry(s / 1000, d / 1000, len / 1000, cross === 'true');
      const mk = (k) => { const m = new THREE.InstancedMesh(g, skin(k, cross === 'true' ? 'steel' : 'blackOxide'), fs.length); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.userData.ids = fs.map((f) => f.id); for (let i = 0; i < fs.length; i++) m.setMatrixAt(i, zero); followCut(m); this.shop.scene.add(m); return m; };
      this.pools.set(key, { fitted: mk(set), loose: mk('loose') });
      for (const f of fs) {
        const proxy = new THREE.Mesh(g, skin('loose', 'steel')); proxy.layers.mask = 0; proxy.userData.proxy = true; f.node.add(proxy); // only ever drawn by the outline pass
        this.registerBolt(f);
      }
    }
    this.bolts.forEach((f) => this.poseBolt(f)); this.boltsDirty = true;
  }
  registerBolt(f) {
    const self = this, what = f.tool === 'screwdriver' ? 'clamp screw' : 'bolt', low = f.part.name[0].toLowerCase() + f.part.name.slice(1);
    this.shop.item(f.id, f.node, {
      name: `${f.part.name}, ${what}${f.n > 1 ? ` ${f.i + 1}` : ''}`, kind: 'Fastener', engine: true, bolt: f, small: true, skip: true,
      get text() { return f.state === 'snapped' ? 'Sheared off. Take out what is left and fit a new one.' : f.state === 'stretched' ? 'Pulled past its limit. The metal has stretched for good and will not hold its clamping force, so it needs replacing.' : `Holds the ${low}. Tightening stretches it like a stiff spring, and that pull is what clamps the joint.`; },
      size: `M${Math.round(f.d * 1000)} × ${Math.round(f.len * 1000)} mm`, facts: [['Specified torque', `${f.spec} Nm`], ['Fits', f.tool === 'screwdriver' ? 'Screwdriver' : `${Math.round(f.s * 1000)} mm socket or wrench`]],
      get controls() { return self.boltControls(f); }, sig: () => self.boltSig(f),
      get view() { const t = f.node.getWorldPosition(V()), o = f.dir.clone().applyQuaternion(f.node.parent.getWorldQuaternion(new THREE.Quaternion())); return f.out ? { t, th: 0.2, ph: 0.8, fit: 0.07 } : { t, th: o.z < -0.4 ? PI - 0.45 : o.x < -0.6 ? -0.8 : o.x > 0.6 ? 0.85 : 0.45, ph: o.y < -0.6 ? 1.66 : 1.05, fit: 0.10 }; },
    });
  }
  poseBolt(f) {
    if (f.self) { const p = f.part; if (p.attached && !p.move) { this.home(p, p.group.position); p.group.position.add(f.dir.clone().applyQuaternion(p.home.q).multiplyScalar(f.turns * f.pitch)); p.group.quaternion.copy(p.home.q).multiply(new THREE.Quaternion().setFromAxisAngle(UP, (f.turns - f.over) * 2 * PI)); } return; }
    if (f.out || f.move) return;
    f.node.position.copy(f.seat).addScaledVector(f.dir, f.turns * f.pitch + this.explodeNow * (0.03 + f.len));
    f.node.quaternion.copy(f.q0).multiply(new THREE.Quaternion().setFromAxisAngle(UP, (f.turns - f.over + f.spin) * 2 * PI));
    if (f.state === 'snapped') f.node.position.addScaledVector(f.dir, 0.002);
  }
  syncBolts() {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const f of this.bolts) { if (f.self) continue; const { fitted, loose } = this.pools.get(f.key), hid = !f.node.visible || (f.part.hiddenInside && !f.out) || !this.shown(f.node); f.node.updateWorldMatrix(true, false); fitted.setMatrixAt(f.index, f.out || hid ? zero : f.node.matrixWorld); loose.setMatrixAt(f.index, f.out && !hid ? f.node.matrixWorld : zero); }
    for (const { fitted, loose } of this.pools.values()) for (const m of [fitted, loose]) { m.instanceMatrix.needsUpdate = true; m.boundingSphere = null; m.boundingBox = null; }
  }
  shown(o) { for (; o; o = o.parent) if (!o.visible) return false; return true; }

  // Works out a tidy place on the mat for every part, from its own size.
  layOut() {
    const M = this.mat, y0 = this.table + 0.007, items = [];
    for (const p of this.parts.values()) {
      if (p.fixed) continue;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.lay || (p.outv.z > 0.5 ? [-PI / 2, 0, 0] : [0, 0, 0])))), was = [p.group.parent, p.group.position.clone(), p.group.quaternion.clone()];
      this.root.add(p.group); p.group.position.set(0, 0, 0); p.group.quaternion.copy(q); p.group.updateMatrixWorld(true);
      const b = new THREE.Box3(), t = new THREE.Box3(); const walk = (q, fn) => { q.meshes.forEach(fn); for (const k of this.kids(q.id)) if (!(p.by || []).includes(k.id)) walk(k, fn); }; walk(p, (o) => { { if (o.isInstancedMesh) { if (p.id === 'e-chain') t.set(V(-0.1, -0.004, -0.4), V(0.1, 0.004, 0.03)).applyMatrix4(o.matrixWorld.clone().multiply(new THREE.Matrix4().makeRotationX(PI / 2))); else return; } else { o.geometry.computeBoundingBox(); t.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); } b.union(t); } });
      b.translate(this.root.position.clone().negate()); // counts whatever stays bolted to it when it comes off
      was[0].add(p.group); p.group.position.copy(was[1]); p.group.quaternion.copy(was[2]);
      items.push({ p, q, b, w: b.max.x - b.min.x, d: b.max.z - b.min.z });
    }
    // Skyline packing: tallest footprints first, each into the lowest gap that takes it
    items.sort((a, b) => b.d * b.w - a.d * a.w); const gap = 0.010, cell = 0.01, cols = Math.floor((M.x1 - M.x0) / cell), rows = Math.floor((M.z1 - M.z0) / cell), used = new Uint8Array(cols * rows); this.unplaced = 0;
    const tray = { w: 0.44, d: 0.27 }; this.tray = { x: M.x0, z: M.z1 - tray.d, ...tray };
    const fill = (c, r, w, h) => { for (let j = r; j < r + h; j++) for (let i = c; i < c + w; i++) used[j * cols + i] = 1; };
    fill(0, rows - Math.ceil(tray.d / cell), Math.ceil(tray.w / cell) + 1, Math.ceil(tray.d / cell));
    for (const it of items) {
      const w = Math.ceil((it.w + gap) / cell), h = Math.ceil((it.d + gap) / cell); let spot = null;
      for (let c = 0; c + w <= cols && !spot; c++) for (let r = 0; r + h <= rows && !spot; r++) { let ok = true; for (let j = r; j < r + h && ok; j++) for (let i = c; i < c + w; i++) if (used[j * cols + i]) { ok = false; break; } if (ok) spot = [c, r]; }
      if (!spot) { this.unplaced++; spot = [cols - w, 0]; } else fill(...spot, w, h);
      it.p.spot = { p: V(M.x0 + (spot[0] + w / 2) * cell - (it.b.min.x + it.b.max.x) / 2, y0 - it.b.min.y, M.z0 + (spot[1] + h / 2) * cell - (it.b.min.z + it.b.max.z) / 2), q: it.q };
    }
    // Bolts lie in rows in a tray, longest at the back
    const T = this.tray, tr = new Builder(); tr.add(rbox(T.w, 0.004, T.d, 0.002), 'blackOxide', T.x + T.w / 2, y0 + 0.002, T.z + T.d / 2);
    for (const s of [0, 1]) { tr.add(rbox(T.w, 0.016, 0.004, 0.0015), 'plasticRed', T.x + T.w / 2, y0 + 0.008, T.z + s * T.d); tr.add(rbox(0.004, 0.016, T.d, 0.0015), 'plasticRed', T.x + s * T.w, y0 + 0.008, T.z + T.d / 2); }
    const g = tr.build(); this.root.add(g); this.shop.item('e-tray', g, { name: 'Bolt tray', kind: 'Workholding', text: 'Every bolt goes back to the hole it came from, so each one has its own place here.', facts: [['Fasteners', String(this.bolts.filter((f) => !f.self).length)]], view: { th: 0.2, ph: 0.8, fit: 0.24 }, big: true });
    let x = T.x + 0.016, z = T.z + 0.012, row = 0; const flat = new THREE.Quaternion().setFromUnitVectors(UP, V(0, 0, 1));
    for (const f of this.bolts.filter((q) => !q.self).sort((a, b) => b.len - a.len || b.s - a.s)) { const step = f.s * 1.42 + 0.0015; if (x + step > T.x + T.w - 0.006) { x = T.x + 0.016; z += row + 0.004; row = 0; } row = Math.max(row, f.len + f.s * 0.7); f.spot = { p: V(x, y0 + 0.004 + f.s * 0.70, z + f.len), q: flat }; x += step; }
    this.trayOver = z + row > T.z + T.d;
  }
  makeTools() {
    const mk = (fn) => { const g = new THREE.Group(), b = new Builder(); fn(b); b.build(g); g.traverse((o) => { o.userData.noPick = true; }); g.visible = false; this.root.add(g); return g; };
    const sock = (b) => { b.add(turned([[0.60, -0.62], [0.82, -0.62], [0.86, 0.0], [0.86, 0.9], [0.70, 1.0], [0, 1.0]], 24), 'chrome'); };
    return { // built one unit across the flats at the head; the handle is separate and life-size
      head: { socket: mk(sock), wrench: mk((b) => b.add(turned([[0.60, -0.55], [0.92, -0.55], [0.96, -0.3], [0.96, 0.1], [0.92, 0.2], [0.60, 0.2]], 24), 'chrome')), screwdriver: mk(() => {}) },
      arm: {
        socket: mk((b) => { b.add(turned([[0, 0], [0.0075, 0], [0.0075, 0.045], [0, 0.045]], 18), 'chrome'); b.add(turned([[0, 0.043], [0.016, 0.043], [0.017, 0.048], [0.017, 0.058], [0.015, 0.062], [0, 0.062]], 28), 'chrome'); b.rod([0.012, 0.052, 0], [0.105, 0.054, 0], 0.0058, 'chrome'); b.add(turned([[0, 0], [0.010, 0.001], [0.0115, 0.02], [0.010, 0.07], [0, 0.072]], 20), 'plasticRed', 0.098, 0.054, 0, 0, 0, -PI / 2); }),
        torque: mk((b) => { b.add(turned([[0, 0], [0.0075, 0], [0.0075, 0.045], [0, 0.045]], 18), 'chrome'); b.add(turned([[0, 0.043], [0.017, 0.043], [0.018, 0.048], [0.018, 0.060], [0, 0.063]], 28), 'chrome'); b.rod([0.012, 0.053, 0], [0.200, 0.053, 0], 0.0080, 'chrome'); b.add(turned([[0, 0], [0.0135, 0], [0.0135, 0.09], [0.011, 0.095], [0, 0.096]], 22), 'blackOxide', 0.195, 0.053, 0, 0, 0, -PI / 2); b.add(turned([[0.0136, 0], [0.0142, 0.002], [0.0142, 0.012], [0.0136, 0.014]], 22), 'plasticAmber', 0.200, 0.053, 0, 0, 0, -PI / 2); }),
        wrench: mk((b) => { b.beam([0.010, 0.002, 0], [0.135, 0.016, 0], 0.012, 0.005, 'chrome'); b.add(turned([[0.007, 0], [0.012, 0], [0.012, 0.007], [0.007, 0.007]], 22), 'chrome', 0.142, 0.013, 0); }),
        screwdriver: mk((b) => { b.add(turned([[0, -0.002], [0.0025, 0.002], [0.0030, 0.09], [0, 0.09]], 14), 'chrome'); b.add(turned([[0, 0.085], [0.009, 0.087], [0.0135, 0.100], [0.0125, 0.16], [0.008, 0.170], [0, 0.171]], 20), 'plasticAmber'); }),
      },
    };
  }

  // --- what stops a part from moving -------------------------------------------------
  get(id) { return this.parts.get(id); }
  on(id) { return this.parts.get(id).attached; }
  get still() { return !this.sim.turning && !this.sim.starter; }
  blockers(p) { return (p.by || []).filter((id) => this.on(id)).map((id) => this.get(id)); }
  boltsIn(p) { return p.bolts.filter((f) => !f.out && !f.self); }
  inEngine(p) { for (let q = p; q; q = this.parts.get(q.on)) { if (!q.attached) return false; if (q.fixed) return true; } return true; }
  why(p, going) { // reason text, or null when it can be done
    if (!this.still) return 'Stop the engine first.';
    if (p.fixed) return 'The block stays on the rig. Everything else comes off it.';
    const b = this.blockers(p), names = list(b.slice(0, 3).map((q) => q.name.toLowerCase()));
    if (b.length) return going ? `Take off the ${names} first.` : `This goes in before the ${names}. Take ${b.length > 1 ? 'them' : 'it'} off to fit it.`;
    if (going) {
      if (p.needsDry && this.sim.oil > 0.03) return 'Drain the oil first. Undo the drain plug on the right-hand side.';
      return null;
    }
    const n = (p.need || []).filter((id) => !this.on(id)).map((id) => this.get(id).name.toLowerCase()); if (n.length) return `Fit the ${list(n)} first.`;
    if (p.on && !this.on(p.on) && p.on !== 'e-block' && !['e-piston', 'e-head', 'e-rod', 'e-intake', 'e-camI', 'e-camE'].includes(p.on)) return `Fit the ${this.get(p.on).name.toLowerCase()} first.`;
    return null;
  }
  boltWhy(f) {
    if (!this.still) return 'Stop the engine first.';
    const p = f.part, b = this.blockers(p); if (b.length) return `The ${b[0].name.toLowerCase()} is in the way.`;
    if (f.out && !p.attached && !f.self) return `Fit the ${p.name.toLowerCase()} first.`;
    if (f.self && f.part.needsDry) return null;
    return null;
  }
  toolOk(f) { return f.tool === 'screwdriver' ? this.tool === 'screwdriver' : f.tool === 'wrench' ? this.tool === 'wrench' || this.tool === 'torque' : ['socket', 'wrench', 'torque'].includes(this.tool); }

  // --- taking off and fitting --------------------------------------------------------
  home(p, into) { return into.copy(p.home.p).addScaledVector(p.exv, this.explodeNow); }
  remove(id, quiet) {
    const p = this.get(id); if (!p.attached || p.move) return false;
    const w = this.why(p, true); if (w) { if (!quiet) this.say(w); return false; }
    if (this.boltsIn(p).length) { if (!quiet) this.say(`${this.boltsIn(p).length} bolt${this.boltsIn(p).length > 1 ? 's' : ''} still hold it.`); return false; }
    if (p.self && !p.self.out) { this.quick([p.self], -1); return true; }
    this.detach(p); this.travel(p, p.spot, 'off'); return true;
  }
  detach(p) { this.root.attach(p.group); p.attached = false; this.wearLoose(p); this.refit(); this.shop.changed.add('engine'); }
  fit(id, quiet, snap) {
    const p = this.get(id); if (p.attached || (p.move && !snap)) return false;
    const w = this.why(p, false); if (w) { if (!quiet) this.say(w); return false; }
    this.travel(p, null, 'on'); return true;
  }
  land(p) {
    p.host.attach(p.group); p.attached = true; p.move = null; this.home(p, p.group.position); p.group.quaternion.copy(p.home.q); this.wearLoose(p);
    if (p.id === 'e-chain') {
      const s = this.sim; let d = wrap(s.camPhi - s.phi); if (d > 360) d -= 720; const teeth = Math.round(d / TOOTH); s.cam = teeth * TOOTH;
      this.say(teeth ? `Chain fitted ${Math.abs(teeth)} ${Math.abs(teeth) > 1 ? 'teeth' : 'tooth'} out. Take it off and line up the marks before you start the engine.` : 'Timing marks line up.');
    }
    if (p.self) { p.self.out = false; p.self.turns = p.self.free; p.self.T = 0; p.self.over = 0; }
    this.refit(); this.dirtyPose = true; this.shop.changed.add('engine');
  }
  travel(p, spot, dir) { // straight out along its own line, then across to the bench (or the reverse)
    const from = { p: p.group.position.clone(), q: p.group.quaternion.clone() }, m = { p, dir, t: 0, dur: dir === 'on' || spot ? 0.95 : 0.4, from };
    const size = Math.max(0.10, itemBox(p.group).getSize(V()).length() * 0.55);
    if (dir === 'off') { const w = p.outv.clone().applyQuaternion(p.host.getWorldQuaternion(new THREE.Quaternion())); m.via = from.p.clone().addScaledVector(w, p.outv.y < -0.5 ? 0.065 : Math.min(0.30, size)); m.to = spot; }
    if (p.group.parent !== this.root) this.root.attach(p.group);
    this.moves.push(m); p.move = m;
  }
  homeWorld(p) { // where the part belongs right now, in root space
    this.root.updateMatrixWorld(true); const m = new THREE.Matrix4().compose(this.home(p, V()), p.home.q, V(1, 1, 1)); this.poseTarget(p, m); m.premultiply(p.host.matrixWorld).premultiply(this.root.matrixWorld.clone().invert());
    const a = V(), q = new THREE.Quaternion(); m.decompose(a, q, V()); return { p: a, q };
  }
  poseTarget(p, m) { const a = this.sim.phi * RAD; if (p.id === 'e-piston') m.setPosition(p.home.p.x, pinHeight(a) + p.exv.y * this.explodeNow, 0); if (p.id === 'e-crank') m.multiply(new THREE.Matrix4().makeRotationZ(-a)); if (p.id === 'e-camI' || p.id === 'e-camE') m.multiply(new THREE.Matrix4().makeRotationZ(this.camRot(p.id.at(-1)))); }
  stepMoves(dt) {
    for (const m of [...this.moves]) {
      const g = m.p.group; m.t = Math.min(1, m.t + dt / m.dur); const e = ease(m.t);
      if (m.dir === 'off') {
        const k = clamp(e / 0.38, 0, 1), j = clamp((e - 0.38) / 0.62, 0, 1);
        if (k < 1) g.position.lerpVectors(m.from.p, m.via, k); else { g.position.lerpVectors(m.via, m.to.p, j); g.position.y += Math.sin(j * PI) * 0.16; g.position.z += Math.sin(j * PI) * (m.p.outv.y < -0.5 ? 0.30 : 0.05); g.quaternion.slerpQuaternions(m.from.q, m.to.q, j); }
        if (m.t >= 1) { m.p.move = null; this.moves.splice(this.moves.indexOf(m), 1); }
      } else {
        const h = this.homeWorld(m.p), w = m.p.outv.clone().applyQuaternion(m.p.host.getWorldQuaternion(new THREE.Quaternion())), via = h.p.clone().addScaledVector(w, m.p.outv.y < -0.5 ? 0.065 : 0.13);
        const k = clamp(e / 0.62, 0, 1), j = clamp((e - 0.62) / 0.38, 0, 1);
        if (j === 0) { g.position.lerpVectors(m.from.p, via, k); g.position.y += Math.sin(k * PI) * 0.16; g.position.z += Math.sin(k * PI) * (m.p.outv.y < -0.5 ? 0.30 : 0.05); g.quaternion.slerpQuaternions(m.from.q, h.q, k); } else { g.position.lerpVectors(via, h.p, j); g.quaternion.copy(h.q); }
        if (m.t >= 1) { this.moves.splice(this.moves.indexOf(m), 1); this.land(m.p); }
      }
    }
    for (const f of this.bolts) if (f.move) { const m = f.move; m.t = Math.min(1, m.t + dt / 0.42); const e = ease(m.t); f.node.position.lerpVectors(m.a.p, m.b.p, e); f.node.position.y += Math.sin(e * PI) * 0.10; f.node.quaternion.slerpQuaternions(m.a.q, m.b.q, e); if (m.t >= 1) { f.move = null; m.done?.(); } }
  }

  // --- dragging a part by hand -------------------------------------------------------
  canGrab(id) { const p = this.parts.get(id); if (!p || p.move || p.fixed || !this.still || this.explodeNow > 0.01) return false; return p.attached ? !this.why(p, true) && !this.boltsIn(p).length && !p.self : true; }
  grab(id) { const p = this.get(id); if (!this.canGrab(id)) return false; if (p.attached) this.detach(p); this.held = p; p.group.updateMatrixWorld(true); this.heldFrom = p.group.position.clone(); this.showGhost(p); return true; }
  dragTo(world) {
    const p = this.held, g = p.group; g.position.copy(world).sub(this.root.position); g.position.y = Math.max(this.table + 0.01, g.position.y);
    const h = this.homeWorld(p), d = g.position.distanceTo(h.p), near = clamp(1 - (d - 0.05) / 0.30, 0, 1); g.quaternion.slerpQuaternions(p.spot.q, h.q, ease(near));
    this.near = d < this.reach && !this.why(p, false); this.ghostMat.opacity = this.near ? 0.5 : 0.24;
  }
  get reach() { return this.guides ? 0.085 : 0.028; }
  release() {
    const p = this.held; if (!p) return; this.held = null; this.ghost.visible = false; const d = p.group.position.distanceTo(this.homeWorld(p).p);
    if (d < this.reach) { const w = this.why(p, false); if (!w) { this.fit(p.id, true, true); return; } this.say(w); }
    p.move = null; const m = { p, dir: 'off', t: 0.0, dur: 0.6, from: { p: p.group.position.clone(), q: p.group.quaternion.clone() }, via: p.group.position.clone(), to: p.spot }; m.t = 0.42; this.moves.push(m); p.move = m;
  }
  showGhost(p) {
    this.ghost.clear(); this.ghost.visible = false; if (!this.guides || !p || p.attached || this.why(p, false)) return;
    for (const m of p.meshes) { if (m.isInstancedMesh) continue; const g = new THREE.Mesh(m.geometry, this.ghostMat); m.updateWorldMatrix(true, false); g.matrixAutoUpdate = false; g.matrix.copy(p.group.matrixWorld).invert().multiply(m.matrixWorld); g.userData.noPick = true; g.raycast = () => {}; this.ghost.add(g); }
    const h = this.homeWorld(p); this.ghost.position.copy(h.p); this.ghost.quaternion.copy(h.q); this.ghost.visible = true;
  }

  // --- bolts ---------------------------------------------------------------------------
  // dir -1 loosens, +1 tightens. A held button uses hold(); quick() runs a whole set.
  hold(f, dir) { if (!this.boltReady(f, dir)) return; if (f.out && dir > 0) { this.quick([f], 1, 0); return; } this.jobs = [{ f, dir, hand: true }]; }
  letGo() { if (this.jobs[0]?.hand) this.jobs = []; }
  boltReady(f, dir) {
    const w = this.boltWhy(f); if (w) { this.say(w); return false; }
    if (!this.toolOk(f)) { this.say(`That needs the ${f.tool === 'screwdriver' ? 'screwdriver' : f.tool === 'wrench' ? 'wrench: there is no room for a socket' : 'socket'}.`); return false; }
    if (dir < 0 && this.tool === 'torque') { this.say('A torque wrench is only for tightening. Undoing bolts with it knocks it out of calibration.'); return false; }
    if (dir > 0 && f.state !== 'sound') { this.say('This one is ruined. Take it out and fit a new one.'); return false; }
    return true;
  }
  quick(fs, dir, target) {
    const goal = (f) => target ?? (dir > 0 ? (this.tool === 'torque' ? this.setTorque : Math.min(f.spec * 0.35, 20)) : 0);
    fs = fs.filter((f) => (dir < 0 ? !f.out : f.out || f.turns > 0 || f.T < goal(f) * 0.99)); if (!fs.length || !this.boltReady(fs[0], dir)) return false;
    this.jobs = fs.map((f) => ({ f, dir, target: goal(f) })); return true;
  }
  stepJobs(dt) {
    const j = this.jobs[0]; if (!j) return; const { f, dir } = j;
    if (f.move) return;
    if (dir > 0 && f.out) { this.boltIn(f); return; }
    const speed = j.hand ? 1.3 : 9, K = f.spec / 0.25, tool = TOOLS.find((t) => t.id === this.tool);
    if (dir < 0) {
      if (f.T > 0) { f.T = Math.max(0, f.T - f.spec * dt * (j.hand ? 2.2 : 9)); f.over = f.T / K; }
      else { f.over = 0; f.turns += speed * dt; if (f.turns >= f.free) { f.turns = f.free; this.jobs.shift(); this.boltOut(f); } }
    } else if (f.turns > 0) { f.turns = Math.max(0, f.turns - speed * dt); if (f.turns === 0 && j.target === 0) this.jobs.shift(); } else {
      const stop = this.tool === 'torque' ? (j.hand ? this.setTorque : j.target) : j.hand ? tool.max : j.target;
      if (f.T < stop) {
        f.over += dt * (j.hand ? 0.11 : 0.55); const e = f.over * K; f.T = Math.min(stop, e < f.spec * YIELD ? e : f.spec * YIELD + (e - f.spec * YIELD) * 0.12);
        if (f.T >= f.spec * YIELD && f.state === 'sound') { f.state = 'stretched'; this.say(`Too tight. It has stretched past ${Math.round(f.spec * YIELD)} Nm and must be replaced.`); }
        if (f.over > SNAP) { f.state = 'snapped'; f.T = 0; this.jobs = []; this.say('Snapped. That was far beyond what the bolt could take.'); }
      } else { this.jobs.shift(); if (this.tool === 'torque') { globalThis.navigator?.vibrate?.(18); if (j.hand) this.say(`Click. ${f.T.toFixed(0)} Nm.`); } else if (j.hand) this.say(`That is all you can pull with ${this.tool === 'screwdriver' ? 'a screwdriver' : 'this handle'}.`); }
    }
    this.poseBolt(f); this.boltsDirty = true; if (!this.jobs.length || this.jobs[0].f !== f) this.refit();
  }
  boltOut(f) {
    f.out = true; f.T = 0; f.over = 0;
    if (f.self) { this.detach(f.part); this.travel(f.part, f.part.spot, 'off'); return; }
    this.root.attach(f.node); f.move = { t: 0, a: { p: f.node.position.clone(), q: f.node.quaternion.clone() }, b: f.spot }; this.refit(); this.shop.changed.add('engine');
  }
  boltIn(f) {
    if (f.self) { this.jobs = this.jobs.filter((j) => j.f !== f || j.hand); if (!f.part.move) this.fit(f.part.id); return; }
    f.turns = f.free; f.out = false; f.move = null; f.home.add(f.node); this.poseBolt(f); this.root.attach(f.node); const b = { p: f.node.position.clone(), q: f.node.quaternion.clone() }; f.out = true;
    f.move = { t: 0, a: { p: f.spot.p.clone(), q: f.spot.q.clone() }, b, done: () => { f.out = false; f.home.attach(f.node); this.poseBolt(f); } }; f.node.position.copy(f.spot.p); f.node.quaternion.copy(f.spot.q);
  }
  newBolt(f) { if (!f.out && f.state !== 'sound') return this.say('Take the old one out first.'); f.state = 'sound'; this.say('New bolt ready.'); }
  clampOf(id) { const p = this.get(id), b = p.bolts; if (!b.length) return 1; return b.reduce((s, f) => s + (f.out ? 0 : Math.min(1, f.T / f.spec) * (f.state === 'stretched' ? 0.55 : 1)), 0) / b.length; }

  // --- condition ------------------------------------------------------------------------
  condition(p) { if (p.broken) return p.broken; const w = Math.max(p.wearV, p.dirt * 0.9); return w < 0.12 ? 'Good' : p.dirt > p.wearV ? (p.dirt > 0.6 ? 'Filthy' : 'Dirty') : w < 0.4 ? 'Some wear' : w < 0.75 ? 'Worn' : 'Worn out'; }
  eff(id) { const p = this.get(id); return Math.min(1, Math.max(p.broken ? 1 : 0, p.wearV, p.dirt * 0.9)); }
  clean(p) { p.dirt = 0; this.wearLoose(p); this.refit(); this.say(`${p.name} cleaned.`); }
  repair(p) { p.wearV = Math.min(p.wearV, 0.08); p.dirt = 0; this.wearLoose(p); this.refit(); this.say(`${p.name}: ${FIX[p.wear].toLowerCase()} done.`); }
  renew(p, quiet) { p.wearV = p.dirt = 0; p.broken = null; const k = p.id.at(-1); if (p.id === 'e-valveI' || p.id === 'e-valveE') this.sim.bent[k] = false; if (![...this.parts.values()].some((q) => q.broken)) { this.sim.seized = null; this.sim.jam = 0; } this.wearLoose(p); this.refit(); if (!quiet) this.say(`New ${p.name.toLowerCase()} ready to fit.`); }
  hurt(w, a) {
    const add = (ids) => ids.forEach((id) => { const p = this.get(id); p.wearV = Math.min(1, p.wearV + a); }), brk = (id, t) => { this.get(id).broken = t; };
    if (w === 'rings') add(['e-ring1', 'e-ring2', 'e-ring3', 'e-liner']); if (w === 'gasket') add(['e-gasket']); if (w === 'bearings') { if (a >= 1) { brk('e-shells', 'Welded solid'); brk('e-mains', 'Welded solid'); } else add(['e-shells', 'e-mains']); }
    if (w === 'valveI' || w === 'valveE') brk('e-' + w, 'Bent'); if (w === 'rod') { brk('e-rod', 'Bent'); brk('e-shells', 'Smashed'); } if (w === 'piston') { brk('e-piston', 'Scuffed and jammed'); brk('e-liner', 'Scored'); }
    this.stale = true; if (a >= 1) { this.refit(); this.shop.changed.add('engine'); }
  }
  // Swaps in the material for where the part is (cut and X-ray never touch loose parts) and how dirty it is.
  wearLoose(p) { const loose = !this.inEngine(p), lv = Math.max(p.dirt, p.wearV * 0.6), level = lv > 0.62 ? 2 : lv > 0.25 ? 1 : 0; for (const m of p.meshes) if (m.userData.skin) m.material = skin(loose ? 'loose' : m.userData.skin[0], m.userData.skin[1], level); for (const q of this.parts.values()) if (q.on === p.id && q.attached) this.wearLoose(q); }

  // Tells the physics exactly what is bolted together.
  refit() {
    const h = this.sim.hw, on = (id) => (this.inEngine(this.get(id)) ? 1 : 0), w = h.w, c = h.c, e = (id) => this.eff(id), linked = on('e-piston') && on('e-pin') && on('e-rod') && on('e-rodcap') && on('e-crank');
    Object.assign(h, { crank: on('e-crank') && on('e-bed'), piston: linked, flywheel: on('e-fly'), starter: on('e-starter') && this.clampOf('e-starter') > 0.2, head: on('e-head'), chain: on('e-chain'), plug: on('e-plug') && this.get('e-plug').self.T > 1, coil: on('e-coil'), injector: on('e-injector'), intake: on('e-intake'), exhaust: on('e-exhaust'), filter: on('e-filter'), gasket: on('e-gasket'), liner: on('e-liner'), rings: [on('e-ring1'), on('e-ring2'), on('e-ring3')], oilPump: on('e-oilpump'), sump: on('e-sump'), drain: on('e-drain') ? Math.min(1, this.get('e-drain').self.T / 30) : 0, waterPump: on('e-water'), belt: on('e-belt'), hoses: on('e-hoseT') && on('e-hoseB'), shells: on('e-shells') && on('e-mains'), tensioner: on('e-tension') });
    for (const k of ['I', 'E']) Object.assign(h, { ['cam' + k]: on('e-cam' + k) && on('e-sprocket' + k) && on('e-ladder'), ['spring' + k]: on('e-spring' + k), ['valve' + k]: on('e-valve' + k), ['bucket' + k]: on('e-bucket' + k) });
    Object.assign(w, { rings: (e('e-ring1') * 2 + e('e-ring2') + e('e-ring3')) / 4, liner: e('e-liner'), seats: Math.max(e('e-valveI'), e('e-valveE')), gasket: e('e-gasket'), plug: e('e-plug'), filter: e('e-filter'), injector: e('e-injector'), bearings: Math.max(e('e-shells'), e('e-mains')), oilPump: e('e-oilpump'), waterPump: e('e-water'), piston: e('e-piston'), cams: Math.max(e('e-camI'), e('e-camE')) });
    Object.assign(c, { head: this.clampOf('e-head') * (1 - 0.45 * e('e-head')), rod: this.clampOf('e-rodcap'), sump: this.clampOf('e-sump'), water: this.clampOf('e-water'), hoses: Math.min(this.clampOf('e-hoseT'), this.clampOf('e-hoseB')), intake: this.clampOf('e-intake'), ladder: this.clampOf('e-ladder'), exhaust: this.clampOf('e-exhaust'), oilPump: this.clampOf('e-oilpump'), pulley: Math.min(1, this.clampOf('e-pulley') * 2), main: this.clampOf('e-bed'), flywheel: this.clampOf('e-fly') });
    this.stale = false; this.closed = CLOSED.every((id) => this.on(id)) && !this.moves.length && !this.held; this.hideInside(); this.boltsDirty = this.dirtyPose = true;
  }
  // When everything is shut, the inside costs nothing to draw.
  hideInside() {
    const hide = this.closed && !cut.on && !cut.xray && this.explodeNow < 0.001 && this.explode < 0.001; if (hide === this.insideHidden) return; this.insideHidden = hide;
    for (const id of INSIDE) { const p = this.get(id); p.hiddenInside = hide; for (const m of p.meshes) m.layers[hide ? 'disable' : 'enable'](0); } this.oilMesh.visible = !hide; this.boltsDirty = true;
  }
  get missing() { return [...this.parts.values()].filter((p) => !p.attached); }
  get looseBolts() { return this.bolts.filter((f) => f.part.attached && (f.out || f.T < f.spec * 0.75 || f.state !== 'sound')); }
  // The next thing to do, whichever way you are going.
  next(build) {
    if (build) { const l = this.looseBolts.find((f) => !this.blockers(f.part).length); if (l) return { id: l.id, text: `${l.part.name}: ${l.out ? 'put its bolts back' : `tighten to ${l.spec} Nm`}` }; const at = (q) => PARTS.findIndex((d) => d.id === q.id), gone = this.missing.sort((a, b) => at(b) - at(a)), traps = (q) => gone.some((m) => (m.by || []).includes(q.id));
      const p = gone.find((q) => !this.why(q, false) && !traps(q)); if (p) return { id: p.id, text: `Fit the ${p.name.toLowerCase()}` };
      if (gone.length) { const b = gone.flatMap((q) => this.blockers(q))[0]; if (b) return { id: (this.blockers(b)[0] || b).id, text: `Take the ${b.name.toLowerCase()} off again: something goes in behind it` }; }
      return this.looseBolts[0] ? { id: this.looseBolts[0].id, text: `Bolts are loose behind the ${this.blockers(this.looseBolts[0].part)[0].name.toLowerCase()}` } : null; }
    const p = [...this.parts.values()].find((q) => q.attached && !q.fixed && !this.blockers(q).length); if (!p) return null; if (this.boltsIn(p).length) return { id: this.boltsIn(p)[0].id, text: `${p.name}: undo ${this.boltsIn(p).length} bolt${this.boltsIn(p).length > 1 ? 's' : ''}` }; return { id: p.id, text: `Take off the ${p.name.toLowerCase()}` };
  }

  // --- running --------------------------------------------------------------------------
  startWhy() {
    const h = this.sim.hw, s = this.sim; if (this.moves.length || this.jobs.length || this.held) return 'Finish what you are doing first.';
    if (this.explode > 0) return 'Close the exploded view first.'; if (s.seized) return 'The engine is seized. It will not turn until the damaged parts are replaced.';
    if (!h.crank) return 'There is no crankshaft to turn.'; if (!this.inEngine(this.get('e-starter'))) return 'The starter motor is off the engine.'; if (!h.starter) return 'The starter motor is loose. Tighten its bolts.';
    if (!h.flywheel) return 'The starter turns the flywheel, and the flywheel is off.'; if (this.on('e-piston') && !this.on('e-rodcap')) return 'The connecting rod is hanging loose. Fit its cap before turning the crank.'; return null;
  }
  crankIt(on) { if (on) { const w = this.startWhy(); if (w) { this.say(w); return; } if (this.paused) this.paused = false; if (!this.sim.ign && !this.warnedIgn) { this.warnedIgn = true; this.say('Ignition is off, so it will turn over but not fire.'); } } this.sim.starter = on; }
  turnBy(deg) { const s = this.sim; if (s.turning) { this.paused = true; s.stepAngle(deg); } else { if (s.seized) return this.say('Seized solid. It will not turn.'); if (!s.hw.crank) return this.say('There is no crankshaft to turn.'); if (this.on('e-piston') && !this.on('e-rodcap')) return this.say('The connecting rod is hanging loose. Fit its cap before turning the crank.'); s.nudge(deg); if (s.blocked) this.say('It stops solid: a valve is touching the piston. The timing is out.'); } this.dirtyPose = true; this.shop.changed.add('engine'); }
  align() { this.sim.camPhi = this.sim.phi; this.dirtyPose = true; }
  turnCams(deg) { const s = this.sim, was = s.camPhi; s.camPhi = wrap(deg); const l = s.lifts(); if (s.hw.head && s.hw.piston && Math.max(l.I, l.E) * 0.961 > 0.0083 + 0.195 - pinHeight(s.phi * RAD)) { s.camPhi = was; this.say('The valve is touching the piston.'); } this.dirtyPose = true; }
  fill(what) {
    const s = this.sim; if (what === 'oil') { if (!s.hw.sump || !s.hw.drain) return this.say(s.hw.sump ? 'It would run straight out of the drain hole.' : 'There is no sump to hold it.'); s.oil = SPEC.oil; } if (what === 'coolant') { if (!s.hw.hoses || !s.hw.waterPump || !s.hw.head || !s.hw.gasket || !s.hw.liner) return this.say('The cooling system is open. Fit the hoses, pump, head and gasket first.'); s.coolant = SPEC.coolant; } if (what === 'fuel') s.fuel = SPEC.tank; this.dirtyPose = true; this.shop.changed.add('engine');
  }
  cool() { const s = this.sim; if (!this.still) return this.say('Stop the engine first.'); s.Tw = s.Tc = s.To = s.Tb = s.Tx = s.ambient; s.film = 1; this.dirtyPose = true; }

  step(dt) {
    this.stepMoves(dt); this.stepJobs(dt);
    const s = this.sim, live = s.turning || s.starter; if (live && this.paused) return;
    this.prev = s.phi; this.prevW = s.w; s.step(dt * (live ? this.rate : 1));
    if (this.stale && (this.staleT = (this.staleT || 0) + dt) > 0.5) { this.staleT = 0; this.refit(); }
  }

  // --- view modes -------------------------------------------------------------------------
  setCut(o) {
    Object.assign(this, o); const n = { x: V(1, 0, 0), y: V(0, 1, 0), z: V(0, 0, 1) }[this.cutAxis], sgn = this.cutFlip ? -1 : 1, at = this.cutPos[this.cutAxis];
    cut.plane.normal.copy(n).multiplyScalar(-sgn); cut.plane.constant = sgn * (at + this.root.position[this.cutAxis]); cut.n.value.copy(n).multiplyScalar(sgn);
    const f = this.frameLine; f.visible = cut.on; f.position.set(0, 0.13, 0); f.position[this.cutAxis] = at; f.rotation.set(this.cutAxis === 'y' ? PI / 2 : 0, this.cutAxis === 'x' ? PI / 2 : 0, 0); f.scale.set(0.16, this.cutAxis === 'y' ? 0.16 : 0.30, 1); if (this.cutAxis === 'y') f.position.x = 0;
    this.dirtyPose = true; this.shadowWanted = true;
  }
  mode(o) { Object.assign(cut, o); dressAll(); const m = this.oilMesh.material; m.clippingPlanes = cut.on ? [cut.plane] : null; m.side = cut.on ? THREE.DoubleSide : THREE.FrontSide; m.needsUpdate = true; this.setCut({}); this.hideInside(); }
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
  frame(alpha, dt) {
    const s = this.sim; let move = false, shadow = false;
    if (Math.abs(this.explode - this.explodeNow) > 1e-4) { const d = this.explode - this.explodeNow; this.explodeNow += Math.sign(d) * Math.min(Math.abs(d), dt * 1.4, Math.abs(d) * 0.2 + 0.002); this.dirtyPose = true; for (const p of this.parts.values()) if (p.attached && !p.move) this.home(p, p.group.position); this.bolts.forEach((f) => this.poseBolt(f)); this.boltsDirty = true; this.hideInside(); shadow = true; }
    const live = s.turning && !this.paused, busy = this.moves.length || this.jobs.length || this.held || this.bolts.some((f) => f.move);
    if (live || this.dirtyPose || busy || s.starter || this.pin > 0) {
      let phi = s.phi; if (live && this.prev !== undefined) { let d = s.phi - this.prev; if (d < -360) d += 720; if (d > 360) d -= 720; if (Math.abs(d) < 360) phi = wrap(this.prev + d * alpha); }
      this.shownPhi = phi; this.pose(phi, s.hw.chain ? wrap(phi + s.cam) : s.camPhi);
      this.core.position.y = clamp(s.y, -0.004, 0.004) + this.explodeNow * 0.30; this.core.rotation.z = clamp(s.roll, -0.03, 0.03);
      const lvl = clamp(s.oil / SPEC.oil, 0, 1); this.oilMesh.scale.y = Math.max(0.0004, lvl * 0.048); this.oilMesh.visible = !this.insideHidden && s.oil > 0.004;
      this.boltsDirty = true; move = true; shadow = busy || this.dirtyPose || !this.insideHidden ? this.shadowN++ % (busy ? 1 : 6) === 0 || this.dirtyPose : false; this.dirtyPose = false;
    }
    if (this.shadowWanted) { shadow = true; this.shadowWanted = false; }
    if (s.Tc > 355 || live) this.rig.userData.fan.rotation.z -= dt * (s.Tc > 355 ? 26 : 0);
    if (this.fx.frame(dt)) move = true;
    if (this.boltsDirty) { this.syncBolts(); this.boltsDirty = false; move = true; }
    this.poseTool();
    // Hot exhaust glows from about 500 C
    const T = s.Tx, glow = clamp((T - 740) / 330, 0, 1.4), q = Math.round(glow * 60); if (q !== this.glowQ) { this.glowQ = q; for (const m of hot()) { m.emissive.setRGB(1, 0.07 + 0.13 * glow, 0.01); m.emissiveIntensity = glow * glow * 1.8; } move = true; }
    return { move, shadow };
  }
  poseTool() {
    const { head, arm } = this.toolMeshes; for (const g of [...Object.values(head), ...Object.values(arm)]) g.visible = false;
    const j = this.jobs[0]; if (!j || j.f.move || j.f.out) return; const f = j.f, h = head[this.tool === 'torque' ? 'socket' : this.tool], a = arm[this.tool]; if (!a) return;
    const n = f.self ? f.part.group : f.node, p = n.getWorldPosition(V()).sub(this.root.position), q = n.getWorldQuaternion(new THREE.Quaternion()), up = UP.clone().applyQuaternion(q); if (f.self) p.addScaledVector(up, f.seat.y + (f.part.id === 'e-plug' ? 0.004 : 0));
    const base = new THREE.Quaternion().setFromUnitVectors(UP, up), swing = this.tool === 'screwdriver' ? 0 : Math.asin(Math.sin((f.turns - f.over) * 2 * PI * 1.5)) * 0.5;
    if (h) { h.visible = true; h.position.copy(p).addScaledVector(up, f.s * 0.62); h.quaternion.copy(q); h.scale.setScalar(f.s); }
    a.visible = true; a.position.copy(p).addScaledVector(up, this.tool === 'screwdriver' ? f.s * 0.4 : this.tool === 'wrench' ? f.s * 0.45 : f.s * 1.6); a.quaternion.copy(this.tool === 'screwdriver' ? q : base).multiply(new THREE.Quaternion().setFromAxisAngle(UP, swing + 0.6));
  }

  // --- what the part sheet offers -------------------------------------------------------------
  sigFor(p) { return [p.attached, !!p.move, this.boltsIn(p).length, this.why(p, p.attached), this.tool, this.condition(p), this.jobs.length > 0, this.guides, p.self?.T > 0, this.on('e-chain'), p.self?.state].join('|'); }
  boltSig(f) { return [f.out, !!f.move, this.toolOk(f), this.tool, this.boltWhy(f), f.state, f.T >= f.spec * 0.98].join('|'); }
  pickUp(f) { const t = f.tool; return { type: 'button', label: () => `Pick up the ${t}`, run: () => { this.tool = t; this.setTorque = f.spec; } }; }
  controlsFor(p) {
    const c = [], note = (text) => c.push({ type: 'note', text }), btn = (label, run, quiet) => c.push({ type: 'button', label: () => label, run, quiet });
    if (p.fixed) return c;
    if (p.move) return [{ type: 'note', text: 'Moving' }];
    if (p.attached) {
      const w = this.why(p, true), b = this.boltsIn(p);
      if (p.self) return [...this.boltControls(p.self), ...this.careFor(p)];
      if (w) note(w);
      else if (b.length) { if (!this.toolOk(b[0]) || this.tool === 'torque') c.push(this.pickUp(b[0])); else btn(b.length > 1 ? `Undo all ${b.length} bolts` : `Undo the ${b[0].tool === 'screwdriver' ? 'screw' : 'bolt'}`, () => this.quick(b, -1)); btn('Go to its bolts', () => this.shop.onSelect?.(b[0].id), true); }
      else btn('Take it off', () => this.remove(p.id));
      const loose = p.bolts.filter((f) => f.out || f.T < f.spec * 0.98); if (!w && loose.length) { if (this.tool !== 'torque' && p.bolts[0].tool !== 'screwdriver') c.push({ type: 'button', label: () => 'Pick up the torque wrench', run: () => { this.tool = 'torque'; this.setTorque = p.bolts[0].spec; }, quiet: true }); btn(this.tool === 'torque' ? `Fit all bolts and torque to ${this.setTorque} Nm` : 'Run the bolts in', () => this.quick(loose, 1, p.bolts[0].tool === 'screwdriver' ? p.bolts[0].spec : undefined)); if (this.tool === 'torque' && this.setTorque !== p.bolts[0].spec) btn(`Set the wrench to ${p.bolts[0].spec} Nm`, () => { this.setTorque = p.bolts[0].spec; }, true); }
    } else {
      const w = this.why(p, false); if (w) note(w); else if (this.guides) btn('Fit it', () => this.fit(p.id)); else note('Drag it into place. Snap guides are off, so aim carefully.');
    }
    if (['e-chain', 'e-camI', 'e-camE', 'e-sprocketI', 'e-sprocketE'].includes(p.id) && !this.on('e-chain') && this.still) {
      c.push({ type: 'readout', label: 'Timing marks', get: () => { let d = wrap(this.sim.camPhi - this.sim.phi); if (d > 360) d -= 720; const t = Math.round(d / TOOTH); return t ? `${Math.abs(t)} ${Math.abs(t) > 1 ? 'teeth' : 'tooth'} ${t > 0 ? 'ahead' : 'behind'}` : 'In line'; } });
      c.push({ type: 'slider', label: 'Turn the camshafts', unit: '°', min: 0, max: 720, step: 1, get: () => this.sim.camPhi, set: (v) => this.turnCams(v) }); btn('Line up the marks', () => this.align(), true);
    }
    return [...c, ...this.careFor(p)];
  }
  careFor(p) {
    const c = []; if (!(p.wear || p.broken)) return c; const bad = this.condition(p); if (bad === 'Good') return c;
    if (p.attached) { c.push({ type: 'note', text: `${bad}. Take it off to put it right.` }); return c; }
    if (p.dirt > 0.1 && !p.broken) c.push({ type: 'button', label: () => 'Clean it', run: () => this.clean(p), quiet: true });
    if (FIX[p.wear] && !p.broken && p.wearV > 0.1) { if (p.wearV < 0.75) c.push({ type: 'button', label: () => FIX[p.wear], run: () => this.repair(p), quiet: true }); else c.push({ type: 'note', text: 'Too far gone to repair.' }); }
    c.push({ type: 'button', label: () => 'Replace with a new one', run: () => this.renew(p), quiet: true }); return c;
  }
  boltControls(f) {
    const c = [], w = this.boltWhy(f), btn = (label, run, quiet) => c.push({ type: 'button', label: () => label, run, quiet }), mates = f.part.bolts;
    if (f.move || f.part.move) return [{ type: 'note', text: 'Moving' }];
    c.push({ type: 'gauge', label: 'Torque', unit: 'Nm', max: f.spec * 2, spec: f.spec, yield: f.spec * YIELD, get: () => f.T, state: () => (f.out ? 'Out' : f.state === 'snapped' ? 'Snapped' : f.state === 'stretched' ? 'Stretched' : f.turns > 0 ? 'Loose' : f.T < f.spec * 0.75 ? 'Too loose' : f.T <= f.spec * 1.15 ? 'Correct' : 'Too tight') });
    if (w) { c.push({ type: 'note', text: w }); return c; }
    if (f.state !== 'sound' && f.out) btn('Fit a new bolt', () => this.newBolt(f));
    if (!this.toolOk(f)) { c.push(this.pickUp(f)); return c; }
    if (this.tool === 'torque') c.push({ type: 'slider', label: 'Wrench set to', unit: 'Nm', min: 1, max: 120, step: 1, get: () => this.setTorque, set: (v) => { this.setTorque = v; } });
    c.push({ type: 'group', label: f.out ? 'Put it back' : 'Turn it', items: [{ label: 'Loosen', start: () => this.hold(f, -1), stop: () => this.letGo() }, { label: 'Tighten', start: () => this.hold(f, 1), stop: () => this.letGo() }] });
    const inn = mates.filter((q) => !q.out), loose = mates.filter((q) => q.out || q.T < q.spec * 0.98);
    if (this.tool !== 'torque' && !f.out) btn('Take it out', () => this.quick([f], -1));
    if (this.tool !== 'torque' && inn.length > 1) btn(`Undo all ${inn.length}`, () => this.quick(inn, -1), true);
    if (loose.length && f.state === 'sound') { btn(this.tool === 'torque' ? `Torque ${loose.length > 1 ? `all ${loose.length}` : 'it'} to ${this.setTorque} Nm` : loose.length > 1 ? `Run all ${loose.length} in` : 'Run it in', () => this.quick(loose, 1, f.tool === 'screwdriver' ? f.spec : undefined), true); if (this.tool !== 'torque' && f.tool !== 'screwdriver') btn('Pick up the torque wrench', () => { this.tool = 'torque'; this.setTorque = f.spec; }, true); }
    return c;
  }

  // --- whole-engine shortcuts and saving --------------------------------------------------------
  // Puts everything together at the correct torque, instantly.
  assemble(worn) {
    this.stopNow(); this.moves = []; this.jobs = []; this.held = null; this.ghost.visible = false;
    for (const p of this.parts.values()) { p.move = null; p.wearV = p.dirt = 0; p.broken = null; if (!p.attached) { p.host.add(p.group); p.attached = true; } this.home(p, p.group.position); p.group.quaternion.copy(p.home.q); }
    for (const f of this.bolts) { f.move = null; f.out = false; f.turns = 0; f.T = f.spec; f.over = 0.25; f.state = 'sound'; if (!f.self) f.home.add(f.node); this.poseBolt(f); }
    if (worn) for (const [id, w, d] of [['e-filter', 0, 0.8], ['e-plug', 0.42, 0.5], ['e-injector', 0.15, 0.4], ['e-ring1', 0.55, 0], ['e-ring2', 0.5, 0], ['e-ring3', 0.65, 0], ['e-liner', 0.45, 0], ['e-valveE', 0.5, 0.55], ['e-valveI', 0.3, 0.5], ['e-gasket', 0.35, 0], ['e-shells', 0.5, 0], ['e-mains', 0.4, 0], ['e-water', 0.45, 0], ['e-piston', 0.3, 0.5], ['e-head', 0.2, 0.45], ['e-camE', 0.35, 0]]) { const p = this.get(id); p.wearV = w; p.dirt = d; }
    const s = this.sim; s.reset(); s.cam = 0; s.jam = 0; for (const p of this.parts.values()) this.wearLoose(p); this.refit();
  }
  // Lays every part out on the bench, instantly.
  strip() {
    this.assemble(); const s = this.sim; s.oil = 0; s.coolant = 0; for (const f of this.bolts) if (!f.self) { f.out = true; f.T = f.over = 0; f.turns = f.free; this.root.add(f.node); f.node.position.copy(f.spot.p); f.node.quaternion.copy(f.spot.q); } else { f.out = true; f.T = 0; f.turns = f.free; }
    for (const p of this.parts.values()) if (!p.fixed) { this.root.add(p.group); p.attached = false; p.group.position.copy(p.spot.p); p.group.quaternion.copy(p.spot.q); } for (const p of this.parts.values()) this.wearLoose(p); this.refit();
  }
  stopNow() { const s = this.sim; s.w = 0; s.starter = false; s.ign = false; s.throttle = 0; s.brake = 0; this.paused = false; }
  state() {
    const s = this.sim, r = (v, n = 3) => +v.toFixed(n), P = {}, F = {};
    for (const p of this.parts.values()) if (!p.attached || p.wearV > 0.005 || p.dirt > 0.005 || p.broken) P[p.id] = [p.attached || p.move?.dir === 'on' ? 1 : 0, r(p.wearV), r(p.dirt), p.broken || 0];
    for (const f of this.bolts) if (f.out || f.T !== f.spec || f.state !== 'sound') F[`${f.part.id}:${f.i}`] = [f.out ? 1 : 0, r(f.T, 1), f.state];
    return { P, F, sim: [r(s.phi, 1), r(s.camPhi, 1), r(s.cam, 2), r(s.oil), r(s.coolant), r(s.fuel), r(s.Tw, 0), r(s.Tc, 0), r(s.To, 0)], seized: s.seized, tool: this.tool, guides: this.guides, view: [this.explode, cut.xray, cut.on, this.cutAxis, this.cutPos, this.cutFlip, cut.moving, this.gasOn], rate: this.rate, heat: s.heatRate };
  }
  restore(d) {
    this.assemble(false); this.explode = this.explodeNow = 0; if (!d || typeof d !== 'object') { this.tool = 'socket'; this.guides = true; this.rate = 1; this.sim.heatRate = 1; this.cutAxis = 'z'; this.cutFlip = false; this.cutPos = { z: 0, x: 0, y: 0.17 }; this.mode({ xray: false, on: false, moving: false }); return; }
    const s = this.sim, a = Array.isArray(d.sim) ? d.sim : [], obj = (o) => (o && typeof o === 'object' ? o : {}), P = obj(d.P), F = obj(d.F), v = Array.isArray(d.view) ? d.view : [];
    s.phi = num(a[0], 0, 719.9, 0); s.camPhi = num(a[1], 0, 719.9, s.phi); s.cam = num(a[2], -360, 360, 0); s.oil = num(a[3], 0, SPEC.oil, SPEC.oil); s.coolant = num(a[4], 0, SPEC.coolant, SPEC.coolant); s.fuel = num(a[5], 0, SPEC.tank, SPEC.tank); s.Tw = num(a[6], 280, 520, 293); s.Tc = num(a[7], 280, 381, 293); s.To = s.Tb = num(a[8], 280, 420, 293); s.fillCylinder();
    for (const p of this.parts.values()) { const q = P[p.id]; if (!Array.isArray(q)) continue; p.wearV = num(q[1], 0, 1, 0); p.dirt = num(q[2], 0, 1, 0); p.broken = typeof q[3] === 'string' ? q[3].slice(0, 40) : null; if (!q[0] && !p.fixed) { this.root.add(p.group); p.attached = false; p.group.position.copy(p.spot.p); p.group.quaternion.copy(p.spot.q); } }
    for (const f of this.bolts) { const q = F[`${f.part.id}:${f.i}`]; if (!f.part.attached && !f.self) { f.out = true; } if (f.self && !f.part.attached) f.out = true; if (Array.isArray(q)) { f.out = f.self ? !f.part.attached : !!q[0] || f.out; f.T = num(q[1], 0, f.spec * 3, f.spec); f.state = ['stretched', 'snapped'].includes(q[2]) ? q[2] : 'sound'; } if (f.out) { f.T = f.over = 0; f.turns = f.free; if (!f.self) { this.root.add(f.node); f.node.position.copy(f.spot.p); f.node.quaternion.copy(f.spot.q); } } else { f.over = Math.min(SNAP, f.T / (f.spec / 0.25)); f.turns = f.T > 0 || f.state !== 'sound' ? 0 : 1; this.poseBolt(f); } }
    s.bent.I = this.get('e-valveI').broken === 'Bent'; s.bent.E = this.get('e-valveE').broken === 'Bent'; s.seized = ['rod', 'bearings', 'piston'].includes(d.seized) && [...this.parts.values()].some((p) => p.broken) ? d.seized : null;
    if (TOOLS.some((t) => t.id === d.tool)) this.tool = d.tool; this.guides = d.guides !== false; this.rate = num(d.rate, 0.01, 1, 1); s.heatRate = d.heat === 10 ? 10 : 1;
    this.explode = this.explodeNow = num(v[0], 0, 1, 0); this.cutAxis = ['x', 'y', 'z'].includes(v[3]) ? v[3] : 'z'; const c = obj(v[4]); this.cutPos = { z: num(c.z, -0.13, 0.13, 0), x: num(c.x, -0.2, 0.2, 0), y: num(c.y, -0.14, 0.42, 0.17) }; this.cutFlip = v[5] === true; this.gasOn = v[7] !== false;
    for (const p of this.parts.values()) { if (p.attached) this.home(p, p.group.position); this.wearLoose(p); } this.bolts.forEach((f) => this.poseBolt(f)); this.mode({ xray: v[1] === true, on: v[2] === true, moving: v[6] === true }); this.refit();
  }
}
