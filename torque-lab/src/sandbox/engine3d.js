// Draws any engine the builder can describe. Every size comes from dims(), so a longer stroke really does make a taller
// block and a bigger bore a longer one. Pistons, rods, crank, camshafts and valves are posed from the simulation each frame.
// Engine space: crankshaft along z at the height of every other shaft, flywheel towards -z.
import * as THREE from 'three';
import { Builder, V, PI, box, rbox, cyl, torus, pipe, turned, ext, poly, hole } from '../core/geo.js';
import { M4, inward, sleeve, gear, loopPath, patchSurface } from '../engine/shapes.js';
import { skin, makeCut, useCut, freeCut, dressAll, followCut, hot } from '../engine/skin.js';
import { AXIS, dims, firing } from './spec.js';
const { sin, cos, max, min, sqrt, abs, round } = Math, RAD = PI / 180, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const Z = PI / 2, sh = (n) => skin('shell', n), fx = (n) => skin('fixed', n), mv = (n) => skin('move', n), ht = (n) => skin('hot', n);

// Side walls of a solid whose outline runs anticlockwise in x and y. Edges in skip are left open for a drilled face.
function walls(out, z0, z1, skip = [], inn = false) {
  const p = [], n = [], uv = [], ix = []; out.forEach(([x0, y0], i) => { if (skip.includes(i)) return; const [x1, y1] = out[(i + 1) % out.length], L = Math.hypot(x1 - x0, y1 - y0) || 1, nx = (y1 - y0) / L, ny = -(x1 - x0) / L, b = p.length / 3; for (const [x, y, z] of [[x0, y0, z0], [x1, y1, z0], [x1, y1, z1], [x0, y0, z1]]) { p.push(x, y, z); n.push(nx, ny, 0); uv.push(x + y, z); } ix.push(b, b + 1, b + 2, b, b + 2, b + 3); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); return inn ? inward(g) : g;
}
const caps = (out, z0, z1, inn = false) => { const a = new THREE.ShapeGeometry(poly(out)).translate(0, 0, z1), b = inward(new THREE.ShapeGeometry(poly(out)).translate(0, 0, z0)); return inn ? [inward(a), inward(b)] : [a, b]; };
// A level face at height y with round holes [x, z, r]
const level = (x0, x1, z0, z1, y, holes, up) => { const s = poly([[x0, -z1], [x1, -z1], [x1, -z0], [x0, -z0]], holes.map(([x, z, r]) => hole(x, -z, r))), g = new THREE.ShapeGeometry(s, 24); if (!up) inward(g); return g.applyMatrix4(M4(0, y, 0, -Z)); };
const sector = (r0, r1, a0, a1) => { const s = new THREE.Shape(); s.absarc(0, 0, r1, a0, a1, false); s.absarc(0, 0, r0, a1, a0, true); s.closePath(); return s; };
const helix = (r, h, turns, w) => { const p = []; for (let i = 0; i <= turns * 10; i++) { const a = (i / 10) * 2 * PI; p.push([r * cos(a), (h * i) / (turns * 10), r * sin(a)]); } return pipe(p, w, 5, turns * 12); };

export const PARTS = {
  head: ['Cylinder head', 'Closes the tops of the cylinders. It holds the valves and the ports that gas flows through.'], valves: ['Valves and springs', 'Two let mixture in and two let exhaust out of each cylinder. Springs shut them; the camshafts push them open.'], cam: ['Camshafts and cover', 'Two shafts with a lobe for every pair of valves. They turn at half the speed of the crankshaft.'],
  exhaust: ['Exhaust manifold', 'Carries burnt gas away. Under hard load it gets hot enough to glow.'], piston: ['Piston and rod', 'Pushed down by burning gas. The rod turns that push into rotation. With it gone, this cylinder does nothing.'], plug: ['Spark plug', 'Lights the squeezed mixture. Without it this cylinder never fires.'], injector: ['Injector', 'Sprays fuel into air so hot that it lights by itself. Without it this cylinder never fires.'],
  timing: ['Timing belts', 'Tie the camshafts to the crankshaft, so every valve opens at the right moment.'], fly: ['Flywheel', 'Smooths the pulses between firings, and joins the engine to whatever it drives. The starter turns it too.'], intake: ['Intake manifold', 'Shares air and fuel out between the cylinders. The throttle sits at its end.'], filter: ['Air filter', 'Keeps grit out of the cylinders. It costs a little power.'],
  sump: ['Sump', 'Holds the oil. Without it there is no oil pressure, and the bearings will not last long.'], belt: ['Water pump and belt', 'Moves coolant round the engine. Without it the cylinder walls overheat.'], radiator: ['Radiator', 'Gives the heat of the coolant to the air. Its fan starts when the coolant gets hot.'], turbo: ['Turbocharger', 'Exhaust spins a turbine, which drives a fan that packs more air into the engine.'],
};
export const partInfo = (key, D) => { const base = key.replace(/\d+$/, ''), n = key.slice(base.length), [name, text] = PARTS[base === 'plug' && D.D ? 'injector' : base]; return { base, n, name: n === '' ? name : base === 'piston' || base === 'plug' ? `${name} ${n}` : D.two ? `${name}, ${n === '0' ? 'left' : 'right'} bank` : name, text }; };
// What has to come off before a part can
export function blockers(key, D) { const b = key.replace(/\d+$/, ''), n = key.slice(b.length), bank = b === 'piston' ? (D.two ? (+n - 1) % 2 : 0) : n; return { valves: [`cam${n}`], head: ['timing', `cam${n}`, 'intake', `exhaust${n}`], cam: ['timing'], timing: ['belt'], piston: [`head${bank}`, 'sump'], exhaust: ['turbo'], intake: ['filter'], turbo: ['filter'] }[b] || []; }
export function inTheWay(key, D, off) { const seen = new Set(), out = []; const go = (k) => { for (const q of blockers(k, D)) if (!seen.has(q) && !(q === 'turbo' && !D.q.boost)) { seen.add(q); go(q); if (!off.has(q)) out.push(q); } }; go(key); return out; }

export class Engine3D {
  constructor(build) {
    const D = (this.D = dims(build)); this.S = D.S; this.fire = firing(D.q); this.cut = makeCut('0.0'); this.root = new THREE.Group(); this.core = new THREE.Group(); this.core.position.y = AXIS; this.root.add(this.core); this.inside = new THREE.Group(); this.core.add(this.inside);
    this.parts = new Map(); this.explode = 0; this.shut = null; this.banks = this.fire.lean.map((a, i) => ({ i, a: a * RAD, ax: V(sin(a * RAD), cos(a * RAD), 0), m: M4(0, 0, 0, 0, 0, -a * RAD), in: D.two ? (i ? -1 : 1) : -1, dz: D.two ? (i ? -1 : 1) * D.stag / 2 : 0 }));
    const throwZ = (k) => ((D.m - 1) / 2 - k) * D.P; this.cyl = this.fire.off.map((off, i) => { const b = this.banks[this.fire.bank[i]], k = D.two ? i >> 1 : i; return { i, off, b, k, z: throwZ(k) + b.dz }; });
    this.cover = { petrol: 'red', ethanol: 'plasticBlue', gas: 'green', diesel: 'yellow' }[D.q.fuel];
    // Heights along a cylinder
    const b = D.b, w = D.S.valve.lift; this.roof = D.deck + max(0.004, D.S.gap - 0.0015); this.camR = max(b * 0.17, w * 1.5); this.camY = D.deck + D.hh + this.camR * 0.75; this.camX = b * 0.27; this.sy = min(D.cw + 0.03, AXIS - 0.12); this.yb = D.two && D.lean > 1.2 ? D.cc : D.cc * 0.32 + 0.008;
    useCut(this.cut, () => { this.block(); this.crank(); this.pistons(); this.banks.forEach((q) => { this.head(q); this.valves(q); this.cams(q); this.exhaust(q); }); this.plugs(); this.timing(); this.front(); this.intake(); this.sump(); this.fly(); if (D.q.boost) this.turbo(); this.filter(); }); this.stand(); this.gas();
    this.core.traverse((o) => { if (o.isMesh) followCut(o); }); this.order();
  }
  // One removable part. dir and far say which way it comes off, and how far in the exploded view.
  part(key, fn, dir, far, inside = false) { const g = new THREE.Group(), b = new Builder(); fn(b, g); b.build(g); g.userData.part = key; (inside ? this.inside : this.core).add(g); const p = { key, group: g, dir: dir.clone().normalize(), far, k: 0, off: false, ...partInfo(key, this.D) }; this.parts.set(key, p); return p; }
  order() { this.homes = [...this.parts.values()]; }

  block() {
    const D = this.D, b = D.b, w = b / 2 + 0.022, B = new Builder(), g = new THREE.Group(), M = sh(D.D ? 'castIron' : 'castAlu'), yb = this.yb, Rc = D.cw + 0.008, side = D.cc + 0.012, h = D.half; this.Rc = Rc;
    const P = (q, u, v) => [q.ax.x * v + q.ax.y * u, q.ax.y * v - q.ax.x * u]; let out, open;
    if (!D.two) { out = [[-side, -yb], [side, -yb], [side, D.cc * 0.55], [w, D.cc * 0.55 + 0.05], [w, D.deck], [-w, D.deck], [-w, D.cc * 0.55 + 0.05], [-side, D.cc * 0.55]]; open = [4]; }
    else { const [L, R] = this.banks, flat = D.lean > 1.2, dn = [side * 0.97, flat ? -yb : -yb * 0.2], up = flat ? [[side * 0.7, D.cc], [-side * 0.7, D.cc]] : [[0, clamp(w / sin(D.lean) + 0.004, D.cc + 0.004, P(R, -w, D.deck)[1] - 0.004)]]; out = [[-side, -yb], [side, -yb], ...(flat ? [] : [dn]), P(R, w, D.deck), P(R, -w, D.deck), ...up, P(L, w, D.deck), P(L, -w, D.deck), ...(flat ? [] : [[-dn[0], dn[1]]])]; const i = out.findIndex((p) => p[0] === P(R, w, D.deck)[0]), j = out.findIndex((p) => p[0] === P(L, w, D.deck)[0]); open = [i, j]; }
    this.outline = out; B.add(walls(out, -h, h, [0, ...open]), M); for (const c of caps(out, -h, h)) B.add(c, M);
    const slot = sqrt(max(1e-6, Rc * Rc - yb * yb)), fl = Rc > yb ? slot : 0; for (const s of [-1, 1]) if (side > fl) B.add(level(min(s * fl, s * side), max(s * fl, s * side), -h, h, -yb, [], false), M); if (!fl) B.add(level(-1e-4, 1e-4, -h, h, -yb, [], false), M);
    // The crankcase: a tunnel round the crank, with the cylinders running out of it
    const zi = h - 0.010, bore = b / 2, tun = patchSurface((u, v, p) => { const a = u * 2 * PI; p.set(Rc * sin(a), Rc * cos(a), (v - 0.5) * 2 * zi); }, 96, max(24, round(D.m * 16)), (m) => m.y < -yb || this.cyl.some((c) => { const q = c.b, along = m.x * q.ax.x + m.y * q.ax.y, off = m.x * q.ax.y - m.y * q.ax.x; return along > 0 && Math.hypot(off, m.z - c.z) < bore; })); inward(tun); { const n = tun.attributes.normal, p = tun.attributes.position; if (n.getX(30) * p.getX(30) + n.getY(30) * p.getY(30) > 0) inward(tun); } B.add(tun, M);
    for (const s of [-1, 1]) { const a = Math.asin(clamp(yb / Rc, 0, 1)), k = new THREE.ShapeGeometry(sector(1e-4, Rc, -a, PI + a), 40).translate(0, 0, s * zi); B.add(s > 0 ? inward(k) : k, M); }
    for (const c of this.cyl) { const y0 = (a) => sqrt(max(0, Rc * Rc - (bore * sin(a)) ** 2)), t = patchSurface((u, v, p) => { const a = u * 2 * PI, y = y0(a); p.set(bore * sin(a), y + (D.deck - y) * v, c.z + bore * cos(a)); }, 40, 6); { const n = t.attributes.normal, p = t.attributes.position; if (n.getX(70) * p.getX(70) + n.getZ(70) * (p.getZ(70) - c.z) > 0) inward(t); } B.addM(t, fx('honed'), c.b.m); }
    for (const q of this.banks) B.addM(level(-w, w, -h, h, D.deck, this.cyl.filter((c) => c.b === q).map((c) => [0, c.z, bore]), true), sh('machined'), q.m);
    // Bearing walls between the throws, ribs and freeze plugs outside
    const rm = b * 0.31; this.rm = rm; for (let k = 0; k <= D.m; k++) { const z = (D.m / 2 - k) * D.P; if (abs(z) < zi - 0.004) { B.add(ext(sector(rm + 0.001, Rc + 0.002, 0.05, PI - 0.05), min(0.02, b * 0.22), 0), fx('castAlu'), 0, 0, z); B.add(ext(sector(rm + 0.001, rm + b * 0.13, PI, 2 * PI), min(0.02, b * 0.22), 0), fx('steel'), 0, 0, z); } }
    if (!D.two) for (let k = 0; k <= D.m; k++) { const z = clamp((D.m / 2 - k) * D.P, -h + 0.008, h - 0.008); for (const s of [-1, 1]) B.beam([s * (w + 0.001), D.cc * 0.55 + 0.045, z], [s * (w + 0.001), D.deck - 0.01, z], 0.010, 0.012, M); }
    for (const c of this.cyl) { const s = D.two ? -c.b.in : 1; B.addM(cyl(b * 0.13, 0.004, 20), sh('brass'), c.b.m.clone().multiply(M4(s * (w + 0.001), D.deck * 0.80, c.z, 0, 0, Z))); }
    B.add(rbox(0.05, 0.05, 0.004, 0.001), sh('white'), side * 0.0, -yb * 0.5 + 0.012, h + 0.002); B.build(g); g.userData.part = 'block'; this.core.add(g); this.blockG = g;
  }
  crank() {
    const D = this.D, b = D.b, r = D.r, B = new Builder(), g = (this.crankG = new THREE.Group()), rm = this.rm, rp = b * 0.255; this.rp = rp; const M = mv('steel'), zs = this.cyl.map((c) => c.z);
    for (let k = 0; k <= D.m; k++) B.add(cyl(rm, D.P * 0.34, 26), mv('ground'), 0, 0, (D.m / 2 - k) * D.P, Z); B.add(cyl(rm * 0.72, D.half - zs.at(-1) + 0.0, 24), M, 0, 0, -(D.half + 0.02) + (D.half - 0.02) / 2 - 0.0, Z);
    B.add(cyl(rm * 0.8, 0.075, 24), M, 0, 0, -D.half - 0.012, Z); B.add(cyl(rm * 0.62, 0.075, 24), M, 0, 0, D.half + 0.03, Z);
    const web = (z, t, a) => { const s = new THREE.Shape(), rr = rp + b * 0.10, W = 1.05; s.absarc(0, r, rr, 0, PI, false); s.lineTo(-rm - 0.006, 0); const a0 = -Z - W, a1 = -Z + W; s.lineTo(D.cw * cos(a0), D.cw * sin(a0)); s.absarc(0, 0, D.cw, a0, a1, false); s.lineTo(rm + 0.006, 0); s.closePath(); B.add(ext(s, t, 0.001), M, 0, 0, z, 0, 0, -a); };
    this.psi = this.cyl.map((c) => c.b.a - c.off * RAD); const seen = new Set();
    for (const c of this.cyl) { const a = this.psi[c.i], mate = D.two ? this.cyl[c.i ^ 1] : null, L = D.two ? D.stag : D.P * 0.40; B.add(cyl(rp, L, 24), mv('ground'), r * sin(a), r * cos(a), c.z, Z); const edge = D.P * 0.17, z0 = ((D.m - 1) / 2 - c.k) * D.P, t = D.P / 2 - edge - (D.two ? D.stag : L / 2); if (!D.two) { for (const s of [-1, 1]) web(z0 + s * (L / 2 + t / 2), t, a); } else { const s = c.b.dz > 0 ? 1 : -1; web(z0 + s * (D.stag + t / 2), t, a); if (!seen.has(c.k)) { seen.add(c.k); const d = abs(((((a - this.psi[mate.i]) / RAD) % 360) + 540) % 360 - 180); if (d > 1) { web(z0 + 0.0022, 0.0044, a); web(z0 - 0.0022, 0.0044, this.psi[mate.i]); } } } }
    B.build(g); this.inside.add(g);
  }
  pistons() {
    const D = this.D, b = D.b, R = b / 2 - 0.0004, top = D.crown, sk = -b * 0.28, rg = b * 0.125, l = D.l, rp = this.rp, tw = D.two ? D.stag * 0.86 : D.P * 0.30; this.slugs = [];
    for (const c of this.cyl) this.part(`piston${c.i + 1}`, (_, g) => {
      const pis = new THREE.Group(), rod = new THREE.Group(), P = new Builder(), Q = new Builder(), gr = (y) => [[R, y], [R - 0.003, y], [R - 0.003, y - 0.0022], [R, y - 0.0022]];
      P.add(turned([[0, top - 0.007], [R - 0.006, top - 0.007], [R - 0.006, sk], [R, sk], ...[0.16, 0.10, 0.04].flatMap((f) => gr(top - b * 0.21 + b * f).reverse()), [R, top], [b * 0.33, top], [b * 0.30, top - 0.0025], [0, top - 0.0025]], 40), mv('machined')); for (const f of [0.16, 0.10, 0.04]) P.add(sleeve(R - 0.0028, R + 0.0002, top - b * 0.21 + b * f - 0.0021, top - b * 0.21 + b * f - 0.0001, 40), mv(f > 0.05 ? 'chrome' : 'blackOxide')); P.add(cyl(rg, b * 0.80, 20), mv('chrome'), 0, 0, 0, Z); P.build(pis);
      const s = new THREE.Shape(), a = b * 0.11, e = b * 0.17, ro = rp + b * 0.085; s.moveTo(-a, 0).lineTo(-e, -l + ro * 0.7).lineTo(e, -l + ro * 0.7).lineTo(a, 0).closePath(); Q.add(ext(s, tw * 0.34, 0.0008), mv('steel')); for (const k of [-1, 1]) { const s2 = poly([[k * a * 0.62, 0], [k * a, 0], [k * e, -l + ro * 0.7], [k * e * 0.66, -l + ro * 0.7]].sort(() => 0)); Q.add(ext(k > 0 ? poly([[a * 0.62, 0], [e * 0.66, -l + ro * 0.7], [e, -l + ro * 0.7], [a, 0]]) : s2, tw * 0.8, 0.0006), mv('steel')); }
      Q.add(ext(sector(rg + 0.0004, rg + b * 0.065, 0, 2 * PI - 1e-3), tw, 0.0006, 24), mv('steel')); Q.add(ext(sector(rp + 0.0008, ro, 0, 2 * PI - 1e-3), tw, 0.0006, 30), mv('steel'), 0, -l, 0); Q.add(sleeve(rp + 0.0002, rp + 0.002, -tw / 2 - 0.0003, tw / 2 + 0.0003, 30), mv('copper'), 0, -l, 0, Z); for (const k of [-1, 1]) Q.add(cyl(b * 0.035, ro * 1.1, 6), mv('blackOxide'), k * (ro - b * 0.01), -l - 0.002, 0); Q.build(rod);
      pis.position.z = rod.position.z = c.z; const hold = new THREE.Group(); hold.applyMatrix4(c.b.m); hold.add(pis, rod); g.add(hold); this.slugs[c.i] = { pis, rod };
    }, c.b.ax, 0.20, true);
  }
  head(q) {
    const D = this.D, w = D.b * 0.74, y0 = D.deck + 0.0012, y1 = D.deck + D.hh, h = D.half, rc = D.b * 0.47, mine = this.cyl.filter((c) => c.b === q), M = sh(D.D ? 'castIron' : 'castAlu');
    this.part(`head${q.i}`, (B) => {
      const A = (g, m) => B.addM(g, m, q.m), box4 = [[-w, y0], [w, y0], [w, y1], [-w, y1]]; A(walls(box4, -h, h, [0]), M); for (const c of caps(box4, -h, h)) A(c, M); A(level(-w, w, -h, h, y0, mine.map((c) => [0, c.z, rc]), false), M); A(ext(poly([[-w * 0.96, D.deck], [w * 0.96, D.deck], [w * 0.96, y0], [-w * 0.96, y0]]), h * 2 + 0.002), fx('copper'));
      for (const c of mine) { A(inward(sleeve(1e-5, rc, y0, this.roof, 36)).translate(0, 0, c.z), M); for (const s of [-1, 1]) { const port = M4(s * w, y0 + D.hh * 0.5, c.z, 0, 0, -s * Z); B.addM(ext(poly([[-D.b * 0.32, -D.b * 0.20], [D.b * 0.32, -D.b * 0.20], [D.b * 0.32, D.b * 0.20], [-D.b * 0.32, D.b * 0.20]]), 0.008, 0.001).rotateX(-Z), sh('machined'), q.m.clone().multiply(port)); } }
      for (const c of [...mine.map((c) => c.z + D.P / 2), mine.at(-1).z - D.P / 2]) for (const s of [-1, 1]) { const z = clamp(c, -h + 0.010, h - 0.010), p = V(s * w * 0.88, y1, z).applyMatrix4(q.m); B.bolt('hex', p.x, p.y, p.z, [q.ax.x, q.ax.y, 0], 0.011, 'steel'); }
    }, q.ax, 0.30);
  }
  // Valves with the bucket the cam presses on. Each kind is one instanced mesh, moved by the simulated lift.
  valves(q) {
    const D = this.D, b = D.b, mine = this.cyl.filter((c) => c.b === q), roof = this.roof, top = this.camY - this.camR, L = top - roof, rs = b * 0.034, rb = b * 0.155, sp0 = D.deck + D.hh - 0.004 - min(0.012, L * 0.2), spH = top - 0.006 - sp0; q.vk = [];
    this.part(`valves${q.i}`, (B, g) => {
      for (const s of ['I', 'E']) { const rv = s === 'I' ? b * 0.175 : b * 0.15, geo = turned([[0, 0], [rv - 0.001, 0], [rv, 0.0008], [rv, 0.002], [rv * 0.5, 0.006], [rs, 0.013], [rs, L - 0.010], [rb, L - 0.010], [rb, L], [0, L]], 20), im = new THREE.InstancedMesh(geo, mv(s === 'I' ? 'machined' : 'ground'), mine.length * 2), coil = new THREE.InstancedMesh(helix(rb * 0.86, 1, 5, b * 0.016 / 1), mv(D.q.fuel === 'diesel' ? 'yellow' : 'plasticBlue'), mine.length * 2); im.castShadow = true; for (const m of [im, coil]) { m.frustumCulled = false; g.add(m); } q.vk.push({ s, im, coil, mine, x: (s === 'I' ? q.in : -q.in) * this.camX, sp0, spH }); }
    }, q.ax, 0.40, true);
  }
  cams(q) {
    const D = this.D, b = D.b, S = this.S, mine = this.cyl.filter((c) => c.b === q), y0 = D.deck + D.hh, y1 = D.deck + D.hh + D.cover, w = b * 0.66, h = D.half - 0.004, G = this.G || (this.G = null), rb = this.camR; q.cam = {};
    this.part(`cam${q.i}`, (B, g) => {
      const tilt = new THREE.Group(); tilt.applyMatrix4(q.m); g.add(tilt); for (const s of ['I', 'E']) { const C = new Builder(), cam = new THREE.Group(); C.add(cyl(rb * 0.62, h * 2 - 0.004, 20), mv('steel'), 0, 0, 0, Z); q.cam[s] = { cam, C, mine }; cam.position.set((s === 'I' ? q.in : -q.in) * this.camX, this.camY, 0); tilt.add(cam); }
      const A = (o, m) => B.addM(o, m, q.m), M = sh(this.cover), arch = [[-w, y0 + 0.001], [w, y0 + 0.001], [w, y1 - b * 0.16], [w - b * 0.16, y1], [-w + b * 0.16, y1], [-w, y1 - b * 0.16]], t = 0.004, inn = [[-w + t, y0 + 0.001], [w - t, y0 + 0.001], [w - t, y1 - b * 0.16 - 0.001], [w - b * 0.16 - 0.002, y1 - t], [-w + b * 0.16 + 0.002, y1 - t], [-w + t, y1 - b * 0.16 - 0.001]];
      A(walls(arch, -h, h, [0]), M); for (const c of caps(arch, -h, h)) A(c, M); A(walls(inn, -h + t, h - t, [0], true), M); for (const c of caps(inn, -h + t, h - t, true)) A(c, M); for (const s of [-1, 1]) A(level(min(s * w, s * (w - t)), max(s * w, s * (w - t)), -h, h, y0 + 0.001, [], false), M);
      for (let i = -3; i <= 3; i++) A(rbox(0.005, 0.004, h * 1.86, 0.001).translate(i * b * 0.115 + (i < 0 ? -b * 0.06 : b * 0.06) * (i ? 1 : 0), y1 + 0.001, 0), M); for (const z of [-h + 0.012, 0, h - 0.012]) for (const s of [-1, 1]) { const p = V(s * (w - 0.002), y0 + 0.012, z).applyMatrix4(q.m), n = V(s, 0, 0).applyMatrix4(q.m); B.bolt('cap', p.x, p.y, p.z, [n.x, n.y, 0], 0.007, 'chrome'); }
      if (q.i === this.banks.length - 1) A(turned([[0, 0], [b * 0.17, 0], [b * 0.17, 0.012], [b * 0.14, 0.016], [0, 0.016]], 24).translate(-q.in * 0 + w * 0.45, y1, -h * 0.72), sh('plastic'));
    }, q.ax, 0.52);
  }
  // Lobes that push the buckets by exactly the simulated lift: the outline is the envelope of the flat bucket top
  lobes(sim) {
    for (const q of this.banks) for (const s of ['I', 'E']) { const c = q.cam[s], rb = this.camR, lift = (a, off) => sim.G.liftAt((((a * 2) / RAD) % 720 + 1440) % 720, this.S.cam[s]) * 1; for (const y of c.mine) { const pts = [], n = 72, h = (a) => rb + lift(a + Z - (y.off * RAD) / 2); for (let i = 0; i < n; i++) { const a = (i / n) * 2 * PI, e = 0.004, d = (h(a + e) - h(a - e)) / (2 * e); pts.push([h(a) * cos(a) - d * sin(a), h(a) * sin(a) + d * cos(a)]); } for (const k of [-1, 1]) c.C.add(ext(poly(pts), this.D.b * 0.13, 0), mv('ground'), 0, 0, y.z + k * this.D.b * 0.215); } c.C.build(c.cam); c.cam.traverse((o) => { if (o.isMesh) followCut(o); }); }
  }
  // Where a point beside a cylinder is in engine space
  out(q, x, y, z) { return V(x, y, z).applyMatrix4(q.m); }
  exhaust(q) {
    const D = this.D, b = D.b, w = b * 0.74, s = -q.in, yp = D.deck + D.hh * 0.5, mine = this.cyl.filter((c) => c.b === q), r = b * 0.17, side = V(s, 0, 0).applyMatrix4(q.m), zEnd = -D.half * 0.55, log = this.out(q, s * (w + 0.055 + b * 0.25), yp - b * 0.55, 0); log.x = clamp(log.x, -D.wide + 0.06, D.wide - 0.06); log.y = max(log.y, -0.36); q.log = log;
    this.part(`exhaust${q.i}`, (B) => {
      for (const c of mine) { const a = this.out(q, s * w, yp, c.z), a2 = a.clone().addScaledVector(side, 0.045 + b * 0.2), m = a2.clone().lerp(log, 0.6); B.add(pipe([a.toArray(), a2.toArray(), [m.x + side.x * 0.01, m.y, c.z - 0.008], [log.x, log.y, c.z - 0.02]], r, 12, 18), ht('castIron')); B.add(cyl(r * 1.5, 0.010, 20), ht('steel'), ...a.clone().addScaledVector(side, 0.006).toArray(), 0, 0, q.i || !D.two ? -(q.a) - Z : -(q.a) - Z); }
      const z0 = max(...mine.map((c) => c.z)) - 0.01, z1 = min(-D.half * 0.6, ...mine.map((c) => c.z - 0.03)); B.add(cyl(r * 1.28, z0 - z1, 18), ht('castIron'), log.x, log.y, (z0 + z1) / 2, Z); for (const z of [z0, z1]) B.add(new THREE.SphereGeometry(r * 1.28, 18, 10), ht('castIron'), log.x, log.y, z);
      if (!D.q.boost) { const e = [clamp(log.x + s * (D.two ? (D.lean > 1.2 ? 0 : side.x * s * 0.03) : 0.03), -D.wide + 0.03, D.wide - 0.03), max(-0.50, log.y - 0.18), z1 + 0.02]; B.add(pipe([[log.x, log.y, z1 + 0.02], [log.x, log.y - 0.06, z1 + 0.02], e], r * 1.1, 14, 14), ht('galv')); q.tail = V(...e); } else q.tail = V(log.x, max(-0.50, log.y - 0.18), D.half * 0.72);
    }, V(side.x, side.y * 0.4, 0), 0.34);
  }
  plugs() {
    const D = this.D, b = D.b, y1 = D.deck + D.hh + D.cover; for (const c of this.cyl) this.part(`plug${c.i + 1}`, (B) => {
      const A = (g, m, y) => B.addM(g, fx(m), c.b.m.clone().multiply(M4(0, y, c.z))); const L = y1 - this.roof; A(cyl(b * 0.055, L, 12), D.D ? 'steel' : 'white', this.roof + L / 2); A(cyl(b * 0.085, 0.014, 6), 'steel', this.roof + 0.020); A(cyl(0.0015, 0.006, 8), 'copper', this.roof - 0.002); A(rbox(b * 0.40, 0.020, b * 0.30, 0.004), D.D ? 'steel' : 'plastic', y1 + 0.011); A(cyl(b * 0.10, 0.012, 18), D.D ? 'brass' : 'plasticGrey', y1 + 0.026);
      if (D.D) B.add(pipe([this.out(c.b, 0, y1 + 0.03, c.z).toArray(), this.out(c.b, c.b.in * b * 0.3, y1 + 0.055, c.z).toArray(), this.out(c.b, c.b.in * b * 0.72, y1 - 0.0, c.z).toArray()], 0.0032, 8), fx('steel')); else B.add(pipe([this.out(c.b, b * 0.16, y1 + 0.012, c.z).toArray(), this.out(c.b, b * 0.36, y1 + 0.022, c.z - 0.01).toArray(), this.out(c.b, b * 0.5, y1 + 0.004, c.z - 0.02).toArray()], 0.004, 8), fx('rubber'));
    }, c.b.ax, 0.68);
    if (D.D) for (const q of this.banks) { const g = new Builder(); void g; }
  }
  timing() {
    const D = this.D, rs = max(D.b * 0.20, this.rm * 0.9), teeth = 20, pitch = (2 * PI * rs) / teeth, rc = rs * 2; this.belts = []; this.sprockets = [];
    this.part('timing', (B, g) => {
      this.banks.forEach((q, n) => {
        const z = D.half + 0.014 + n * 0.019, cx = max(this.camX, rc + 0.003), path = loopPath([[0, 0, rs], [-cx, this.camY, rc * 0.97], [cx, this.camY, rc * 0.97]]), tilt = new THREE.Group(); tilt.applyMatrix4(q.m); g.add(tilt);
        const N = 90, outer = [], inner = []; for (let i = 0; i < N; i++) { const [x, y, a] = path.at((path.length * i) / N); outer.push([x + 0.0035 * cos(a), y + 0.0035 * sin(a)]); inner.push([x, y]); } const ccw = THREE.ShapeUtils.area(outer.map(([x, y]) => new THREE.Vector2(x, y))) > 0; const O = ccw ? outer : outer.slice().reverse(), I = ccw ? inner.slice().reverse() : inner, shp = poly(O); shp.holes.push(new THREE.Path(I.map(([x, y]) => new THREE.Vector2(x, y)))); B.addM(ext(shp, 0.014), mv('rubber'), q.m.clone().multiply(M4(0, 0, z)));
        const cogs = round(path.length / pitch), im = new THREE.InstancedMesh(box(0.0022, pitch * 0.45, 0.0145), mv('white'), Math.ceil(cogs / 4)); im.frustumCulled = false; tilt.add(im); this.belts.push({ path, im, z, r: rs });
        for (const [x, y, r, k] of [[0, 0, rs, 1], [-cx, this.camY, rc * 0.97, 0.5], [cx, this.camY, rc * 0.97, 0.5]]) { const s = new THREE.Group(), C = new Builder(), h = []; if (k < 1) for (let i = 0; i < 5; i++) h.push(hole(r * 0.58 * cos((i / 5) * 2 * PI), r * 0.58 * sin((i / 5) * 2 * PI), r * 0.17)); C.add(gear(round(teeth / k), r, r - 0.0022, 0, 0.013, h), mv(k < 1 ? 'machined' : 'steel')); C.add(cyl(r * 0.24, 0.018, 6), mv('blackOxide'), 0, 0, 0, Z); C.build(s); s.position.set(x, y, z); tilt.add(s); this.sprockets.push({ s, k }); }
      });
    }, V(0, 0, 1), 0.20);
  }
  front() {
    const D = this.D, z = D.half + (D.two ? 0.053 : 0.036), R = max(0.045, this.rm * 1.5), px = D.cc + 0.02, py = -0.055, path = loopPath([[0, 0, R], [px, py, 0.030], [-px, py, 0.036]]);
    this.part('belt', (B, g) => {
      const N = 80, o = [], n = []; for (let i = 0; i < N; i++) { const [x, y, a] = path.at((path.length * i) / N); o.push([x + 0.003 * cos(a), y + 0.003 * sin(a)]); n.push([x, y]); } const ccw = THREE.ShapeUtils.area(o.map(([x, y]) => new THREE.Vector2(x, y))) > 0, s = poly(ccw ? o : o.slice().reverse()); s.holes.push(new THREE.Path((ccw ? n.slice().reverse() : n).map(([x, y]) => new THREE.Vector2(x, y)))); B.add(ext(s, 0.016), mv('rubber'), 0, 0, z);
      this.wheels = []; for (const [x, y, r, m] of [[0, 0, R, 'blackOxide'], [px, py, 0.030, 'machined'], [-px, py, 0.036, 'machined']]) { const w = new THREE.Group(), C = new Builder(); C.add(sleeve(r * 0.72, r, -0.009, 0.009, 34), mv(m), 0, 0, 0, Z); C.add(cyl(r * 0.24, 0.022, 20), mv('steel'), 0, 0, 0, Z); for (let i = 0; i < 4; i++) C.add(rbox(r * 0.55, r * 0.18, 0.006, 0.001).translate(r * 0.48, 0, 0).rotateZ((i / 4) * 2 * PI), mv(m)); C.add(cyl(0.0022, 0.0006, 10), mv('white'), r * 0.85, 0, 0.0094, Z); C.build(w); w.position.set(x, y, z); g.add(w); this.wheels.push({ w, k: R / r }); }
      const zb = z - 0.012, dz = max(0.03, zb - D.half + 0.012); for (const [x, m, r] of [[-px, 'castAlu', 0.040], [px, 'castAlu', 0.044]]) { B.add(cyl(r, dz * 0.9, 26), fx(m), x, py, zb - dz * 0.45, Z); B.beam([x * 0.6, py + 0.01, D.half + 0.004], [x, py, D.half + 0.004], 0.03, 0.01, fx('steel')); } B.add(cyl(0.015, 0.05, 16), fx('castAlu'), -px, py - 0.045, zb - 0.02);
    }, V(0, 0, 1), 0.32);
    const rz = D.front - 0.055, W = clamp(D.w - 0.10, 0.30, 0.58), H = 0.40, ry = 0.02; this.rad = { z: rz, W, H };
    this.part('radiator', (B, g) => {
      B.add(rbox(W, H, 0.030, 0.003), fx('graphite'), 0, ry, rz); for (const y of [-1, 1]) B.add(rbox(W + 0.02, 0.045, 0.046, 0.010), fx('castAlu'), 0, ry + y * (H / 2 + 0.018), rz); for (const x of [-1, 1]) B.add(rbox(0.014, H + 0.04, 0.044, 0.003), fx('castAlu'), x * (W / 2 + 0.004), ry, rz); for (let i = 0; i < 26; i++) B.add(box(W, 0.0030, 0.034), fx('castAlu'), 0, ry - H / 2 + (H * (i + 0.5)) / 26, rz + 0.001); B.add(cyl(0.018, 0.022, 20), fx('blackOxide'), W * 0.34, ry + H / 2 + 0.05, rz);
      B.add(sleeve(H * 0.44, H * 0.46, -0.012, 0.012, 36), fx('plastic'), 0, ry, rz - 0.030, Z); for (const a of [0, 1, 2]) B.beam([0, ry, rz - 0.024], [H * 0.45 * cos((a * 2 * PI) / 3 + 0.5), ry + H * 0.45 * sin((a * 2 * PI) / 3 + 0.5), rz - 0.024], 0.010, 0.006, fx('plastic'));
      const f = (this.fan = new THREE.Group()), C = new Builder(); C.add(cyl(0.030, 0.020, 20), mv('plastic'), 0, 0, 0, Z); for (let i = 0; i < 7; i++) { const m = new THREE.Matrix4().makeRotationZ((i / 7) * 2 * PI).multiply(M4(H * 0.24, 0, 0, 0.55)); C.addM(rbox(H * 0.36, 0.045, 0.003, 0.001), mv('plastic'), m); } C.build(f); f.position.set(0, ry, rz - 0.034); g.add(f);
      const q = this.banks[0], hw = W / 2 - 0.05, t = this.out(q, 0, D.deck + D.hh * 0.6, D.half); B.add(pipe([[t.x, t.y, D.half - 0.004], [t.x, t.y, D.half + 0.075], [-hw, ry + H / 2 + 0.005, rz - 0.07], [-hw, ry + H / 2 + 0.018, rz - 0.015]], 0.015, 14, 28), fx('rubber')); B.add(pipe([[-(D.cc + 0.02), -0.105, D.half + 0.02], [-(D.cc + 0.03), -0.135, D.half + 0.05], [-hw * 0.9, ry - H / 2 - 0.01, rz - 0.07], [-hw * 0.9, ry - H / 2 - 0.018, rz - 0.015]], 0.015, 14, 28), fx('rubber'));
      for (const x of [-1, 1]) { B.beam([x * (W / 2 - 0.02), ry - H / 2 - 0.02, rz], [x * (W / 2 - 0.02), 0.03 - AXIS, rz], 0.025, 0.025, 'graphite'); B.add(rbox(0.06, 0.03, 0.11, 0.004), 'graphite', x * (W / 2 - 0.02), 0.015 - AXIS, rz); }
    }, V(0, 0, 1), 0.42);
  }
  intake() {
    const D = this.D, b = D.b, w = b * 0.74, yp = D.deck + D.hh * 0.5, r = b * 0.16, M = sh('castAlu'), len = D.half * 1.8, z0 = D.half * 0.96; let p; if (!D.two) p = V(-(w + 0.10 + b * 0.35), yp + 0.075, 0); else p = V(0, D.tall - 0.07, 0); if (!D.two) p.x = max(p.x, -D.wide + 0.06); this.plen = p; const R = D.two ? 0.046 : 0.042;
    this.part('intake', (B) => {
      for (const c of this.cyl) { const q = c.b, a = this.out(q, q.in * w, yp, c.z), n = V(q.in, 0, 0).applyMatrix4(q.m), a2 = a.clone().addScaledVector(n, 0.04 + (D.two && D.lean < 0.6 ? 0 : b * 0.12)), e = [p.x + (D.two ? -q.ax.x * -0.02 : 0.02), p.y - (D.two ? 0.02 : 0.03), c.z]; B.add(pipe([a.toArray(), a2.toArray(), [(a2.x + e[0]) / 2, (a2.y * 0.45 + e[1] * 0.55) + (D.two ? 0.01 : -0.02), c.z], e], r, 12, 18), M); }
      B.add(cyl(R, len, 26), M, p.x, p.y, 0, Z); for (const s of [-1, 1]) B.add(new THREE.SphereGeometry(R, 26, 12).scale(1, 1, 0.35), M, p.x, p.y, s * len / 2); for (let i = -2; i <= 2; i++) B.add(torus(R + 0.0006, 0.0024, 26, 6), M, p.x, p.y, (i * len) / 5.2);
      B.add(cyl(0.027, 0.050, 24), fx('machined'), p.x, p.y, z0 + 0.018, Z); B.add(rbox(0.022, 0.030, 0.030, 0.004), fx('plastic'), p.x + 0.034, p.y, z0 + 0.018);
      if (!D.D) for (const c of this.cyl) { const q = c.b, a = this.out(q, q.in * (w + 0.030), yp + r + 0.012, c.z); B.add(cyl(0.006, 0.030, 14), fx('plasticBlue'), a.x, a.y, a.z, 0, 0, -q.a); }
      if (!D.D) for (const q of this.banks) { const a = this.out(q, q.in * (w + 0.030), yp + r + 0.030, 0); B.add(cyl(0.0065, D.half * 1.85, 14), fx('steel'), a.x, a.y, 0, Z); }
    }, D.two ? V(0, 1, 0) : V(-1, 0.45, 0), 0.40);
  }
  filter() {
    const D = this.D, p = D.q.boost ? this.inlet : V(this.plen.x, this.plen.y, D.half * 0.96 + 0.045), d = V(0, 0, 1), rr = D.q.boost ? 0.036 : 0.044, L = 0.075;
    this.part('filter', (B) => { B.add(cyl(rr * 0.75, 0.014, 26), fx('steel'), p.x, p.y, p.z + 0.007, Z); B.add(cyl(rr, L, 30, rr * 0.8), fx('plasticRed'), p.x, p.y, p.z + 0.014 + L / 2, Z); for (let i = 0; i < 24; i++) { const a = (i / 24) * 2 * PI; B.beam([p.x + rr * 0.99 * cos(a), p.y + rr * 0.99 * sin(a), p.z + 0.016], [p.x + rr * 0.80 * cos(a), p.y + rr * 0.80 * sin(a), p.z + 0.012 + L], 0.003, 0.003, fx('red')); } B.add(cyl(rr * 0.84, 0.008, 26), fx('chrome'), p.x, p.y, p.z + 0.016 + L, Z); }, V(0, 0.5, 1).normalize(), 0.30); void d;
  }
  turbo() {
    const D = this.D, z = D.half * 0.62; this.rotors = [];
    this.part('turbo', (B, g) => { this.banks.forEach((q) => {
      const p = q.log.clone(); p.z = z; p.y -= 0.085; p.y = max(p.y, -0.40); const s = Math.sign(p.x) || 1, R = 0.046; const snail = (z0, m, rr) => { B.add(torus(rr * 0.80, rr * 0.36, 34, 14), m, p.x, p.y, z0); B.add(cyl(rr * 0.80, rr * 0.5, 30), m, p.x, p.y, z0, Z); };
      snail(z - 0.035, ht('castIron'), R); snail(z + 0.045, fx('castAlu'), R); B.add(cyl(0.024, 0.06, 20), fx('castIron'), p.x, p.y, z + 0.004, Z); B.add(pipe([[q.log.x, q.log.y, z - 0.05], [q.log.x + s * 0.02, q.log.y - 0.03, z - 0.04], [p.x + s * R * 0.8, p.y + 0.02, z - 0.035]], 0.016, 12, 10), ht('castIron')); B.add(sleeve(0.022, 0.029, 0, 0.030, 26), fx('machined'), p.x, p.y, z + 0.055, Z); 
      const rot = new THREE.Group(), C = new Builder(); C.add(cyl(0.006, 0.030, 12), mv('brass'), 0, 0, 0, Z); for (let i = 0; i < 10; i++) C.addM(rbox(0.016, 0.0016, 0.016, 0.0004), mv('machined'), new THREE.Matrix4().makeRotationZ((i / 10) * 2 * PI).multiply(M4(0.012, 0, 0, 0.5))); C.build(rot); rot.position.set(p.x, p.y, z + 0.075); g.add(rot); this.rotors.push(rot);
      const e = this.plen, top = D.two ? D.tall - 0.07 : e.y; B.add(pipe([[p.x + s * R * 0.75, p.y + 0.02, z + 0.045], [clamp(p.x + s * 0.05, -D.wide + 0.02, D.wide - 0.02), p.y + 0.09, z + 0.06], [clamp(p.x + s * 0.02, -D.wide + 0.03, D.wide - 0.03), (p.y + top) / 2, D.half + 0.10], [e.x + (D.two ? s * 0.10 : 0.10), top + (D.two ? 0 : 0.03), D.half + 0.10], [e.x, e.y, D.half + 0.045]], 0.021, 14, 44), fx('plasticBlue'));
      B.add(pipe([[p.x, p.y, z - 0.055], [p.x, p.y - 0.01, z - 0.085], [q.tail.x, q.tail.y, z - 0.09]], 0.022, 14, 14), ht('galv')); q.tail = V(q.tail.x, q.tail.y, z - 0.09); if (q.i === 0) this.inlet = V(p.x, p.y, z + 0.085); }); }, D.two ? V(0, -0.2, 1) : V(1, -0.1, 0.3), 0.46);
  }
  sump() {
    const D = this.D, y0 = -this.sy, y1 = -this.yb - 0.001, w = D.cc + 0.006, wb = w * 0.72, h = D.half - 0.002, t = 0.0035; this.part('sump', (B) => { const o = [[-wb, y0], [wb, y0], [w, y1], [-w, y1]], i = [[-wb + t, y0 + t], [wb - t, y0 + t], [w - t, y1], [-w + t, y1]], M = sh('blackOxide'); B.add(walls(o, -h, h, [2]), M); for (const c of caps(o, -h, h)) B.add(c, M); B.add(walls(i, -h + t, h - t, [2], true), M); for (const c of caps(i, -h + t, h - t, true)) B.add(c, M); B.add(cyl(0.010, 0.008, 6), fx('brass'), 0, y0 - 0.003, -h * 0.6); for (let k = 0; k <= D.m; k++) for (const s of [-1, 1]) B.bolt('cap', s * (w + 0.001), y1 - 0.010, clamp((D.m / 2 - k) * D.P, -h + 0.012, h - 0.012), [s, 0, 0], 0.007, 'steel'); B.add(cyl(0.032, 0.075, 26), fx('white'), w * 0.92 + 0.022, (y0 + y1) / 2 - 0.0, h * 0.35, 0, 0, Z); }, V(0, -1, 0), min(0.24, AXIS - this.sy - 0.06));
  }
  fly() { const D = this.D, z = -(D.half + 0.043); this.part('fly', (_, g) => { const w = (this.flyG = new THREE.Group()), B = new Builder(), R = D.fly; B.add(sleeve(R * 0.62, R - 0.006, -0.013, 0.013, 56), mv('steel'), 0, 0, 0, Z); B.add(ext(poly(Array.from({ length: 40 }, (_, i) => [R * 0.63 * cos((i / 40) * 2 * PI), R * 0.63 * sin((i / 40) * 2 * PI)]), Array.from({ length: 6 }, (_, i) => hole(R * 0.40 * cos((i / 6) * 2 * PI), R * 0.40 * sin((i / 6) * 2 * PI), R * 0.11))), 0.014, 0.001), mv('machined')); B.add(gear(96, R, R - 0.004, R - 0.007, 0.010), mv('blackOxide'), 0, 0, 0.006); B.add(cyl(0.040, 0.040, 30), mv('machined'), 0, 0, -0.018, Z); for (let i = 0; i < 6; i++) B.bolt('hex', 0.028 * cos((i / 6) * 2 * PI), 0.028 * sin((i / 6) * 2 * PI), 0.008, [0, 0, 1], 0.009, 'blackOxide'); B.add(rbox(0.006, R * 0.22, 0.0015, 0.0004), mv('white'), 0, R * 0.80, -0.0138); B.build(w); w.position.z = z; g.add(w); }, V(0, 0, -1), 0.18); }
  stand() {
    const D = this.D, B = new Builder(), x = D.cc + 0.055, z = D.half - 0.01, y = max(0.1, AXIS - this.yb * 0.4), M = 'graphite'; for (const s of [-1, 1]) { B.add(rbox(0.06, 0.05, 2 * z + 0.20, 0.006), M, s * x, 0.045, 0); for (const e of [-1, 1]) { B.beam([s * x, 0.06, e * z * 0.82], [s * x, y - 0.03, e * z * 0.82], 0.045, 0.045, M); B.add(cyl(0.024, 0.026, 20), 'rubber', s * x, y - 0.018, e * z * 0.82); B.beam([s * x, y, e * z * 0.82], [s * (D.cc + 0.004), y, e * z * 0.82], 0.040, 0.012, 'steel'); B.bolt('hex', s * x, y + 0.006, e * z * 0.82, [0, 1, 0], 0.016, 'steel'); B.add(cyl(0.028, 0.02, 20), 'rubber', s * x, 0.010, e * (z + 0.06)); } } for (const e of [-1, 1]) B.beam([-x, 0.09, e * z * 0.82], [x, 0.09, e * z * 0.82], 0.045, 0.035, M); const g = B.build(); this.root.add(g); this.standG = g;
  }
  // Burning gas, seen when the engine is opened up in X-ray or cutaway
  gas() { const n = this.cyl.length; this.flame = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 24), new THREE.MeshBasicMaterial({ name: 'glass', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }), n); this.flame.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); this.flame.frustumCulled = false; this.flame.renderOrder = 5; this.flame.userData.noPick = true; this.flame.raycast = () => {}; this.flame.visible = false; this.core.add(this.flame); }

  // --- views ---
  mode(o) { Object.assign(this.cut, o); dressAll(this.cut); }
  setOff(off, now = false) { for (const p of this.parts.values()) { const was = p.off; p.off = off.has(p.key); if (now) p.k = p.off ? 1 : 0; void was; } this.moved = true; }
  // The plane that slices it: across the crank at u, or along it, in world space
  slice(axis, u) { const n = axis === 'z' ? V(0, 0, -1) : V(-1, 0, 0), p = axis === 'z' ? V(0, AXIS, u * this.D.half) : V(u * this.D.cc, AXIS, 0); this.root.updateWorldMatrix(true, false); n.transformDirection(this.root.matrixWorld); this.cut.plane.setFromNormalAndCoplanarPoint(n, p.applyMatrix4(this.root.matrixWorld)); this.cut.n.value.copy(n); }
  // Closed up, nothing inside can be seen, so it is not drawn
  get open() { return this.cut.on || this.cut.xray || this.explode > 0.001 || this.homes.some((p) => p.k > 0.001 && /^(head|cam|sump|valves|fly|timing)/.test(p.key)); }
  frame(sim, dt) {
    if (!this.G) { this.G = sim.G; this.lobes(sim); } let move = false;
    for (const p of this.homes) { const to = p.off ? 1 : 0; if (p.k !== to) { p.k = to > p.k ? min(1, p.k + dt * 2.4) : max(0, p.k - dt * 2.4); move = true; } const e = p.k * p.k * (3 - 2 * p.k), d = p.far * this.explode + e * 0.42; if (p.d !== d) { p.d = d; p.group.position.copy(p.dir).multiplyScalar(d); move = true; } p.group.visible = p.k < 1; }
    const phi = sim.phi, open = this.open, D = this.D; this.core.position.y = AXIS + clamp(sim.y || 0, -0.02, 0.02); this.core.rotation.z = -clamp(sim.roll || 0, -0.06, 0.06); if (open !== this.shut) { this.shut = open; this.inside.visible = open; move = true; }
    const th = -phi * RAD, turns = (sim.cycles % 100) * 720 + phi; this.flyG.rotation.z = th; for (const w of this.wheels) w.w.rotation.z = -turns * RAD * w.k; for (const s of this.sprockets) s.s.rotation.z = -turns * RAD * s.k;
    const m = this.m || (this.m = new THREE.Matrix4()), Q = this.q || (this.q = new THREE.Quaternion()), s3 = this.s3 || (this.s3 = V()), v3 = this.v3 || (this.v3 = V());
    for (const b of this.belts) { const n = b.im.count; for (let i = 0; i < n; i++) { const [x, y, a] = b.path.at((b.path.length * i) / n + turns * RAD * b.r); m.compose(v3.set(x + 0.0042 * cos(a), y + 0.0042 * sin(a), b.z), Q.setFromAxisAngle(s3.set(0, 0, 1), a), s3.set(1, 1, 1)); b.im.setMatrixAt(i, m); } b.im.instanceMatrix.needsUpdate = true; }
    if (this.rotors) for (const r of this.rotors) r.rotation.z -= min(0.9, (sim.Nt || 0) * dt * 0.02); if (this.fan && sim.Tc > 355) { this.fan.rotation.z -= dt * 22; }
    if (open) {
      this.crankG.rotation.z = th; for (const c of this.cyl) { const a = sim.at(sim.cyl[c.i]) * RAD, y = sim.G.pinHeight(a), q = this.slugs[c.i]; q.pis.position.y = q.rod.position.y = y; q.rod.rotation.z = Math.asin((D.r * sin(a)) / D.l); }
      for (const b of this.banks) { for (const s of ['I', 'E']) b.cam[s].cam.rotation.z = th / 2; for (const k of b.vk) { let i = 0; for (const c of k.mine) { const L = sim.liftsOf(sim.cyl[c.i])[k.s] || 0; for (const e of [-1, 1]) { m.makeTranslation(k.x, this.roof - L, c.z + e * D.b * 0.215).premultiply(b.m); k.im.setMatrixAt(i, m); m.makeScale(1, max(0.2, 1 - L / k.spH) * k.spH, 1).setPosition(k.x, k.sp0, c.z + e * D.b * 0.215).premultiply(b.m); k.coil.setMatrixAt(i++, m); } } k.im.instanceMatrix.needsUpdate = k.coil.instanceMatrix.needsUpdate = true; } }
    }
    const lit = open && (this.cut.on || this.cut.xray) && this.explode < 0.001 && sim.turning; this.flame.visible = lit; if (lit) { const col = this.flame.instanceColor; for (const c of this.cyl) { const x = sim.cyl[c.i], a = sim.at(x) * RAD, y0 = sim.G.pinHeight(a) + D.crown, y1 = this.roof, heat = x.hw.piston ? clamp((x.T - 800) / 1700, 0, 1) : 0, h = max(0.001, y1 - y0); m.makeScale(D.b * 0.485, h, D.b * 0.485).setPosition(0, y0 + h / 2, c.z).premultiply(c.b.m); this.flame.setMatrixAt(c.i, m); col.setXYZ(c.i, heat * 1.6, heat * heat * 0.75, heat ** 3 * 0.25); } this.flame.instanceMatrix.needsUpdate = col.needsUpdate = true; }
    const glow = clamp((sim.Tx - 740) / 330, 0, 1.4), g = round(glow * 40); if (g !== this.glowQ) { this.glowQ = g; for (const x of hot(this.cut)) { x.emissive.setRGB(1, 0.07 + 0.13 * glow, 0.01); x.emissiveIntensity = glow * glow * 2.2; } move = true; } return move;
  }
  dispose() { this.root.removeFromParent(); this.root.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.dispose?.(); } }); this.flame.material.dispose(); freeCut(this.cut); }
}
