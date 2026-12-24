// A machine you can open: named parts with real joining bolts, a fixed order of removal, tools, wear,
// a bench to lay everything out on, exploded, X-ray and cutaway views, and dragging by hand.
// What each machine is made of, and what its parts do to its physics, is supplied by a subclass.
import * as THREE from 'three';
import { PI, V, Builder, turned, rbox } from '../core/geo.js';
import { itemBox } from '../core/select.js';
import { num } from '../core/store.js';
import { skin, dressAll, hot, followCut, useCut, freeCut } from './skin.js';

const UP = V(0, 1, 0), clamp = THREE.MathUtils.clamp, lower = (t) => (/^[A-Z]{2}|^\d/.test(t) ? t : t[0].toLowerCase() + t.slice(1));
export const TOOLS = [
  { id: 'wrench', name: 'Wrench', max: 70 }, { id: 'socket', name: 'Socket', max: 135 },
  { id: 'screwdriver', name: 'Screwdriver', max: 6 }, { id: 'torque', name: 'Torque wrench', max: 200 },
];
const PITCHES = { 4: 0.0007, 5: 0.0008, 6: 0.001, 7: 0.001, 8: 0.00125, 9: 0.00125, 10: 0.0015, 12: 0.0015 };
const YIELD = 1.45, SNAP = 0.62;           // torque ratio where a bolt starts to stretch, and turns past snug where it shears
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const list = (a) => (a.length < 2 ? a[0] : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
export const wrap = (d) => ((d % 720) + 720) % 720;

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

export class Machine {
  // def: { root, pre, parts, closed, inside, moving, carry, fix, worn, cutBox, noun, timing, tray }
  constructor(shop, bench, def, sim, cut, extra) {
    this.shop = shop; this.def = def; this.cut = cut; this.sim = sim; sim.onEvent = (t) => this.say(t); sim.damage = (w, a, i) => this.hurt(w, a, i); this.k = def.scale || 1;
    this.root = new THREE.Group(); this.root.position.set(bench.x, bench.top + bench.up, bench.z); this.root.scale.setScalar(this.k); shop.scene.add(this.root);
    this.core = new THREE.Group(); this.root.add(this.core);      // everything that shakes with the engine
    this.table = -bench.up / this.k; this.mat = bench.mat;
    this.parts = new Map(); this.bolts = []; this.moves = []; this.jobs = []; this.tool = 'socket'; this.setTorque = 10; this.guides = true;
    this.rate = 1; this.paused = false; this.explode = 0; this.explodeNow = 0; this.cutAxis = 'z'; this.cutPos = { ...def.cutBox.at }; this.cutFlip = false; this.gasOn = true;
    this.dirtyPose = true; this.held = null; this.shadowN = 0;
    useCut(cut, () => this.build(extra));
  }
  say(t) { this.shop.onNotice?.(t); }

  // --- construction ------------------------------------------------------------------
  build(extra) {
    this.stage(extra);
    for (const d of this.def.parts) {
      const g = d.build ? d.build() : new THREE.Group();
      const p = { ...d, group: g, attached: true, wearV: 0, dirt: 0, broken: null, bolts: [], level: 0, home: { p: V(...(d.at?.p || [0, 0, 0])), q: new THREE.Quaternion() } };
      if (d.at?.tilt) p.home.q.setFromEuler(new THREE.Euler(0, 0, d.at.tilt)); if (d.at?.d) p.home.q.setFromUnitVectors(UP, V(...d.at.d));
      p.exv = V(...(d.ex || [0, 0, 0])); p.outv = V(...(d.out || [0, 1, 0])).normalize();
      p.meshes = []; g.traverse((o) => { if (o.isMesh) { p.meshes.push(o); const u = o.material.userData; if (u?.set) o.userData.skin = [u.set, u.base]; } });
      this.parts.set(d.id, p); this.register(p);
    }
    for (const p of this.parts.values()) { const under = this.parts.get(p.on), host = p.still || (under && under.still) ? this.root : p.fixed || under.fixed ? this.core : under.group; p.host = host; host.add(p.group); p.group.position.copy(p.home.p); p.group.quaternion.copy(p.home.q); }
    this.kids = (id) => [...this.parts.values()].filter((p) => p.on === id && p.attached);
    this.makeBolts();
    this.root.updateMatrixWorld(true);
    this.layOut();
    this.dress();
    const h = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([V(-1, -1), V(1, -1), V(1, 1), V(-1, 1)]), new THREE.LineBasicMaterial({ color: 0xa8201a, transparent: true, opacity: 0.55 })); h.visible = false; h.userData.noPick = true; h.raycast = () => {}; this.frameLine = h; this.root.add(h);
    // Ghost that shows where a part belongs
    this.ghost = new THREE.Group(); this.ghost.visible = false; this.root.add(this.ghost); this.ghostMat = new THREE.MeshBasicMaterial({ color: 0x1f44d9, transparent: true, opacity: 0.28, depthWrite: false, name: 'glass' });
    this.toolMeshes = this.makeTools();
    for (const p of this.parts.values()) p.meshes.forEach(followCut);
    this.refit();
  }
  at(x, y, z) { return V(x, y, z).multiplyScalar(this.k).add(this.root.position); }
  local(v) { return v.sub(this.root.position).divideScalar(this.k); } // from the workshop to this machine's own measurements
  register(p) {
    const self = this, id = p.id;
    this.shop.item(id, p.group, {
      name: p.name, kind: p.kind, text: p.text, engine: true, part: p, big: p.big, small: p.small, view: { th: 0.5, ph: 1.15, fit: 0.2 }, machine: this,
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
    const sets = new Map(), moving = new Set(this.def.moving), specOf = (p) => this.def.parts.find((d) => d.id === p.id).bolts;
    const add = (p, spec, s, d, len, tool, [x, y, z, dir], i, n) => {
      const node = new THREE.Group(), f = { id: n > 1 || !p.thread ? `${p.id}:${i}` : p.id, part: p, i, n, spec, s: s / 1000, d: d / 1000, len: len / 1000, tool, pitch: PITCHES[d], out: false, turns: 0, T: spec, over: 0, state: 'sound', spin: (i * 0.7) % 1, node, seat: V(x, y, z), dir: V(...dir).normalize(), home: p.group };
      f.free = Math.min(8, Math.max(4, Math.round(f.len / f.pitch / 2.5))); f.q0 = new THREE.Quaternion().setFromUnitVectors(UP, f.dir);
      p.bolts.push(f); this.bolts.push(f); p.group.add(node); return f;
    };
    for (const p of this.parts.values()) {
      if (Array.isArray(specOf(p))) {
        const [spec, s, d, len, tool, ...at] = specOf(p); p.bolts = [];
        at.forEach((a, i) => { const f = add(p, spec, s, d, len, tool, Array.isArray(a[3]) ? a : [...a.slice(0, 3), a[3]], i, at.length); const key = [s, d, len, tool === 'screwdriver', moving.has(p.id) ? 'move' : 'fixed'].join('|'); if (!sets.has(key)) sets.set(key, []); f.index = sets.get(key).length; sets.get(key).push(f); f.key = key; });
      } else if (p.thread) { // the part is itself a threaded fastener (spark plug, drain plug)
        const [spec, s, d, len, tool, y] = p.thread; p.bolts = []; const f = add(p, spec, s, d, len, tool, [0, y, 0, [0, 1, 0]], 0, 1); p.self = f; f.self = true;
        if (!p.build) { const g = boltGeometry(s / 1000, d / 1000, len / 1000, false), m = new THREE.Mesh(g, skin('fixed', 'brass')); m.castShadow = true; m.userData.skin = ['fixed', 'brass']; p.group.add(m); p.meshes.push(m); }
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
    const self = this, what = f.tool === 'screwdriver' ? 'clamp screw' : 'bolt', low = lower(f.part.name);
    this.shop.item(f.id, f.node, {
      name: `${f.part.name}, ${what}${f.n > 1 ? ` ${f.i + 1}` : ''}`, kind: 'Fastener', machine: this, engine: true, bolt: f, small: true, skip: true,
      get text() { return f.state === 'snapped' ? 'Sheared off. Take out what is left and fit a new one.' : f.state === 'stretched' ? 'Pulled past its limit. The metal has stretched for good and will not hold its clamping force, so it needs replacing.' : `Holds the ${low}. Tightening stretches it like a stiff spring, and that pull is what clamps the joint.`; },
      size: `M${Math.round(f.d * 1000 * this.k)} × ${Math.round(f.len * 1000 * this.k)} mm`, facts: [['Specified torque', `${f.spec} Nm`], ['Fits', f.tool === 'screwdriver' ? 'Screwdriver' : `${Math.round(f.s * 1000 * this.k)} mm socket or wrench`]],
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
      const b = new THREE.Box3(), t = new THREE.Box3(); const walk = (q, fn) => { q.meshes.forEach(fn); for (const k of this.kids(q.id)) if (!(p.by || []).includes(k.id)) walk(k, fn); }; walk(p, (o) => { { if (o.isInstancedMesh) { if (!p.span) return; t.set(V(...p.span[0]), V(...p.span[1])).applyMatrix4(o.matrixWorld); } else { o.geometry.computeBoundingBox(); t.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); } b.union(t); } });
      this.local(b.min); this.local(b.max); // counts whatever stays bolted to it when it comes off
      was[0].add(p.group); p.group.position.copy(was[1]); p.group.quaternion.copy(was[2]);
      items.push({ p, q, b, w: b.max.x - b.min.x, d: b.max.z - b.min.z });
    }
    // Skyline packing: tallest footprints first, each into the lowest gap that takes it
    items.sort((a, b) => b.d * b.w - a.d * a.w); const gap = this.def.gap ?? 0.010, cell = 0.005, cols = Math.floor((M.x1 - M.x0) / cell), rows = Math.floor((M.z1 - M.z0) / cell), used = new Uint8Array(cols * rows); this.unplaced = 0;
    const tray = this.def.tray; this.tray = { x: M.x0, z: M.z1 - tray.d, ...tray };
    const fill = (c, r, w, h) => { for (let j = r; j < r + h; j++) for (let i = c; i < c + w; i++) used[j * cols + i] = 1; };
    fill(0, rows - Math.ceil(tray.d / cell), Math.ceil(tray.w / cell) + 1, Math.ceil(tray.d / cell));
    if (this.def.snug) this.nest(items, M, y0); else for (const it of items) {
      let w, h, spot = null;
      for (const turn of [false, true]) { // a quarter turn if it will not go the first way
        if (turn) { if (spot) break; const { min: a, max: c } = it.b; it.b = new THREE.Box3(V(a.z, a.y, -c.x), V(c.z, c.y, -a.x)); it.q = new THREE.Quaternion().setFromAxisAngle(UP, PI / 2).multiply(it.q); [it.w, it.d] = [it.d, it.w]; }
        w = Math.ceil((it.w + gap) / cell); h = Math.ceil((it.d + gap) / cell);
        for (let c = 0; c + w <= cols && !spot; c++) for (let r = 0; r + h <= rows && !spot; r++) { let ok = true; for (let j = r; j < r + h && ok; j++) for (let i = c; i < c + w; i++) if (used[j * cols + i]) { ok = false; break; } if (ok) spot = [c, r]; }
      }
      if (!spot) { this.unplaced++; spot = [cols - w, 0]; } else fill(...spot, w, h);
      it.p.spot = { p: V(M.x0 + (spot[0] + w / 2) * cell - (it.b.min.x + it.b.max.x) / 2, y0 - it.b.min.y, M.z0 + (spot[1] + h / 2) * cell - (it.b.min.z + it.b.max.z) / 2), q: it.q };
    }
    // Bolts lie in rows in a tray, longest at the back
    const T = this.tray, tr = new Builder(); tr.add(rbox(T.w, 0.004, T.d, 0.002), 'blackOxide', T.x + T.w / 2, y0 + 0.002, T.z + T.d / 2);
    for (const s of [0, 1]) { tr.add(rbox(T.w, 0.016, 0.004, 0.0015), 'plasticRed', T.x + T.w / 2, y0 + 0.008, T.z + s * T.d); tr.add(rbox(0.004, 0.016, T.d, 0.0015), 'plasticRed', T.x + s * T.w, y0 + 0.008, T.z + T.d / 2); }
    const g = tr.build(); this.root.add(g); this.shop.item(`${this.def.pre}-tray`, g, { machine: this, name: 'Bolt tray', kind: 'Workholding', text: 'Every bolt goes back to the hole it came from, so each one has its own place here.', facts: [['Fasteners', String(this.bolts.filter((f) => !f.self).length)]], view: { th: 0.2, ph: 0.8, fit: 0.24 }, big: true });
    let x = T.x + 0.016, z = T.z + 0.012, row = 0; const flat = new THREE.Quaternion().setFromUnitVectors(UP, V(0, 0, 1));
    for (const f of this.bolts.filter((q) => !q.self).sort((a, b) => b.len - a.len || b.s - a.s)) { const step = f.s * 1.42 + 0.0015; if (x + step > T.x + T.w - 0.006) { x = T.x + 0.016; z += row + 0.004; row = 0; } row = Math.max(row, f.len + f.s * 0.7); f.spot = { p: V(x, y0 + 0.004 + f.s * 0.70, z + f.len), q: flat }; x += step; }
    this.trayOver = z + row > T.z + T.d;
  }
  // Packs by true outline instead of by box, so a valve can lie in the crook of an exhaust. For machines with a great many parts.
  nest(items, M, y0) {
    const cell = 0.006, cols = Math.floor((M.x1 - M.x0) / cell), rows = Math.floor((M.z1 - M.z0) / cell), used = new Uint8Array(cols * rows), T = this.tray, v = V(), tw = Math.ceil((T.w + 0.012) / cell), td = Math.ceil((T.d + 0.012) / cell), from = new Map();
    for (let j = rows - td; j < rows; j++) for (let i = 0; i < tw; i++) used[j * cols + i] = 1;
    for (const it of items) {
      const w = Math.ceil(it.w / cell) + 3, h = Math.ceil(it.d / cell) + 3, mask = new Uint8Array(w * h), g = it.p.group, was = [g.parent, g.position.clone(), g.quaternion.clone()], put = (x, z) => { mask[(Math.floor((z - it.b.min.z) / cell) + 1) * w + Math.floor((x - it.b.min.x) / cell) + 1] = 1; };
      this.root.add(g); g.position.set(0, 0, 0); g.quaternion.copy(it.q); g.updateMatrixWorld(true);
      const walk = (p) => { for (const o of p.meshes) { if (o.isInstancedMesh) { mask.fill(1); continue; } const a = o.geometry.attributes.position, ix = o.geometry.index, P = new Float32Array(a.count * 2); for (let i = 0; i < a.count; i++) { this.local(v.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld)); P[i * 2] = v.x; P[i * 2 + 1] = v.z; }
        for (let k = 0; k < ix.count; k += 3) { const A = ix.getX(k) * 2, B = ix.getX(k + 1) * 2, C = ix.getX(k + 2) * 2, n = Math.max(1, Math.ceil(Math.max(Math.abs(P[A] - P[B]), Math.abs(P[A + 1] - P[B + 1]), Math.abs(P[A] - P[C]), Math.abs(P[A + 1] - P[C + 1])) / cell)); for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) { const s = i / n, t = j / n; put(P[A] + (P[B] - P[A]) * s + (P[C] - P[A]) * t, P[A + 1] + (P[B + 1] - P[A + 1]) * s + (P[C + 1] - P[A + 1]) * t); } } }
        for (const k of this.kids(p.id)) if (!(p.by || []).includes(k.id)) walk(k); }; walk(it.p); was[0].add(g); g.position.copy(was[1]); g.quaternion.copy(was[2]);
      const cells = (turn) => { const out = []; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let on = mask[j * w + i]; if (!on) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (i + a >= 0 && i + a < w && j + b >= 0 && j + b < h && mask[(j + b) * w + i + a]) on = 1; if (on) out.push(turn ? [j, w - 1 - i] : [i, j]); } return out; }; // one cell of clear space all round
      const kind = it.p.id.replace(/\d+$/, ''), start = from.get(kind) || 0; let best = null;
      for (const turn of [false, true]) {
        const W = turn ? h : w, H = turn ? w : h, list = cells(turn), edge = list.filter((_, i) => i % 7 === 0).concat(list); // a scattered few first: most places fail at once
        for (let c = 0; c + W <= cols && !best; c++) { if (turn ? false : c < start) continue; for (let r = 0; r + H <= rows; r++) { let ok = true; for (const [i, j] of edge) if (used[(r + j) * cols + c + i]) { ok = false; break; } if (ok) { best = { c, r, turn, list }; break; } } } if (best) break;
      }
      if (!best) { this.unplaced++; it.p.spot = { p: V(M.x1 - it.b.max.x, y0 - it.b.min.y, M.z0 - it.b.min.z), q: it.q }; continue; }
      if (!best.turn) from.set(kind, best.c); for (const [i, j] of best.list) used[(best.r + j) * cols + best.c + i] = 1; let b = it.b, q = it.q; if (best.turn) { b = new THREE.Box3(V(b.min.z, b.min.y, -b.max.x), V(b.max.z, b.max.y, -b.min.x)); q = new THREE.Quaternion().setFromAxisAngle(UP, PI / 2).multiply(q); }
      it.p.spot = { p: V(M.x0 + (best.c + 1) * cell - b.min.x, y0 - b.min.y, M.z0 + (best.r + (best.turn ? 2 : 1)) * cell - b.min.z), q };
    }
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
  get live() { return this.sim.turning || !!this.sim.starter; }  // anything moving by itself
  get still() { return !this.live; }
  advance(dt) { this.sim.step(dt); }
  blockers(p) { return (p.by || []).filter((id) => this.on(id)).map((id) => this.get(id)); }
  boltsIn(p) { return p.bolts.filter((f) => !f.out && !f.self); }
  inEngine(p) { for (let q = p; q; q = this.parts.get(q.on)) { if (!q.attached) return false; if (q.fixed) return true; } return true; }
  why(p, going) { // reason text, or null when it can be done
    if (!this.still) return 'Stop the engine first.';
    if (p.fixed) return this.def.stays;
    const b = this.blockers(p), names = list(b.slice(0, 3).map((q) => lower(q.name)));
    if (b.length) return going ? `Take off the ${names} first.` : `This goes in before the ${names}. Take ${b.length > 1 ? 'them' : 'it'} off to fit it.`;
    if (going) {
      return this.whyNot(p);
    }
    const n = (p.need || []).filter((id) => !this.on(id)).map((id) => lower(this.get(id).name)); if (n.length) return `Fit the ${list(n)} first.`;
    if (p.on && !this.on(p.on) && !this.def.carry.includes(p.on)) return `Fit the ${lower(this.get(p.on).name)} first.`;
    return null;
  }
  whyNot() { return null; }
  boltWhy(f) {
    if (!this.still) return 'Stop the engine first.';
    const p = f.part, b = this.blockers(p); if (b.length) return `The ${lower(b[0].name)} is in the way.`;
    if (f.out && !p.attached && !f.self) return `Fit the ${lower(p.name)} first.`;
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
  detach(p) { this.root.attach(p.group); p.attached = false; this.wearLoose(p); this.refit(); }
  fit(id, quiet, snap) {
    const p = this.get(id); if (p.attached || (p.move && !snap)) return false;
    const w = this.why(p, false); if (w) { if (!quiet) this.say(w); return false; }
    this.travel(p, null, 'on'); return true;
  }
  // Takes the whole machine out of the workshop, so another can stand in its place.
  dispose() {
    const S = this.shop, gone = (o) => { o.geometry?.dispose(); o.dispose?.(); }; for (const [id, it] of S.items) if (it.machine === this) S.items.delete(id);
    for (const { fitted, loose } of this.pools.values()) for (const m of [fitted, loose]) { S.scene.remove(m); gone(m); } this.root.traverse(gone); S.scene.remove(this.root); freeCut(this.cut);
  }
  land(p) {
    p.host.attach(p.group); p.attached = true; p.move = null; this.home(p, p.group.position); p.group.quaternion.copy(p.home.q); this.wearLoose(p);
    this.landed(p);
    if (p.self) { p.self.out = false; p.self.turns = p.self.free; p.self.T = 0; p.self.over = 0; }
    this.refit(); this.dirtyPose = true;
  }
  landed() {}
  poseTarget() {}
  travel(p, spot, dir) { // straight out along its own line, then across to the bench (or the reverse)
    const from = { p: p.group.position.clone(), q: p.group.quaternion.clone() }, m = { p, dir, t: 0, dur: dir === 'on' || spot ? 0.95 : 0.4, from };
    const size = Math.max(0.10, (itemBox(p.group).getSize(V()).length() * 0.55) / this.k);
    if (dir === 'off') { const w = p.outv.clone().applyQuaternion(p.host.getWorldQuaternion(new THREE.Quaternion())); m.via = from.p.clone().addScaledVector(w, p.outv.y < -0.5 ? 0.065 : Math.min(0.30, size)); m.to = spot; }
    if (p.group.parent !== this.root) this.root.attach(p.group);
    this.moves.push(m); p.move = m;
  }
  homeWorld(p) { // where the part belongs right now, in root space
    this.root.updateMatrixWorld(true); const m = new THREE.Matrix4().compose(this.home(p, V()), p.home.q, V(1, 1, 1)); this.poseTarget(p, m); m.premultiply(p.host.matrixWorld).premultiply(this.root.matrixWorld.clone().invert());
    const a = V(), q = new THREE.Quaternion(); m.decompose(a, q, V()); return { p: a, q };
  }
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
    const p = this.held, g = p.group; this.local(g.position.copy(world)); g.position.y = Math.max(this.table + 0.01, g.position.y);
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
    this.root.attach(f.node); f.move = { t: 0, a: { p: f.node.position.clone(), q: f.node.quaternion.clone() }, b: f.spot }; this.refit();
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
  repair(p) { p.wearV = Math.min(p.wearV, 0.08); p.dirt = 0; this.wearLoose(p); this.refit(); this.say(`${p.name}: ${this.def.fix[p.wear].toLowerCase()} done.`); }
  renew(p, quiet) { p.wearV = p.dirt = 0; p.broken = null; this.renewed(p); if (![...this.parts.values()].some((q) => q.broken)) { this.sim.seized = null; this.sim.jam = 0; } this.wearLoose(p); this.refit(); if (!quiet) this.say(`New ${lower(p.name)} ready to fit.`); }
  renewed() {}
  // Swaps in the material for where the part is (cut and X-ray never touch loose parts) and how dirty it is.
  wearLoose(p) { const loose = !this.inEngine(p), lv = Math.max(p.dirt, p.wearV * 0.6), level = lv > 0.62 ? 2 : lv > 0.25 ? 1 : 0; for (const m of p.meshes) if (m.userData.skin) m.material = skin(loose ? 'loose' : m.userData.skin[0], m.userData.skin[1], level, this.cut); for (const q of this.parts.values()) if (q.on === p.id && q.attached) this.wearLoose(q); }

  // Tells the physics exactly what is bolted together.
  refit() { this.sense(); this.stale = false; this.closed = this.def.closed.every((id) => this.on(id)) && !this.moves.length && !this.held; this.hideInside(); this.boltsDirty = this.dirtyPose = true; }
  // When everything is shut, the inside costs nothing to draw.
  hideInside() {
    const hide = this.closed && !this.cut.on && !this.cut.xray && this.explodeNow < 0.001 && this.explode < 0.001; if (hide === this.insideHidden) return; this.insideHidden = hide;
    for (const id of this.def.inside) { const p = this.get(id); p.hiddenInside = hide; for (const m of p.meshes) m.layers[hide ? 'disable' : 'enable'](0); } this.hid?.(hide); this.boltsDirty = true;
  }
  get missing() { return [...this.parts.values()].filter((p) => !p.attached); }
  get looseBolts() { return this.bolts.filter((f) => f.part.attached && (f.out || f.T < f.spec * 0.75 || f.state !== 'sound')); }
  // The next thing to do, whichever way you are going.
  next(build) {
    if (build) { const l = this.looseBolts.find((f) => !this.blockers(f.part).length); if (l) return { id: l.id, text: `${l.part.name}: ${l.out ? 'put its bolts back' : `tighten to ${l.spec} Nm`}` }; const at = (q) => this.def.parts.findIndex((d) => d.id === q.id), gone = this.missing.sort((a, b) => at(b) - at(a)), traps = (q) => gone.some((m) => (m.by || []).includes(q.id));
      const p = gone.find((q) => !this.why(q, false) && !traps(q)); if (p) return { id: p.id, text: `Fit the ${lower(p.name)}` };
      if (gone.length) { const b = gone.flatMap((q) => this.blockers(q))[0]; if (b) return { id: (this.blockers(b)[0] || b).id, text: `Take the ${lower(b.name)} off again: something goes in behind it` }; }
      return this.looseBolts[0] ? { id: this.looseBolts[0].id, text: `Bolts are loose behind the ${lower(this.blockers(this.looseBolts[0].part)[0].name)}` } : null; }
    const p = [...this.parts.values()].find((q) => q.attached && !q.fixed && !this.blockers(q).length); if (!p) return null; if (this.boltsIn(p).length) return { id: this.boltsIn(p)[0].id, text: `${p.name}: undo ${this.boltsIn(p).length} bolt${this.boltsIn(p).length > 1 ? 's' : ''}` }; return { id: p.id, text: `Take off the ${lower(p.name)}` };
  }

  step(dt) {
    this.stepMoves(dt); this.stepJobs(dt);
    const s = this.sim, live = this.live; if (live && this.paused) return;
    this.prev = s.phi; this.prevW = s.w; this.advance(dt * (live ? this.rate : 1));
    if (this.stale && (this.staleT = (this.staleT || 0) + dt) > 0.5) { this.staleT = 0; this.refit(); }
  }

  // --- view modes -------------------------------------------------------------------------
  setCut(o) {
    Object.assign(this, o); const cut = this.cut, B = this.def.cutBox, n = { x: V(1, 0, 0), y: V(0, 1, 0), z: V(0, 0, 1) }[this.cutAxis], sgn = this.cutFlip ? -1 : 1, at = this.cutPos[this.cutAxis];
    cut.plane.normal.copy(n).multiplyScalar(-sgn); cut.plane.constant = sgn * (at * this.k + this.root.position[this.cutAxis]); cut.n.value.copy(n).multiplyScalar(sgn);
    const f = this.frameLine; f.visible = cut.on; f.position.set(B.c[0], B.c[1], B.c[2]); f.position[this.cutAxis] = at; f.rotation.set(this.cutAxis === 'y' ? PI / 2 : 0, this.cutAxis === 'x' ? PI / 2 : 0, 0); f.scale.set(this.cutAxis === 'x' ? B.h[2] : B.h[0], this.cutAxis === 'y' ? B.h[2] : B.h[1], 1);
    this.dirtyPose = true; this.shadowWanted = true;
  }
  mode(o) { Object.assign(this.cut, o); dressAll(this.cut); this.sliced?.(); this.setCut({}); this.hideInside(); }
  frame(alpha, dt) {
    const s = this.sim; let move = false, shadow = false;
    if (Math.abs(this.explode - this.explodeNow) > 1e-4) { const d = this.explode - this.explodeNow; this.explodeNow += Math.sign(d) * Math.min(Math.abs(d), dt * 1.4, Math.abs(d) * 0.2 + 0.002); this.dirtyPose = true; for (const p of this.parts.values()) if (p.attached && !p.move) this.home(p, p.group.position); this.bolts.forEach((f) => this.poseBolt(f)); this.boltsDirty = true; this.hideInside(); shadow = true; }
    const live = s.turning && !this.paused, busy = this.moves.length || this.jobs.length || this.held || this.bolts.some((f) => f.move);
    if (live || this.dirtyPose || busy || s.starter || this.stirring?.()) {
      let phi = s.phi; if (live && this.prev !== undefined) { let d = s.phi - this.prev; if (d < -360) d += 720; if (d > 360) d -= 720; if (Math.abs(d) < 360) phi = wrap(this.prev + d * alpha); }
      this.shownPhi = phi; this.pose(phi, s.hw.chain ? wrap(phi + s.cam) : s.camPhi, dt);
      this.core.position.y = clamp(s.y, -0.004, 0.004) + this.explodeNow * this.def.lift; this.core.rotation[this.def.axis] = clamp(s.roll, -0.03, 0.03);
      this.boltsDirty = true; move = true; shadow = busy || this.dirtyPose || !this.insideHidden ? this.shadowN++ % (busy ? 1 : 6) === 0 || this.dirtyPose : false; this.dirtyPose = false;
    }
    if (this.shadowWanted) { shadow = true; this.shadowWanted = false; }
    if (this.after(dt, live)) move = true;
    if (this.fx.frame(dt)) move = true;
    if (this.boltsDirty) { this.syncBolts(); this.boltsDirty = false; move = true; }
    this.poseTool();
    // Hot exhaust glows from about 500 C
    const T = s.Tx, glow = clamp((T - 740) / 330, 0, 1.4), q = Math.round(glow * 60); if (q !== this.glowQ) { this.glowQ = q; for (const m of hot(this.cut)) { m.emissive.setRGB(1, 0.07 + 0.13 * glow, 0.01); m.emissiveIntensity = glow * glow * 1.8; } move = true; }
    return { move, shadow };
  }
  poseTool() {
    const { head, arm } = this.toolMeshes; for (const g of [...Object.values(head), ...Object.values(arm)]) g.visible = false;
    const j = this.jobs[0]; if (!j || j.f.move || j.f.out) return; const f = j.f, h = head[this.tool === 'torque' ? 'socket' : this.tool], a = arm[this.tool]; if (!a) return;
    const n = f.self ? f.part.group : f.node, p = this.local(n.getWorldPosition(V())), q = n.getWorldQuaternion(new THREE.Quaternion()), up = UP.clone().applyQuaternion(q); if (f.self) p.addScaledVector(up, f.seat.y + (f.part.build ? 0.004 : 0));
    const base = new THREE.Quaternion().setFromUnitVectors(UP, up), swing = this.tool === 'screwdriver' ? 0 : Math.asin(Math.sin((f.turns - f.over) * 2 * PI * 1.5)) * 0.5;
    if (h) { h.visible = true; h.position.copy(p).addScaledVector(up, f.s * 0.62); h.quaternion.copy(q); h.scale.setScalar(f.s); }
    a.visible = true; a.position.copy(p).addScaledVector(up, this.tool === 'screwdriver' ? f.s * 0.4 : this.tool === 'wrench' ? f.s * 0.45 : f.s * 1.6); a.quaternion.copy(this.tool === 'screwdriver' ? q : base).multiply(new THREE.Quaternion().setFromAxisAngle(UP, swing + 0.6));
  }

  // --- what the part sheet offers -------------------------------------------------------------
  sigFor(p) { return [p.attached, !!p.move, this.boltsIn(p).length, this.why(p, p.attached), this.tool, this.condition(p), this.jobs.length > 0, this.guides, p.self?.T > 0, p.self?.state, this.sigMore?.(p)].join('|'); }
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
    this.offers?.(p, c, btn, note);
    return [...c, ...this.careFor(p)];
  }
  careFor(p) {
    const c = []; if (!(p.wear || p.broken)) return c; const bad = this.condition(p); if (bad === 'Good') return c;
    if (p.attached) { c.push({ type: 'note', text: `${bad}. Take it off to put it right.` }); return c; }
    if (p.dirt > 0.1 && !p.broken) c.push({ type: 'button', label: () => 'Clean it', run: () => this.clean(p), quiet: true });
    if (this.def.fix[p.wear] && !p.broken && p.wearV > 0.1) { if (p.wearV < 0.75) c.push({ type: 'button', label: () => this.def.fix[p.wear], run: () => this.repair(p), quiet: true }); else c.push({ type: 'note', text: 'Too far gone to repair.' }); }
    c.push({ type: 'button', label: () => 'Replace with a new one', run: () => this.renew(p), quiet: true }); return c;
  }
  boltControls(f) {
    const c = [], w = this.boltWhy(f), btn = (label, run, quiet) => c.push({ type: 'button', label: () => label, run, quiet }), mates = f.part.bolts;
    if (f.move || f.part.move) return [{ type: 'note', text: 'Moving' }];
    c.push({ type: 'gauge', label: 'Torque', unit: 'Nm', max: f.spec * 2, spec: f.spec, yield: f.spec * YIELD, get: () => f.T, state: () => (f.out ? 'Out' : f.state === 'snapped' ? 'Snapped' : f.state === 'stretched' ? 'Stretched' : f.turns > 0 ? 'Loose' : f.T < f.spec * 0.75 ? 'Too loose' : f.T <= f.spec * 1.15 ? 'Correct' : 'Too tight') });
    if (w) { c.push({ type: 'note', text: w }); return c; }
    if (f.state !== 'sound' && f.out) btn('Fit a new bolt', () => this.newBolt(f));
    if (!this.toolOk(f)) { c.push(this.pickUp(f)); return c; }
    if (this.tool === 'torque') c.push({ type: 'slider', label: 'Wrench set to', unit: 'Nm', min: 1, max: Math.max(120, Math.ceil(f.spec * 1.4)), step: 1, get: () => this.setTorque, set: (v) => { this.setTorque = v; } });
    c.push({ type: 'group', label: f.out ? 'Put it back' : 'Turn it', items: [{ label: 'Loosen', start: () => this.hold(f, -1), stop: () => this.letGo() }, { label: 'Tighten', start: () => this.hold(f, 1), stop: () => this.letGo() }] });
    const inn = mates.filter((q) => !q.out), loose = mates.filter((q) => q.out || q.T < q.spec * 0.98);
    if (this.tool !== 'torque' && !f.out) btn('Take it out', () => this.quick([f], -1));
    if (this.tool !== 'torque' && inn.length > 1) btn(`Undo all ${inn.length}`, () => this.quick(inn, -1), true);
    if (loose.length && f.state === 'sound') { btn(this.tool === 'torque' ? `Torque ${loose.length > 1 ? `all ${loose.length}` : 'it'} to ${this.setTorque} Nm` : loose.length > 1 ? `Run all ${loose.length} in` : 'Run it in', () => this.quick(loose, 1, f.tool === 'screwdriver' ? f.spec : undefined), true); if (this.tool !== 'torque' && f.tool !== 'screwdriver') btn('Pick up the torque wrench', () => { this.tool = 'torque'; this.setTorque = f.spec; }, true); }
    return c;
  }

  // --- whole-machine shortcuts and saving --------------------------------------------------------
  // Puts everything together at the correct torque, instantly.
  assemble(worn) {
    this.stopNow(); this.moves = []; this.jobs = []; this.held = null; this.ghost.visible = false;
    for (const p of this.parts.values()) { p.move = null; p.wearV = p.dirt = 0; p.broken = null; if (!p.attached) { p.host.add(p.group); p.attached = true; } this.home(p, p.group.position); p.group.quaternion.copy(p.home.q); }
    for (const f of this.bolts) { f.move = null; f.out = false; f.turns = 0; f.T = f.spec; f.over = 0.25; f.state = 'sound'; if (!f.self) f.home.add(f.node); this.poseBolt(f); }
    if (worn) for (const [id, w, d] of this.def.worn) { const p = this.get(id); p.wearV = w; p.dirt = d; }
    const s = this.sim; s.reset(); s.cam = 0; s.jam = 0; this.fresh?.(); for (const p of this.parts.values()) this.wearLoose(p); this.refit();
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
    return { P, F, ...this.more?.(r), sim: [r(s.phi, 1), r(s.camPhi, 1), r(s.cam, 2), r(s.oil), r(s.coolant), r(s.fuel), r(s.Tw, 0), r(s.Tc, 0), r(s.To, 0)], seized: s.seized, tool: this.tool, guides: this.guides, view: [this.explode, this.cut.xray, this.cut.on, this.cutAxis, this.cutPos, this.cutFlip, this.cut.moving, this.gasOn], rate: this.rate, heat: s.heatRate };
  }
  restore(d) {
    this.assemble(false); this.explode = this.explodeNow = 0; if (!d || typeof d !== 'object') { this.tool = 'socket'; this.guides = true; this.rate = 1; this.sim.heatRate = 1; this.cutAxis = 'z'; this.cutFlip = false; this.cutPos = { ...this.def.cutBox.at }; this.gasOn = true; this.mode({ xray: false, on: false, moving: false }); this.recall?.({}); return; }
    const s = this.sim, a = Array.isArray(d.sim) ? d.sim : [], obj = (o) => (o && typeof o === 'object' ? o : {}), P = obj(d.P), F = obj(d.F), v = Array.isArray(d.view) ? d.view : [];
    s.phi = num(a[0], 0, 719.9, 0); s.camPhi = num(a[1], 0, 719.9, s.phi); s.cam = num(a[2], -360, 360, 0); s.oil = num(a[3], 0, s.S.oil, s.S.oil); s.coolant = num(a[4], 0, s.S.coolant, s.S.coolant); s.fuel = num(a[5], 0, s.S.tank, s.S.tank); s.Tw = num(a[6], 280, 520, 293); s.Tc = num(a[7], 280, 381, 293); s.To = s.Tb = num(a[8], 280, 420, 293); s.fillCylinder();
    for (const p of this.parts.values()) { const q = P[p.id]; if (!Array.isArray(q)) continue; p.wearV = num(q[1], 0, 1, 0); p.dirt = num(q[2], 0, 1, 0); p.broken = typeof q[3] === 'string' ? q[3].slice(0, 40) : null; if (!q[0] && !p.fixed) { this.root.add(p.group); p.attached = false; p.group.position.copy(p.spot.p); p.group.quaternion.copy(p.spot.q); } }
    for (const f of this.bolts) { const q = F[`${f.part.id}:${f.i}`]; if (!f.part.attached && !f.self) { f.out = true; } if (f.self && !f.part.attached) f.out = true; if (Array.isArray(q)) { f.out = f.self ? !f.part.attached : !!q[0] || f.out; f.T = num(q[1], 0, f.spec * 3, f.spec); f.state = ['stretched', 'snapped'].includes(q[2]) ? q[2] : 'sound'; } if (f.out) { f.T = f.over = 0; f.turns = f.free; if (!f.self) { this.root.add(f.node); f.node.position.copy(f.spot.p); f.node.quaternion.copy(f.spot.q); } } else { f.over = Math.min(SNAP, f.T / (f.spec / 0.25)); f.turns = f.T > 0 || f.state !== 'sound' ? 0 : 1; this.poseBolt(f); } }
    this.recall?.(d); s.seized = ['rod', 'bearings', 'piston'].includes(d.seized) && [...this.parts.values()].some((p) => p.broken) ? d.seized : null;
    if (TOOLS.some((t) => t.id === d.tool)) this.tool = d.tool; this.guides = d.guides !== false; this.rate = num(d.rate, 0.01, 1, 1); s.heatRate = d.heat === 10 ? 10 : 1;
    this.explode = this.explodeNow = num(v[0], 0, 1, 0); this.cutAxis = ['x', 'y', 'z'].includes(v[3]) ? v[3] : 'z'; const c = obj(v[4]); for (const k of ['x', 'y', 'z']) this.cutPos[k] = num(c[k], ...this.def.cutBox[k], this.def.cutBox.at[k]); this.cutFlip = v[5] === true; this.gasOn = v[7] !== false;
    for (const p of this.parts.values()) { if (p.attached) this.home(p, p.group.position); this.wearLoose(p); } this.bolts.forEach((f) => this.poseBolt(f)); this.mode({ xray: v[1] === true, on: v[2] === true, moving: v[6] === true }); this.refit();
  }
}
