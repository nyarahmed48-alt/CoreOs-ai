// Cables on the sandbox floor. Each one leaves its terminal, drops to whatever it stands on, runs round the machines
// in its way and climbs to the other end. Colour, glow and moving beads come from the simulated current and heat.
import * as THREE from 'three';
import { V, PI, pipe } from '../core/geo.js';
import { COLORS } from '../electric/harness.js';
import { GAUGES } from './world.js';
import { KINDS, sizeOf, termsOf } from './kinds.js';
const { sin, cos, min, max, hypot, abs, round } = Math, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), BEADS = 700;

// World direction in which a terminal faces
export const facing = (o, t) => { const [x, y, z] = termsOf(o)[t].dir, c = cos(o.ry), s = sin(o.ry); return V(x * c + z * s, y, -x * s + z * c).normalize(); };
const local = (q, x, z) => { const u = x - q.x, v = z - q.z, c = cos(q.ry), s = sin(q.ry); return [u * c - v * s, u * s + v * c]; };
const world2 = (q, u, v) => { const c = cos(q.ry), s = sin(q.ry); return [q.x + u * c + v * s, q.z - u * s + v * c]; };

export function route(w, cable) {
  const r = GAUGES[cable.gauge].r, ends = [cable.a, cable.b].map(([id, t]) => { const o = w.get(id), p = V(...w.termPos(id, t)), d = facing(o, t); return { o, p, d }; }), S = [...w.objs.values()], seed = (cable.id * 1.618) % 1;
  // What the end's object stands on, and the way from the terminal down to it
  const legs = ends.map((e) => {
    const flat = V(e.d.x, 0, e.d.z); if (flat.length() < 0.2) { const o = e.o; flat.set(sin(o.ry), 0, cos(o.ry)); } flat.normalize(); const base = e.o.y > 0.05 ? S.find((q) => q !== e.o && KINDS[q.kind].top && abs(q.y + sizeOf(q).h - e.o.y) < 0.04 && w.over(w.corners(e.o), q)) : null; return { ...e, flat, base, y: e.o.y };
  }), [A, B] = legs, same = A.base === B.base && abs(A.y - B.y) < 0.03, out = (L, d) => L.p.clone().addScaledVector(L.d, d);
  const path = (L, low) => { const reach = min(0.07 + (L.p.y - L.y) * 0.16, 0.20), pts = [L.p.clone(), out(L, 0.030)], foot = L.p.clone().addScaledVector(L.flat, reach); if (L.d.y > 0.5) pts.push(out(L, 0.045).addScaledVector(L.flat, 0.035)); foot.y = L.y + r; if (low !== undefined && L.base) { // over the edge of the bench
      const q = L.base, s = sizeOf(q), p = foot.clone(); let n = 0; while (n++ < 60) { const [u, v] = local(q, p.x, p.z); if (abs(u) > s.w / 2 + 0.03 || abs(v) > s.d / 2 + 0.03) break; p.addScaledVector(L.flat, 0.04); } if (p.distanceTo(foot) > 0.10) pts.push(foot.clone()); pts.push(V(p.x, L.y + r - 0.004, p.z), V(p.x + L.flat.x * 0.03, L.y * 0.5, p.z + L.flat.z * 0.03)); foot.set(p.x + L.flat.x * 0.07, low, p.z + L.flat.z * 0.07); } pts.push(foot); return { pts, foot }; };
  const low = same ? undefined : r, a = path(A, low), b = path(B, low), P = a.foot, Q = b.foot, L = hypot(P.x - Q.x, P.z - Q.z), N = clamp(round(L / 0.16), 1, 40), nx = -(Q.z - P.z) / (L || 1), nz = (Q.x - P.x) / (L || 1), mid = [];
  for (let i = 1; i < N; i++) { const k = i / N, s = sin(PI * k) * min(0.10, L * 0.06) * (sin(k * PI * (2 + seed * 3) + seed * 6) + (seed - 0.5) * 1.4); mid.push(V(P.x + (Q.x - P.x) * k + nx * s, P.y + (Q.y - P.y) * k, P.z + (Q.z - P.z) * k + nz * s)); }
  // Push the run out from under machines, always to the side the whole run already leans to
  if (mid.length) { const y0 = same ? A.y : 0, block = S.filter((q) => q.kind !== 'bench' && q !== A.base && q !== B.base && abs(q.y - y0) < 0.05); for (const q of block) { const s = sizeOf(q), zc = s.z || 0, W = s.w / 2 + 0.035 + r, D = s.d / 2 + 0.035 + r, hit = mid.filter((p) => { const [u, v] = local(q, p.x, p.z); return abs(u) < W && abs(v - zc) < D; }); if (!hit.length) continue; let best = null; const loc = hit.map((p) => { const [u, v] = local(q, p.x, p.z); return [u, v - zc]; }); for (const [ax, s2] of [[0, 1], [0, -1], [1, 1], [1, -1]]) { const lim = ax ? D : W, cost = max(...loc.map((l) => lim - s2 * l[ax])), to = loc.map((l) => (ax ? [l[0], s2 * lim] : [s2 * lim, l[1]])); if (best && cost >= best.cost) continue; if (to.every(([u, v]) => { const [x, z] = world2(q, u, v + zc); return x > -5.7 && x < 5.7 && z > -3.8 && z < 4.3; })) best = { cost, to }; } if (best) hit.forEach((p, i) => { const [x, z] = world2(q, best.to[i][0], best.to[i][1] + zc); p.x = x; p.z = z; }); }
    const all = [P, ...mid, Q]; for (let k = 0; k < 3; k++) for (let i = 1; i < all.length - 1; i++) { all[i].x += ((all[i - 1].x + all[i + 1].x) / 2 - all[i].x) * 0.45; all[i].z += ((all[i - 1].z + all[i + 1].z) / 2 - all[i].z) * 0.45; } }
  return [...a.pts, ...mid, ...b.pts.reverse()];
}

export class Cables {
  constructor(sand) {
    this.s = sand; this.map = new Map(); this.flow = true; this.t = 0; this.group = new THREE.Group(); sand.root.add(this.group); this.beads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffd23d, name: 'glass' }), BEADS); this.beads.count = 0; this.beads.frustumCulled = false; this.beads.raycast = () => {}; this.beads.userData.noPick = true; this.group.add(this.beads); this.m = new THREE.Matrix4();
    this.loose = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: 0x1f3d99, roughness: 0.45 })); this.loose.visible = false; this.loose.raycast = () => {}; this.loose.userData.noPick = true; this.group.add(this.loose);
  }
  key(w) { const W = this.s.world, a = W.get(w.a[0]), b = W.get(w.b[0]), f = (o) => [o.x, o.y, o.z, o.ry].map((v) => round(v * 400)).join(); return `${f(a)}|${f(b)}|${w.gauge}|${w.burnt}|${this.round}`; }
  // Every cable looks for its way again once things have been put down
  relay() { this.round = (this.round || 0) + 1; }
  draw(w) {
    let c = this.map.get(w); if (!c) { const mat = new THREE.MeshStandardMaterial({ roughness: 0.48, emissive: 0xff4408, emissiveIntensity: 0 }), g = new THREE.Group(); this.group.add(g); c = { g, mat, w, ph: 0 }; this.map.set(w, c); this.s.addCable(w, g); }
    for (const m of c.g.children) m.geometry.dispose(); c.g.clear(); const pts = route(this.s.world, w), r = GAUGES[w.gauge].r, curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), n = clamp(pts.length * 5, 30, 150), put = (geo) => { const m = new THREE.Mesh(geo, c.mat); m.castShadow = m.receiveShadow = true; c.g.add(m); };
    if (!w.burnt) put(new THREE.TubeGeometry(curve, n, r, 9)); else for (const [a, b] of [[0, 0.485], [0.515, 1]]) { const q = []; for (let i = 0; i <= 24; i++) q.push(curve.getPointAt(a + ((b - a) * i) / 24)); put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(q), n >> 1, r, 9)); }
    c.pts = curve.getSpacedPoints(clamp(round(curve.getLength() / 0.03), 8, 400)); c.len = curve.getLength(); c.mid = c.pts[c.pts.length >> 1]; c.look = null; if (this.s.app.hi.group === c.g) { this.s.app.hi.group = null; this.s.app.hi.set(c.g); }
  }
  // A cable still in the hand
  hang(a, b, color) { if (!a) { if (!this.loose.visible) return; this.loose.visible = false; return; } const d = a.distanceTo(b), m = a.clone().lerp(b, 0.5); m.y = max(0.01, min(a.y, b.y) - 0.10 - d * 0.10); this.loose.geometry.dispose(); this.loose.geometry = pipe([a.toArray(), m.toArray(), b.toArray()], 0.005, 8, 24); this.loose.material.color.setHex(COLORS[color][1]); this.loose.visible = true; }
  frame(dt) {
    const W = this.s.world; let move = false; for (const [w, c] of this.map) if (!W.wires.includes(w)) { this.s.dropCable(w); for (const m of c.g.children) m.geometry.dispose(); c.mat.dispose(); c.g.removeFromParent(); this.map.delete(w); move = this.moved = true; }
    let n = 0; const flow = this.flow && W.wires.length && !this.s.paused; this.t += dt;
    for (const w of W.wires) {
      let c = this.map.get(w); const k = this.key(w); if (!c || c.key !== k) { this.draw(w); c = this.map.get(w); c.key = k; move = this.moved = true; }
      const glow = clamp((w.T - 760) / 480, 0, 1.3) * (w.burnt ? 0.4 : 1), look = `${w.color}|${round(w.char * 20)}|${round(glow * 30)}`; if (look !== c.look) { c.look = look; c.mat.color.setHex(COLORS[w.color][1]).lerp(new THREE.Color(0x15110e), min(1, w.char * 0.92)); c.mat.roughness = 0.48 + 0.4 * w.char; c.mat.emissiveIntensity = glow * 2.6; move = true; }
      const I = w.amps; if (!flow || I < 0.004 || w.burnt || !c.pts) continue; const dc = w.Idc || 0, v = 0.05 + 0.32 * Math.log10(1 + I * 8) * 0.8, r = GAUGES[w.gauge].r + 0.0022, gap = 0.17, N = max(1, Math.floor(c.len / gap));
      // Steady current drifts one way. Alternating current rocks to and fro, slowed down enough to see.
      if (abs(dc) > I * 0.35) c.ph = (((c.ph + Math.sign(dc) * v * dt) % gap) + gap) % gap; else c.ph = gap / 2 + 0.055 * min(1, v / 0.25) * sin(this.t * 7);
      for (let i = 0; i < N && n < BEADS; i++) { const s = i * gap + c.ph, k2 = clamp(s / c.len, 0, 1) * (c.pts.length - 1), j = min(c.pts.length - 2, Math.floor(k2)), f = k2 - j, a = c.pts[j], b = c.pts[j + 1]; this.m.makeScale(r, r, r).setPosition(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f); this.beads.setMatrixAt(n++, this.m); }
    }
    if (n || this.beads.count) { this.beads.instanceMatrix.needsUpdate = true; move = true; } this.beads.count = n; return move;
  }
}
