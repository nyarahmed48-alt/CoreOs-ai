// The sandbox as a simulation: what stands where, which shafts are coupled, which terminals are joined, and what
// happens next. Coupled shafts turn as one train that keeps its momentum. Joined terminals become circuits solved
// together, so load on a wire is felt by the engine at the other end. No three.js, so it runs in tests.
import { Circuit, Resistor, GND } from '../electric/circuit.js';
import { KINDS, params, termsOf, portsOf, sizeOf, massOf, titleOf } from './kinds.js';
import { FUELS } from './spec.js';
const { PI, abs, ceil, cos, hypot, max, min, round, sign, sin, sqrt } = Math, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const GAUGES = [{ mm: 0.5, max: 9, r: 0.0028 }, { mm: 1.5, max: 18, r: 0.0034 }, { mm: 2.5, max: 26, r: 0.0040 }, { mm: 6, max: 45, r: 0.0050 }, { mm: 16, max: 85, r: 0.0066 }, { mm: 35, max: 140, r: 0.0084 }, { mm: 95, max: 260, r: 0.0115 }];
export const ENV = { g: { label: 'Gravity', unit: 'm/s²', min: 0, max: 25, step: 0.1, def: 9.8 }, mu: { label: 'Friction', unit: 'x normal', min: 0, max: 3, step: 0.05, def: 1 }, temp: { label: 'Air temperature', unit: '°C', min: -30, max: 60, step: 1, def: 20 }, fuelq: { label: 'Fuel quality', unit: '%', min: 0, max: 100, step: 1, def: 80 }, speed: { label: 'Simulation speed', unit: 'x', min: 0.01, max: 3, step: 0.01, def: 1 } };
export const FLOOR = { x0: -5.55, x1: 5.55, z0: -3.55, z1: 4.1, h: 3.9 };
export const MAX = { objs: 60, wires: 160 };
const ENV0 = { ...Object.fromEntries(Object.entries(ENV).map(([k, e]) => [k, e.def])), damage: true, own: false, lights: true };
const wrap = (a) => { a %= 2 * PI; return a > PI ? a - 2 * PI : a <= -PI ? a + 2 * PI : a; };

// A cable lying on the floor. It warms with its own current, smokes, and at last melts through.
export class Cable extends Resistor {
  constructor(o, w) { super({ T: 293, char: 0, burnt: false, ...o }); this.w = w; }
  get g() { return GAUGES[this.gauge]; } get r() { return max(2e-4, ((0.0172 * this.len) / this.g.mm) * (1 + 0.0039 * (this.T - 293))); }
  law() { this.G = this.burnt ? 1e-9 : 1 / this.r; this.J = 0; }
  after(h) {
    const A = this.g.mm, L = this.len, air = this.w.T, k = L * (0.07 + 0.055 * sqrt(A)), C = L * (5 * A + 3); this.T += ((this.p - k * (this.T - air)) * h * this.w.heat) / C; this.T = clamp(this.T, 200, 1500); this.Irms = (this.Irms || 0) + (this.i * this.i - (this.Irms || 0)) * min(1, h / 0.08); this.Idc = (this.Idc || 0) + (this.i - (this.Idc || 0)) * min(1, h / 0.08);
    if (this.T > 470) this.char = min(1, this.char + ((this.T - 470) / 300) * h * 4); if (!this.w.env.damage) { this.T = min(this.T, 420); return; } if (this.T > 1300 && !this.burnt) { this.burnt = true; this.w.changed = true; this.w.bang(this); this.w.onEvent(`A ${A} mm² cable melted through. It was carrying far more than ${this.g.max} A.`, this); }
  }
  get amps() { return sqrt(this.Irms || 0); } get smoke() { return clamp((this.T - 393) / 120, 0, 1) * (1 - 0.6 * this.char); } get over() { return this.amps > this.g.max * 1.05; }
}

export class World {
  constructor() { this.objs = new Map(); this.shafts = []; this.wires = []; this.env = { ...ENV0 }; this.heat = 8; this.runId = 0; this.runs = []; this.runTick = 0; this.next = 1; this.fx = []; this.log = []; this.t = 0; this.stale = true; this.circuits = []; this.past = []; this.future = []; this.onEvent = this.onEvent.bind(this); this.version = 0; this.bright = 1; }
  // --- what the objects ask about the world ---
  get T() { return this.env.temp + 273; }
  get energy() { return 0.82 + 0.18 * (this.env.fuelq / 80); }
  get foul() { const q = this.env.fuelq; return q < 25 ? 0.3 + ((25 - q) / 25) * 0.35 : 0; }
  get fuelOk() { return true; }
  octane(fuel) { const o = FUELS[fuel].octane; return o ? o[0] + ((o[1] - o[0]) * this.env.fuelq) / 100 : 95; }
  get(id) { return this.objs.get(id); }
  smoke(o, amt) { this.fx.push({ k: 'smoke', o, amt: min(1.2, amt) }); if (this.fx.length > 60) this.fx.shift(); }
  bang(o) { this.fx.push({ k: 'bang', o }); } click(o) { this.fx.push({ k: 'click', o }); }
  onEvent(text, o) { const l = this.log[0]; if (l && l.text === text && this.t - l.t < 3) return; this.log.unshift({ text, t: this.t, id: o?.id }); this.log.length = min(this.log.length, 30); this.tell?.(text, o); }
  brightAt(o) { let x = 15 + 520 * this.bright; for (const q of this.objs.values()) { const l = q.m.light; if (l && q !== o) { const d = hypot(q.x - o.x, q.z - o.z) + 0.5; x += (l * (q.p.watts || 1) * 2.2) / (d * d); } } return x; }

  // --- objects ---
  make(kind, d = {}) { const o = { id: d.id || this.next++, kind, x: 0, z: 0, y: 0, ry: 0, vx: 0, vy: 0, vz: 0, tilt: 0, p: params(kind, d.p) }; this.next = max(this.next, o.id + 1); for (const k of ['x', 'z', 'y', 'ry']) if (typeof d[k] === 'number' && isFinite(d[k])) o[k] = d[k]; o.x = clamp(o.x, FLOOR.x0, FLOOR.x1); o.z = clamp(o.z, FLOOR.z0, FLOOR.z1); o.y = clamp(o.y, 0, 3.4); o.name = titleOf(o); o.m = new KINDS[kind].M(o, this); if (d.m && typeof d.m === 'object') o.m.recall(d.m); o.m.set(); o.m.sense?.(); return o; }
  put(o) { this.objs.set(o.id, o); this.touch(); return o; }
  touch() { this.stale = true; this.changed = true; this.version++; }
  spawn(kind, d = {}) { if (!KINDS[kind] || this.objs.size >= MAX.objs) return null; const o = this.make(kind, d); if (d.x === undefined) { const s = this.space(o, d.near); if (!s) return null; o.x = s[0]; o.z = s[1]; } return this.put(o); }
  remove(id) { const o = this.objs.get(id); if (!o) return; this.objs.delete(id); this.shafts = this.shafts.filter((s) => s.a[0] !== id && s.b[0] !== id); for (const w of this.wires.filter((w) => w.a[0] === id || w.b[0] === id)) this.unwire(w); this.touch(); }
  clear() { for (const id of [...this.objs.keys()]) this.remove(id); }
  // Change one setting. Settings that change how a thing is built make a new one in its place, still wired and coupled.
  set(id, key, v) {
    const o = this.objs.get(id); if (!o) return; const q = KINDS[o.kind].params.find((k) => k.key === key), build = key === 'build' || q?.build; o.p = params(o.kind, { ...o.p, [key]: v });
    if (build) { const w = (o.m.bodies[0] || {}).w || 0; o.dims = null; o.m = new KINDS[o.kind].M(o, this); o.m.set(); o.m.sense?.(); if (o.kind !== 'engine' && o.m.bodies[0]) o.m.bodies[0].w = w; const T = termsOf(o); for (const c of this.wires.filter((c) => (c.a[0] === id && !T[c.a[1]]) || (c.b[0] === id && !T[c.b[1]]))) { const flip = { L: '+', N: '-', '+': 'L', '-': 'N' }; let ok = true; for (const e of [c.a, c.b]) if (e[0] === id && !T[e[1]]) { if (T[flip[e[1]]]) e[1] = flip[e[1]]; else ok = false; } if (!ok) this.unwire(c); } o.made = (o.made || 0) + 1; this.touch(); this.settleTrain(o); } else o.m.set(); o.name = titleOf(o); this.changed = true;
  }
  fix(o) { o.m.fix(); this.stale = true; this.changed = true; }

  // --- where things stand ---
  corners(o, x = o.x, z = o.z, ry = o.ry, pad = 0) { const s = sizeOf(o), c = cos(ry), n = sin(ry), zc = s.z || 0, W = s.w / 2 + pad, D = s.d / 2 + pad; return [[-W, zc - D], [W, zc - D], [W, zc + D], [-W, zc + D]].map(([u, v]) => [x + u * c + v * n, z - u * n + v * c]); }
  static hit(A, B) { for (const P of [A, B]) for (let i = 0; i < 2; i++) { const nx = -(P[i + 1][1] - P[i][1]), nz = P[i + 1][0] - P[i][0], a = A.map((p) => p[0] * nx + p[1] * nz), b = B.map((p) => p[0] * nx + p[1] * nz); if (max(...a) <= min(...b) + 1e-6 || max(...b) <= min(...a) + 1e-6) return false; } return true; }
  inside(C) { return C.every(([x, z]) => x >= FLOOR.x0 && x <= FLOOR.x1 && z >= FLOOR.z0 && z <= FLOOR.z1); }
  // Is there room for a machine here? Small things may stand on top of others, so they only care about the walls.
  free(o, x, z, ry, skip = new Set([o.id])) { const C = this.corners(o, x, z, ry); if (!this.inside(C)) return false; if (KINDS[o.kind].small) return true; for (const q of this.objs.values()) if (!skip.has(q.id) && KINDS[q.kind].big && World.hit(C, this.corners(q))) return false; return true; }
  space(o, near = [0, 0.6]) { const s = sizeOf(o), small = KINDS[o.kind].small; let best = null, bd = 1e9; for (let x = -5.3; x <= 5.31; x += 0.25) for (let z = -3.3; z <= 3.9; z += 0.25) { const d = hypot(x - near[0], z - near[1]); if (d >= bd || !this.free(o, x, z, o.ry)) continue; if (small && [...this.objs.values()].some((q) => World.hit(this.corners(o, x, z, o.ry, 0.05), this.corners(q)))) continue; best = [x, z]; bd = d; } void s; return best; }
  // Height of whatever is under a small thing
  under(o, x = o.x, z = o.z, from = 9) { let y = 0; const C = this.corners(o, x, z, o.ry); for (const q of this.objs.values()) if (q !== o && KINDS[q.kind].top) { const s = sizeOf(q), t = q.y + s.h; if (t <= from + 0.03 && t > y && this.over(C, q)) y = t; } return y; }
  over(C, q) { const s = sizeOf(q), c = cos(q.ry), n = sin(q.ry), mx = C.reduce((a, p) => a + p[0], 0) / 4 - q.x, mz = C.reduce((a, p) => a + p[1], 0) / 4 - q.z; return abs(mx * c - mz * n) < s.w / 2 && abs(mx * n + mz * c) < s.d / 2; }
  // Things joined by shafts move together
  train(id) { const seen = new Set([id]), q = [id]; while (q.length) { const a = q.pop(); for (const s of this.shafts) for (const [m, n] of [[s.a, s.b], [s.b, s.a]]) if (m[0] === a && !seen.has(n[0])) { seen.add(n[0]); q.push(n[0]); } } return [...seen]; }
  moveTrain(id, dx, dz) { const T = this.train(id), set = new Set(T); for (const t of T) { const o = this.objs.get(t); if (!this.free(o, o.x + dx, o.z + dz, o.ry, set)) return false; } for (const t of T) { const o = this.objs.get(t); this.carry(o, dx, dz, set); } this.changed = true; this.version++; return true; }
  carry(o, dx, dz, skip) { const riders = KINDS[o.kind].top ? this.riders(o) : []; o.x += dx; o.z += dz; for (const r of riders) if (!skip.has(r.id)) { skip.add(r.id); r.x = clamp(r.x + dx, FLOOR.x0, FLOOR.x1); r.z = clamp(r.z + dz, FLOOR.z0, FLOOR.z1); } }
  riders(o) { const t = o.y + sizeOf(o).h; return [...this.objs.values()].filter((q) => q !== o && KINDS[q.kind].small && abs(q.y - t) < 0.02 && this.over(this.corners(q), o)); }
  turnTrain(id, a) { const T = this.train(id), set = new Set(T), O = this.objs.get(id), c = cos(a), s = sin(a), to = T.map((t) => { const o = this.objs.get(t), u = o.x - O.x, v = o.z - O.z; return [o, O.x + u * c + v * s, O.z - u * s + v * c, wrap(o.ry + a)]; }); if (!to.every(([o, x, z, r]) => this.free(o, x, z, r, set))) return false; for (const [o, x, z, r] of to) { o.x = x; o.z = z; o.ry = r; } this.changed = true; this.version++; return true; }
  // After a machine has been rebuilt its shaft ends may have moved: push the rest of the train along to meet them
  settleTrain(o) { const done = new Set([o.id]), q = [o]; while (q.length) { const a = q.pop(); for (const s of this.shafts) for (const [m, n] of [[s.a, s.b], [s.b, s.a]]) if (m[0] === a.id && !done.has(n[0])) { const b = this.objs.get(n[0]), t = this.meet(a, m[1], b, n[1]); b.x = clamp(t.x, FLOOR.x0, FLOOR.x1); b.z = clamp(t.z, FLOOR.z0, FLOOR.z1); b.ry = t.ry; done.add(b.id); q.push(b); } } }

  // --- shafts ---
  port(o, i) { const p = portsOf(o)[i], c = cos(o.ry), s = sin(o.ry); return { x: o.x + p.z * s, z: o.z + p.z * c, dx: p.dir * s, dz: p.dir * c, p }; }
  taken(id, i) { return this.shafts.some((s) => (s.a[0] === id && s.a[1] === i) || (s.b[0] === id && s.b[1] === i)); }
  // Where b has to stand for its shaft end to meet a's
  meet(a, i, b, j) { const P = this.port(a, i), q = portsOf(b)[j], ry = wrap(a.ry + (P.p.dir === q.dir ? PI : 0)); return { x: P.x - q.z * sin(ry), z: P.z - q.z * cos(ry), ry }; }
  canCouple(a, i, b, j) { if (a === b || this.taken(a.id, i) || this.taken(b.id, j) || this.train(a.id).includes(b.id)) return false; return true; }
  // The nearest shaft end this machine could join from where it is
  snap(o, reach = 0.45) { let best = null, bd = reach; const T = new Set(this.train(o.id)); portsOf(o).forEach((p, j) => { if (this.taken(o.id, j)) return; const P = this.port(o, j); for (const q of this.objs.values()) if (!T.has(q.id)) portsOf(q).forEach((_, i) => { if (this.taken(q.id, i)) return; const Q = this.port(q, i), d = hypot(P.x - Q.x, P.z - Q.z); if (d < bd && this.canCouple(q, i, o, j)) { bd = d; best = { a: q, i, b: o, j }; } }); }); return best; }
  couple(aId, i, bId, j) { const a = this.objs.get(aId), b = this.objs.get(bId); if (!a || !b || !portsOf(a)[i] || !portsOf(b)[j] || !this.canCouple(a, i, b, j)) return 'Those shafts cannot be joined.'; 
    // Lay the second train out against the first, then find the nearest place and turn where all of it fits
    const t = this.meet(a, i, b, j), A = this.train(aId), T = this.train(bId), skip = new Set([...T, ...A]), da = wrap(t.ry - b.ry), c = cos(da), s = sin(da), to = [...A.map((id) => { const o = this.objs.get(id); return [o, o.x, o.z, o.ry]; }), ...T.map((id) => { const o = this.objs.get(id), u = o.x - b.x, v = o.z - b.z; return [o, t.x + u * c + v * s, t.z - u * s + v * c, wrap(o.ry + da)]; })];
    for (const q of to.slice(A.length)) for (const p of to.slice(0, A.length)) if (World.hit(this.corners(...q, -0.03), this.corners(...p, -0.03))) return 'Those two would stand inside each other.';
    const spots = [[0, 0, 0]]; for (let k = 0; k < 4; k++) for (let x = -10; x <= 10; x += 0.4) for (let z = -7; z <= 7; z += 0.4) spots.push([x, z, k]); spots.sort((p, q) => hypot(p[0], p[1]) + p[2] * 0.01 + (p[2] ? 0.8 : 0) - hypot(q[0], q[1]) - q[2] * 0.01 - (q[2] ? 0.8 : 0)); let fit = null;
    for (const [x, z, k] of spots) { const e = [1, 0, -1, 0][k], n = [0, 1, 0, -1][k], P = to.map(([o, X, Z, r]) => { const u = X - a.x, v = Z - a.z; return [o, a.x + x + u * e + v * n, a.z + z - u * n + v * e, wrap(r + (k * PI) / 2)]; }); if (P.every((q) => this.free(...q, skip))) { fit = P; break; } }
    if (!fit) return 'There is no room for all of that in one line. Move or delete something first.'; for (const [o, x, z, r] of fit) { this.carry(o, x - o.x, z - o.z, new Set(skip)); o.x = x; o.z = z; o.ry = r; } this.shafts.push({ a: [aId, i], b: [bId, j] }); this.touch(); return null; }
  uncouple(id) { const n = this.shafts.length; this.shafts = this.shafts.filter((s) => s.a[0] !== id && s.b[0] !== id); if (this.shafts.length !== n) this.touch(); return n - this.shafts.length; }

  // --- cables ---
  termPos(id, t) { const o = this.objs.get(id), q = termsOf(o)[t], c = cos(o.ry), s = sin(o.ry), [u, y, v] = q.p; return [o.x + u * c + v * s, o.y + y, o.z - u * s + v * c]; }
  wire(a, b, gauge = 2, color = 0) { if (a[0] === b[0] && a[1] === b[1]) return null; if (this.wires.length >= MAX.wires) return null; for (const [id, t] of [a, b]) { const o = this.objs.get(id); if (!o || !Object.hasOwn(termsOf(o), t)) return null; } if (this.wires.some((w) => (this.same(w.a, a) && this.same(w.b, b)) || (this.same(w.a, b) && this.same(w.b, a)))) return null; const w = new Cable({ gauge, color, T: this.T }, this); w.id = this.wireN = (this.wireN || 0) + 1; w.a = [...a]; w.b = [...b]; this.reach(w); this.wires.push(w); this.touch(); return w; }
  same(a, b) { return a[0] === b[0] && a[1] === b[1]; }
  reach(w) { const a = this.termPos(...w.a), b = this.termPos(...w.b); w.len = hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 1.15 + 0.25; }
  unwire(w) { const i = this.wires.indexOf(w); if (i >= 0) { this.wires.splice(i, 1); this.touch(); } }
  // The thickness that suits what stands at both ends
  suit(a, b) { const amps = (id) => { const o = this.objs.get(id), p = o.p; switch (o.kind) { case 'alternator': return (p.kva * 1000) / (p.out === 'ac' ? 230 : p.out === 'dc12' ? 14 : 56); case 'motor': return (p.kw * 1700) / (p.sup === 'ac' ? 230 : p.sup === 'dc12' ? 12 : 48); case 'heater': case 'lamp': return p.watts / p.volts; case 'board': return 45; case 'mains': case 'breaker': case 'fuse': return p.amps; case 'battery': return p.ah * 1.2; case 'supply': return p.amps; case 'tool': return 20; case 'relay': case 'thermostat': case 'lightswitch': case 'siren': case 'led': return 5; default: return null; } }, l = [amps(a[0]), amps(b[0])].filter((v) => v !== null), I = l.length ? min(...l) : 15, i = GAUGES.findIndex((g) => g.max >= I); return i < 0 ? GAUGES.length - 1 : i; }

  // --- working out what is joined to what ---
  wireUp() {
    this.stale = false; const near = new Map(), join = (a, b) => { (near.get(a) || near.set(a, []).get(a)).push(b); (near.get(b) || near.set(b, []).get(b)).push(a); }, full = (id, n) => (n[0] === '@' ? `${id}.${n.slice(1)}` : `${id}:${n}`); for (const w of this.wires) join(w.a[0], w.b[0]);
    const old = new Map(); for (const c of this.circuits) for (const [k, i] of c.names) if (c.V[i]) old.set(k, c.V[i]); const seen = new Set(); this.circuits = [];
    for (const o of this.objs.values()) {
      if (seen.has(o.id) || (!o.m.parts.length)) continue; const c = new Circuit(), list = [], q = [o.id]; seen.add(o.id); while (q.length) { const id = q.pop(); list.push(this.objs.get(id)); for (const n of near.get(id) || []) if (!seen.has(n)) { seen.add(n); q.push(n); } }
      const ids = new Set(list.map((x) => x.id)); c.list = list; for (const x of list) for (const p of x.m.parts) { p.a0 ??= p.a; p.b0 ??= p.b; p.a = full(x.id, p.a0); p.b = full(x.id, p.b0); c.add(p); } c.wires = this.wires.filter((w) => ids.has(w.a[0])); for (const w of c.wires) { this.reach(w); const [a, b] = [w.a, w.b]; const e = w.ends || (w.ends = { a, b }); void e; }
      // Cables keep their own ends as [object, terminal]; the solver wants node names, so it gets a thin stand-in
      for (const w of c.wires) c.add({ a: `${w.a[0]}.${w.a[1]}`, b: `${w.b[0]}.${w.b[1]}`, get G() { return w.G; }, get J() { return 0; }, get v() { return w.v; }, set v(x) { w.v = x; }, get i() { return w.i; }, set i(x) { w.i = x; }, law: () => w.law(), after: (h) => w.after(h) });
      this.ground(c); c.wire(); for (const [k, i] of c.names) c.V[i] = old.get(k) || 0; c.fast = list.some((x) => x.kind === 'mains' || (x.kind === 'alternator' && x.p.out === 'ac')); this.circuits.push(c);
    }
  }
  // Voltages are only ever differences, so one point of each separate circuit is called zero
  ground(c) { const up = new Map(), find = (a) => { while (up.has(a) && up.get(a) !== a) a = up.get(a); return a; }; for (const p of c.parts) { for (const k of [p.a, p.b]) if (!up.has(k)) up.set(k, k); up.set(find(p.a), find(p.b)); } const zero = new Map(); for (const k of up.keys()) { const r = find(k); if (!zero.has(r) || /\.(N|-)$/.test(k)) zero.set(r, k); } const Z = new Set(zero.values()); for (const p of c.parts) { if (Z.has(p.a)) p.a = GND; if (Z.has(p.b)) p.b = GND; } c.zero = Z; }
  // Trains of coupled shafts, with how fast each part turns compared with the first one
  gearUp() {
    const B = [], idx = new Map(), links = []; for (const o of this.objs.values()) o.m.bodies.forEach((b, i) => { idx.set(b, B.length); B.push({ b, o, i }); }); for (const s of this.shafts) { const a = this.objs.get(s.a[0]), b = this.objs.get(s.b[0]), pa = portsOf(a)[s.a[1]], pb = portsOf(b)[s.b[1]], ba = a.m.bodies[pa.body], bb = b.m.bodies[pb.body]; if (!ba || !bb || ba.open?.() || bb.open?.()) continue; links.push([ba, bb, -pa.dir * pb.dir]); }
    this.slips = []; for (const o of this.objs.values()) for (const l of o.m.links || []) if (l.closed()) { const r = 1 / l.ratio(), d = l.a.w * r - l.b.w; if (l.lock && abs(d) < 3) links.push([l.a, l.b, r, l]); else if (abs(d) < 0.8) { l.lock = true; links.push([l.a, l.b, r, l]); } else { l.lock = false; this.slips.push(l); } } else { l.lock = false; l.t = 0; l.Ta = 0; }
    const near = new Map(); for (const [a, b, r, l] of links) { (near.get(a) || near.set(a, []).get(a)).push([b, r, l]); (near.get(b) || near.set(b, []).get(b)).push([a, 1 / r, l]); }
    const seen = new Set(); this.trains = []; for (const { b } of B) { if (seen.has(b)) continue; const g = [], q = [[b, 1, -1, null]]; seen.add(b); while (q.length) { const [x, r, from, l] = q.shift(); const me = g.length; g.push({ b: x, r, from, l }); for (const [n, k, L] of near.get(x) || []) if (!seen.has(n)) { seen.add(n); q.push([n, r * k, me, L]); } } this.trains.push(g); }
  }
  ratioTo(a, b) { this.gearUp(); for (const g of this.trains) { const x = g.find((q) => q.b === a.m.bodies[0]), y = g.find((q) => q.b === b.m.bodies[0]); if (x && y) return abs(y.r / x.r); } return 1; }
  massOf(o) { const b = o.m.bodies[0]; for (const g of this.trains || []) { const me = g.find((q) => q.b === b); if (me) return g.reduce((s, q) => s + q.b.J * q.r * q.r, 0) / (me.r * me.r); } return b.J; }

  // --- time ---
  step(dt) {
    const E = this.env; dt *= E.speed; this.t += dt; if (this.stale) this.wireUp(); this.gearUp(); const list = [...this.objs.values()], n = max(1, ceil(dt / 3.4e-4)), h = dt / n, eng = list.filter((o) => o.kind === 'engine').map((o) => o.m), mu = E.mu; for (const o of list) o.m.slow(dt); if (this.stale) this.wireUp();
    for (const c of this.circuits) { c.busy = c.list.some((o) => o.m.live) || c.list.some((o) => o.kind === 'capacitor' && abs(o.m.main.v) > 1e-3); if (!c.busy && c.was) { for (const p of c.parts) { p.i = 0; p.v = 0; } } c.quiet = !c.busy; c.was = c.busy; c.every = c.fast ? 1 : 4; }
    for (let k = 0; k < n; k++) {
      for (const m of eng) m.pre(h), m.turn(h);
      for (const c of this.circuits) { if (c.busy) { if (k % c.every) continue; const H = c.every === 1 ? h : h * min(c.every, n - k); for (const o of c.list) if (o.kind !== 'engine') o.m.pre(H); c.step(H); for (const o of c.list) o.m.post(H); if (this.stale) break; } else if (k === 0) for (const o of c.list) { o.m.pre(dt); if (o.kind === 'alternator' || o.kind === 'motor' || o.kind === 'supply') { o.m.post(dt); o.m.bodies[0] && (o.m.bodies[0].pull = 0); } else o.m.post(dt); for (const p of o.m.parts) if (p.after && !(p.after === undefined) && (p.T !== undefined || p.heat !== undefined)) p.after(dt); o.m.idle?.(dt); } }
      if (this.stale) this.wireUp(); for (const o of list) if (!o.m.parts.length && o.kind !== 'engine') o.m.pre(h);
      this.spin(h, mu);
    }
    for (const c of this.circuits) if (c.quiet) for (const w of c.wires) { w.i = 0; w.v = 0; w.G = w.burnt ? 0 : 1; w.after(dt); }
    for (const m of eng) m.tick(dt); this.fall(dt); const B = list.filter((o) => o.kind === 'board'); this.bright = !E.lights ? 0 : E.own ? B.reduce((a, o) => max(a, o.m.bright), 0) : 1; const want = E.own ? B.reduce((a, o) => max(a, o.m.warm || 0), 0) : 0; this.warmth = want; if (E.warm !== undefined) delete E.warm;
  }
  spin(h, mu) {
    for (const l of this.slips) { l.t = (l.t || 0) + h; const r = 1 / l.ratio(), d = l.a.w * r - l.b.w, C = min(4000, 60 + 900 * l.t * l.t), M = 1 / (r * r / l.a.J + 1 / l.b.J), P = clamp(d * M, -C * h, C * h); l.a.w -= (P * r) / l.a.J; l.b.w += P / l.b.J; l.Ta = (l.Ta || 0) + ((P * r) / h - (l.Ta || 0)) * min(1, h / 0.1); if (abs(l.a.w * r - l.b.w) < 0.5) { l.lock = true; this.gearNow = true; } }
    if (this.gearNow) { this.gearNow = false; this.gearUp(); }
    for (const g of this.trains) {
      let P = 0, J = 0; for (const q of g) { const b = q.b, w = b.w; q.w0 = w; if (!b.eng) { let v = w - ((b.pull || 0) / b.J) * h; if (b.pull && !b.motor && w * v < 0 && abs(w) < 2 && w * b.pull > 0) v = 0; const d = (b.drag ? b.drag() * (b.drag.air ? 1 : mu) : 0) / b.J * h; q.v = abs(v) <= d ? 0 : v - sign(v) * d; } else q.v = w; P += b.J * q.r * q.v; J += b.J * q.r * q.r; }
      const W = P / J; if (g.length === 1) { g[0].b.w = g[0].v; if (!g[0].b.eng) g[0].b.th = (g[0].b.th + g[0].v * h) % (2 * PI); continue; }
      const stuck = g.some((q) => q.b.eng?.seized); for (const q of g) { const w = stuck ? 0 : W * q.r; q.imp = q.b.J * (w - q.v) * q.r; q.b.w = w; if (!q.b.eng) q.b.th = (q.b.th + w * h) % (2 * PI); }
      for (let i = g.length - 1; i > 0; i--) { const q = g[i], p = g[q.from]; if (q.l) { const Ta = q.imp / h / (g[i].b === q.l.b ? p.r : q.r); q.l.Ta = (q.l.Ta || 0) + (Ta * (g[i].b === q.l.b ? 1 : -1) - (q.l.Ta || 0)) * min(1, h / 0.1); } p.imp += q.imp; q.imp = 0; } g[0].imp = 0;
    }
  }
  // Loose things under gravity: they fall, bounce, slide, roll and pile up
  fall(dt) {
    const E = this.env; for (const o of this.objs.values()) {
      const K = KINDS[o.kind]; if (!K.small || o.held) continue; const s = sizeOf(o), rest = this.under(o, o.x, o.z, o.y + 0.02), ball = K.round, B = (ball ? (o.p.type === 'steel' ? 0.45 : 0.78) : K.bounce ?? 0.1), air = o.y > rest + 1e-4;
      if (!air && !o.vx && !o.vz && o.vy <= 0) { if (rest > o.y) o.y = rest; continue; } const n = max(1, ceil(dt / 0.004)), h = dt / n;
      for (let i = 0; i < n; i++) {
        o.vy -= E.g * h; let y = o.y + o.vy * h, x = o.x + o.vx * h, z = o.z + o.vz * h; const f = this.under(o, x, z, o.y + 0.02);
        if (y <= f) { y = f; if (o.vy < 0) { const v = -o.vy * B; if (v > 0.12 + E.g * h * 1.5) { this.fx.push({ k: 'thud', o, v: -o.vy }); o.vy = v; } else o.vy = 0; } const sp = hypot(o.vx, o.vz), dv = (K.grip ?? 0.6) * E.mu * E.g * h, k = sp <= dv ? 0 : 1 - dv / sp; o.vx *= k; o.vz *= k; }
        if (y + s.h > FLOOR.h) { y = FLOOR.h - s.h; o.vy = -abs(o.vy) * B; } const C = this.corners(o, x, z, o.ry); for (const [px, pz] of C) { if (px < FLOOR.x0) { x += FLOOR.x0 - px; o.vx = abs(o.vx) * B; } if (px > FLOOR.x1) { x -= px - FLOOR.x1; o.vx = -abs(o.vx) * B; } if (pz < FLOOR.z0) { z += FLOOR.z0 - pz; o.vz = abs(o.vz) * B; } if (pz > FLOOR.z1) { z -= pz - FLOOR.z1; o.vz = -abs(o.vz) * B; } }
        for (const q of this.objs.values()) { if (q === o) continue; const t = sizeOf(q), top = q.y + t.h; if (y >= top - 0.03 || y + s.h <= q.y) continue; if (hypot(q.x - x, q.z - z) > 3) continue; const D = this.push(o, x, z, q); if (!D) continue; const [nx, nz, deep] = D, move = KINDS[q.kind].small && !q.held, ma = massOf(o), mb = move ? massOf(q) : 1e9, vn = (o.vx - (move ? q.vx : 0)) * nx + (o.vz - (move ? q.vz : 0)) * nz; x += nx * deep; z += nz * deep; if (vn < 0) { const J = (-(1 + min(B, KINDS[q.kind].round ? 0.7 : (KINDS[q.kind].bounce ?? 0.1) + 0.2)) * vn) / (1 / ma + 1 / mb); o.vx += (J / ma) * nx; o.vz += (J / ma) * nz; if (move) { q.vx -= (J / mb) * nx; q.vz -= (J / mb) * nz; } } }
        if (ball) { const r = s.w / 2; o.rx = (o.rx || 0) + ((z - o.z) / r); o.rz = (o.rz || 0) - ((x - o.x) / r); } o.x = clamp(x, FLOOR.x0, FLOOR.x1); o.z = clamp(z, FLOOR.z0, FLOOR.z1); o.y = y;
      }
      this.moving = true; if (abs(o.vx) + abs(o.vz) < 1e-3) o.vx = o.vz = 0;
    }
  }
  // Direction and depth to push o out of q, from above
  push(o, x, z, q) { const A = this.corners(o, x, z, o.ry), B = this.corners(q); if (KINDS[o.kind].round && KINDS[q.kind].round) { const r = (sizeOf(o).w + sizeOf(q).w) / 2, dx = x - q.x, dz = z - q.z, d = hypot(dx, dz) || 1e-6; return d < r ? [dx / d, dz / d, r - d] : null; } let best = null; for (const P of [A, B]) for (let i = 0; i < 2; i++) { const ex = P[i + 1][0] - P[i][0], ez = P[i + 1][1] - P[i][1], L = hypot(ex, ez), nx = -ez / L, nz = ex / L, a = A.map((p) => p[0] * nx + p[1] * nz), b = B.map((p) => p[0] * nx + p[1] * nz), d1 = max(...b) - min(...a), d2 = max(...a) - min(...b); if (d1 <= 1e-6 || d2 <= 1e-6) return null; const s = d1 < d2 ? 1 : -1, d = min(d1, d2); if (!best || d < best[2]) best = [nx * s, nz * s, d]; } return best; }
  toss(o, v = [0, 4.2, 0]) { if (!KINDS[o.kind].small) return; o.vx += v[0]; o.vy += v[1]; o.vz += v[2]; o.y += 0.002; this.moving = true; }
  get busy() { return this.moving || this.circuits.some((c) => c.busy) || (this.trains || []).some((g) => g.some((q) => abs(q.b.w) > 1e-3)) || [...this.objs.values()].some((o) => o.m.crank || o.m.run || o.m.sp > 0); }

  endRun(R, why) { if (R.pts.length > 4) { const T = R.pts.reduce((a, p) => (p[1] > a[1] ? p : a)), P = R.pts.reduce((a, p) => (p[2] > a[2] ? p : a)); R.best = { nm: T[1], nmAt: T[0], kw: P[2], kwAt: P[0] }; R.short = !!why; this.runs = [R, ...this.runs.filter((q) => q !== R)].slice(0, 4); } this.run = null; this.runTick++; this.changed = true; }

  // --- saving ---
  state() { const r = (v, k = 1e4) => round(v * k) / k; return { v: 1, env: { ...this.env }, objs: [...this.objs.values()].map((o) => { const q = { id: o.id, kind: o.kind, x: r(o.x), z: r(o.z), ry: r(o.ry), p: o.kind === 'engine' ? { ...o.p, build: { ...o.p.build } } : { ...o.p } }; for (const k in q.p) if (typeof q.p[k] === 'number') q.p[k] = r(q.p[k]); if (o.y > 1e-3) q.y = r(o.y); const m = o.m.mark(); if (Object.keys(m).length) q.m = JSON.parse(JSON.stringify(m)); return q; }), shafts: this.shafts.map((s) => [...s.a, ...s.b]), wires: this.wires.map((w) => [...w.a, ...w.b, w.gauge, w.color, ...(w.burnt ? [1] : [])]) }; }
  setEnv(e) { e = e && typeof e === 'object' ? e : {}; for (const k in ENV) this.env[k] = typeof e[k] === 'number' && isFinite(e[k]) ? clamp(e[k], ENV[k].min, ENV[k].max) : ENV[k].def; this.env.damage = e.damage !== false; this.env.own = e.own === true; this.env.lights = e.lights !== false; this.changed = true; }
  // Loads a build from a save or from imported text. Anything that does not make sense is left out, never trusted.
  load(d) {
    this.clear(); this.next = 1; this.setEnv(d?.env); let lost = 0; for (const q of Array.isArray(d?.objs) ? d.objs.slice(0, MAX.objs) : []) { if (!q || typeof q !== 'object' || !Object.hasOwn(KINDS, q.kind) || !Number.isInteger(q.id) || q.id < 1 || q.id > 1e6 || this.objs.has(q.id)) { lost++; continue; } this.put(this.make(q.kind, q)); }
    this.link(d, () => lost++); this.changed = true; return lost;
  }
  link(d, lost = () => {}) {
    for (const s of Array.isArray(d?.shafts) ? d.shafts : []) { const [a, i, b, j] = Array.isArray(s) ? s : [], A = this.objs.get(a), B = this.objs.get(b); if (A && B && portsOf(A)[i] && portsOf(B)[j] && this.canCouple(A, i, B, j)) this.shafts.push({ a: [a, i], b: [b, j] }); else lost(); }
    for (const w of Array.isArray(d?.wires) ? d.wires : []) { if (!Array.isArray(w)) { lost(); continue; } const [a, s, b, t, g, c, burnt] = w, q = this.wire([a, s], [b, t], Number.isInteger(g) && GAUGES[g] ? g : 2, Number.isInteger(c) && c >= 0 && c < 7 ? c : 0); if (!q) lost(); else if (burnt) { q.burnt = true; q.char = 1; } } this.touch();
  }

  // --- undo and redo. Each entry holds what the build was before and after one action, and only the differences are put back,
  // so an engine that is running keeps running.
  begin(label) { this.open = { label, from: this.state() }; }
  commit() { const o = this.open; this.open = null; if (!o) return false; const to = this.state(); if (JSON.stringify(o.from) === JSON.stringify(to)) return false; this.past.push({ label: o.label, from: o.from, to }); if (this.past.length > 80) this.past.shift(); this.future = []; this.onChange?.(); return true; }
  act(label, fn) { this.begin(label); const r = fn(); this.commit(); return r; }
  undo() { const e = this.past.pop(); if (!e) return null; this.apply(e.to, e.from); this.future.push(e); this.onChange?.(); return e.label; }
  redo() { const e = this.future.pop(); if (!e) return null; this.apply(e.from, e.to); this.past.push(e); this.onChange?.(); return e.label; }
  apply(A, Z) {
    const J = JSON.stringify, a = new Map(A.objs.map((o) => [o.id, o])), z = new Map(Z.objs.map((o) => [o.id, o])); for (const id of a.keys()) if (!z.has(id)) this.remove(id); for (const [id, q] of z) { const o = this.objs.get(id), w = a.get(id); if (!o) { this.put(this.make(q.kind, q)); continue; } if (!w) continue; for (const k of ['x', 'z', 'ry', 'y']) if ((w[k] || 0) !== (q[k] || 0)) { o[k] = q[k] || 0; o.vx = o.vy = o.vz = 0; } for (const k in q.p) if (J(w.p[k]) !== J(q.p[k])) this.set(id, k, q.p[k]); if (J(w.m) !== J(q.m)) { o.m.fix(); o.m.recall(q.m || {}); o.m.set(); o.m.sense?.(); o.made = (o.made || 0) + 1; } }
    for (const k in Z.env) if (A.env[k] !== Z.env[k]) this.env[k] = Z.env[k]; const key = (w) => J(w.slice(0, 4)); if (J(A.shafts) !== J(Z.shafts)) { this.shafts = []; this.link({ shafts: Z.shafts }); }
    const have = new Map(this.wires.map((w) => [key([...w.a, ...w.b]), w])), want = new Set(Z.wires.map(key)); for (const w of A.wires) if (!want.has(key(w)) && have.has(key(w))) this.unwire(have.get(key(w))); for (const w of Z.wires) { const h = have.get(key(w)); if (!h || !this.wires.includes(h)) this.link({ wires: [w] }); else { if (h.gauge !== w[4]) { h.gauge = w[4]; h.burnt = !!w[6]; h.char = 0; h.T = this.T; } h.color = w[5]; if (!w[6] && h.burnt) { h.burnt = false; h.char = 0; h.T = this.T; } } } this.touch();
  }
}

// --- builds as text, for sharing ---
const sum = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
export function encode(state, name = 'Build') { const s = JSON.stringify({ name: String(name).slice(0, 40), ...state }), b = btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); return `TORQUELAB1.${sum(b)}.${b}`; }
export function decode(text) {
  const t = String(text).replace(/\s+/g, ''), m = /TORQUELAB(\d+)\.([a-z0-9]+)\.([A-Za-z0-9_-]+)/.exec(t); if (!m) return { error: 'This is not a Torque Lab build. A build starts with TORQUELAB1.' }; if (m[1] !== '1') return { error: 'This build comes from a newer version of the game.' }; if (t.length > 2e6) return { error: 'This build is too long.' }; if (sum(m[3]) !== m[2]) return { error: 'Part of this build is missing or changed. Copy all of it and try again.' };
  try { const d = JSON.parse(decodeURIComponent(escape(atob(m[3].replace(/-/g, '+').replace(/_/g, '/'))))); if (!d || !Array.isArray(d.objs)) throw 0; return { state: d, name: typeof d.name === 'string' ? d.name.slice(0, 40) : 'Build' }; } catch { return { error: 'This build could not be read.' }; }
}
