// Engines with several cylinders, part by part: inline-4, V6, V8 and the generator's diesel four.
// Every cylinder is the test engine's cylinder, repeated along the crankshaft and leaned over with its bank,
// so pistons, rods, valves and chain drive are the same tested shapes. Metres, crankshaft on z, front at +z.
// A bank's own parts are drawn upright and tilted into place, which keeps every measurement readable.
import * as THREE from 'three';
import { PI, V, box, rbox, cyl, torus, turned, ext, poly, hole, pipe, roundRect } from '../core/geo.js';
import { SPEC, geometry } from './physics.js';
import { M4, inward, drilledBox, patchSurface, sleeve, duct, inset, gear, loopPath } from './shapes.js';
import * as E from './singleParts.js';
import { extras as dieselExtras } from './dieselParts.js';

const { B, sh, fx, mv, ht, D, DECK, VY, CAM, CHAINZ, R19, BELTZ, PULLEY, arcPts } = E, Z = PI / 2, RAD = PI / 180;
const RB = SPEC.bore / 2, T = SPEC.valve.tilt, VX = SPEC.valve.x, S = Math.sin(T), C = Math.cos(T), YC = D - Math.sqrt(SPEC.dome ** 2 - RB ** 2), PY = D + 0.034;
const N = [0, 0, 1], U = [0, 1, 0], DN = [0, -1, 0], BACK = [0, 0, -1];
export const STEP = 0.014;                                   // how far apart the two chains of a V engine run
export const plugAt = { p: [0.0020, D + 0.0112, -0.0145], d: [0, 1, 0] };
const LAY = { 1: { P: 0.100, stag: 0, pin: 0.0158, web: 0.0185, rad: 0.026 }, V6: { P: 0.106, stag: 0.033, pin: 0.0290, web: 0.0105 }, V8: { P: 0.106, stag: 0.026, pin: 0.0255, web: 0.0125 } };

// Turns a point of an upright bank into engine space.
export const lean = (deg, [x, y, z = 0]) => { const a = deg * RAD, c = Math.cos(a), s = Math.sin(a); return [x * c + y * s, y * c - x * s, z]; };
const under = (b, m) => ({ add: (g, k, x = 0, y = 0, z = 0, a = 0, c = 0, e = 0) => b.addM(g, k, m.clone().multiply(M4(x, y, z, a, c, e))), addM: (g, k, q) => b.addM(g, k, m.clone().multiply(q)) });
const bake = (g, m) => { g.traverse((o) => { if (o.isMesh) o.geometry.applyMatrix4(m); }); return g; };
const pathOf = (pts) => new THREE.Path(pts.map(([x, y]) => new THREE.Vector2(x, y)));

// Where everything sits for one engine.
export function layout(spec) {
  const banks = spec.lean.length, n = spec.n, m = n / banks, L = LAY[banks === 1 ? 1 : n === 6 ? 'V6' : 'V8'], { P, stag } = L, zf = (m / 2) * P + stag / 2 + 0.013, F = zf - 0.070, e = (banks - 1) * STEP;
  const zp = (k) => ((m - 1) / 2 - k) * P, throwOf = (i) => (banks > 1 ? i >> 1 : i), zo = (b) => (banks > 1 ? (b ? -1 : 1) * stag / 2 : 0);
  const cyl_ = spec.off.map((off, i) => { const b = spec.bank[i]; return { i, b, z: zp(throwOf(i)) + zo(b), pin: spec.lean[b] - off, k: throwOf(i) }; }), HL = (m / 2) * P + 0.013;
  const side = (b) => (spec.lean[b] < 0 ? -1 : 1), pump = banks > 1 ? { x: -0.150, y: -0.025, r: E.PUMP.r } : E.PUMP;
  return { ...L, spec, banks, n, m, zf, F, e, HL, zp, zo, side, cyl: cyl_, lean: spec.lean, of: (b) => cyl_.filter((c) => c.b === b), mains: Array.from({ length: m + 1 }, (_, j) => (j - m / 2) * P), bounds: (b) => Array.from({ length: m + 1 }, (_, j) => (j - m / 2) * P + zo(b)), towers: (b) => Array.from({ length: m + 1 }, (_, j) => (j - m / 2) * P + zo(b) + (j === m ? -0.0165 : 0.0165)), pump, belt: loopPath([[0, 0, PULLEY], [pump.x, pump.y, pump.r]]), diesel: !!spec.diesel, G: geometry(SPEC) };
}

// ---- castings ----
const block = (L) => () => B((b) => {
  const I = sh('castIron'), { zf, F } = L, len = zf * 2;
  for (let k = 0; k < L.banks; k++) {
    const a = L.lean[k], u = under(b, M4(0, 0, 0, 0, 0, -a * RAD)), zo = L.zo(k), z0 = zo - L.HL, z1 = zo + L.HL, cs = L.of(k), bolts = L.bounds(k).flatMap((z) => [-1, 1].map((x) => [x * 0.056, z, 0.0054]));
    drilledBox(u, I, [-0.068, 0.068], [0.092, DECK], [z0, z1], { py: [...cs.map((c) => [0, c.z, RB]), ...bolts], ny: cs.map((c) => [0, c.z, RB]) });
    for (const c of cs) { u.add(inward(turned([[RB, 0.092], [RB, DECK]], 52)), sh('honed'), 0, 0, c.z); u.add(inward(sleeve(RB + 0.0045, 0.0494, 0.122, DECK - 0.010, 44)), I, 0, 0, c.z); }
    for (const [x, z] of bolts) u.add(inward(sleeve(0, 0.0054, DECK - 0.055, DECK, 10)), I, x, 0, z);
    for (const s of [-1, 1]) {
      const outer = L.banks === 1 || s === L.side(k); if (!outer) continue;
      for (const z of L.bounds(k)) u.add(rbox(0.010, 0.10, 0.009, 0.003), I, s * 0.071, 0.165, z * 0.985); u.add(rbox(0.010, 0.010, L.HL * 2 - 0.01, 0.003), I, s * 0.071, 0.212, zo);
      for (const c of cs) u.add(turned([[0, 0], [0.016, 0], [0.016, 0.003], [0.013, 0.0035], [0.012, 0.001], [0, 0.0008]], 22), sh('steel'), s * 0.0682, 0.155, c.z, 0, 0, -s * Z);
    }
  }
  // Crankcase: side walls, a bulkhead at every main bearing, end plates
  const v = L.banks > 1, a = L.lean[0], pt = (x, y) => lean(v ? Math.abs(a) : 0, [x, y]).slice(0, 2), O = pt(0.068, 0.0925), q = pt(0.0475, 0.0925), arc = arcPts(0.0286, PI, 0, 18);
  const wall = v ? [[0.084, 0], [0.095, 0], O, q] : [[0.084, 0], [0.095, 0], [0.095, 0.055], [0.068, 0.0921], [0.0475, 0.0921], ...arcPts(0.084, 0.969, 0, 14)];
  for (const s of [-1, 1]) b.add(ext(poly(wall.map(([x, y]) => [x * s, y])), len - 0.004, 0), I);
  if (v && Math.abs(a) >= 40) { const w = pt(-0.068, 0.0925), x = pt(-0.0475, 0.0925); b.add(ext(poly([[-w[0], w[1]], [-x[0], x[1]], [x[0], x[1]], [w[0], w[1]]]), len - 0.004, 0), I); }
  const top = (h) => { if (!v) return h > 0.08 ? [[0.095, 0], [0.095, 0.055], [0.068, 0.0921], [-0.068, 0.0921], [-0.095, 0.055], [-0.095, 0]] : [[0.095, 0], [0.095, 0.055], [0.068, 0.0921], [-0.068, 0.0921], [-0.095, 0.055], [-0.095, 0]]; const A = pt(0.0685, h); return [[0.095, 0], A, [0, h / Math.cos(a * RAD)], [-A[0], A[1]], [-0.095, 0]]; };
  L.mains.forEach((z, j) => { const end = j === 0 || j === L.m; b.add(ext(poly([...top(0.074), ...arc]), 0.022, 0), I, 0, 0, z); if (end) { const s = j ? 1 : -1, z0 = z + s * 0.011, z1 = s * zf; b.add(ext(poly([...top(0.0922), ...arc]), Math.abs(z1 - z0), 0), I, 0, 0, (z0 + z1) / 2); } });
  for (const s of [-1, 1]) for (const z of [-L.mountZ, L.mountZ]) b.add(rbox(0.034, 0.022, 0.034, 0.004), I, s * 0.107, 0.0115, z);
  // Bracket for the water pump
  const { x, y } = L.pump, br = v ? [[-0.086, 0.002], [-0.110, 0.014], [-0.135, 0.032], [-0.162, 0.030], [-0.199, 0.004], [-0.199, -0.020], [-0.172, -0.080], [-0.144, -0.079], [-0.118, -0.046], [-0.108, -0.004]] : [[-0.064, 0.13], [-0.064, 0.062], [-0.11, 0.048], [-0.150, 0.052], [-0.176, 0.092], [-0.170, 0.115], [-0.142, 0.152], [-0.108, 0.150]];
  b.add(ext(poly(br), 0.014 + L.e, 0.0015), I, 0, 0, 0.062 + F + L.e / 2); if (!v) b.add(cyl(0.011, 0.05, 18), I, -0.090, 0.14, 0.045 + F, 0, 0, Z); void x; void y;
  // Rear plate for the starter motor
  b.add(ext(poly([[0.05, 0.088], [0.05, 0.04], [0.06, 0.0], [0.088, -0.050], [0.086, -0.115], [0.120, -0.132], [0.154, -0.110], [0.156, -0.060], [0.12, 0.01], [0.092, 0.055]], [hole(0.120, -0.084, 0.0165)]), 0.007, 0.001), I, 0, 0, -0.0735 - F);
});
const bedplate = (L) => () => B((b) => {
  const I = sh('castIron'), p = poly([[-0.095, 0], [-0.095, -0.045], [0.095, -0.045], [0.095, 0], ...arcPts(0.0286, 0, -PI, 18)]);
  L.mains.forEach((z, j) => { const s = j === 0 ? -1 : j === L.m ? 1 : 0, ends = s ? [z - s * 0.011, s * L.zf] : [z - 0.011, z + 0.011]; b.add(ext(p, Math.abs(ends[1] - ends[0]), 0), I, 0, 0, (ends[0] + ends[1]) / 2); });
  for (const s of [-1, 1]) { b.add(box(0.011, 0.045, L.zf * 2 - 0.006), I, s * 0.0895, -0.0225, 0); b.add(box(0.014, 0.010, L.zf * 2 - 0.004), I, s * 0.102, -0.040, 0); }
  const z = 0.044 + L.F; b.add(pipe([[0.035, -0.03, z], [0.034, -0.05, z - 0.01], [0.022, -0.085, z - 0.06], [0.018, -0.108, 0.010]], 0.005, 12), fx('steel')); b.add(turned([[0, -0.006], [0.017, -0.006], [0.019, 0], [0.012, 0.006], [0, 0.008]], 24), fx('brass'), 0.018, -0.114, 0.010);
});
const sump = (L) => () => B((b) => {
  const G = sh('graphite'), d = L.zf * 2, ring = (w, h, r, iw, ih) => { const o = roundRect(w, h, r); o.holes.push(new THREE.Path(roundRect(iw, ih, 0.009).getPoints(8).reverse())); return o; };
  b.add(ext(ring(0.190, d, 0.012, 0.180, d - 0.010), 0.082, 0), G, 0, -0.090, 0, Z); b.add(ext(roundRect(0.190, d, 0.012), 0.005, 0.001), G, 0, -0.1325, 0, Z); b.add(ext(ring(0.218, d, 0.006, 0.180, d - 0.010), 0.005, 0), G, 0, -0.0478, 0, Z);
  for (let k = -2; k <= 2; k++) b.add(rbox(0.004, 0.006, d - 0.03, 0.0015), G, k * 0.032, -0.137, 0);
  const nz = Math.round(d / 0.05); for (const s of [-1, 1]) for (let k = 1; k < nz; k++) b.add(rbox(0.004, 0.070, 0.006, 0.0015), G, s * 0.0965, -0.092, -d / 2 + (k * d) / nz);
  b.add(cyl(0.013, 0.010, 20), G, 0.098, -0.118, 0.022, 0, 0, Z);
});
export const sumpBolts = (L) => { const k = Math.max(2, Math.round((L.zf * 2) / 0.13)), out = []; for (let i = 0; i <= k; i++) for (const s of [-1, 1]) out.push([s * 0.102, -0.0505, -(L.zf - 0.018) + (i / k) * 2 * (L.zf - 0.018), DN]); return out; };
const gasket = (L, k) => () => B((b) => {
  const zo = L.zo(k), s = roundRect(0.136, L.HL * 2, 0.006, 0, 0); for (const c of L.of(k)) s.holes.push(hole(0, c.z - zo, RB + 0.0008)); for (const z of L.bounds(k)) for (const x of [-1, 1]) s.holes.push(hole(x * 0.056, z - zo, 0.006));
  b.add(ext(s, 0.0012, 0, 32), fx('copper'), 0, DECK + 0.0006, zo, Z); for (const c of L.of(k)) b.add(torus(RB + 0.0012, 0.0007, 48, 8), fx('steel'), 0, DECK + 0.0006, c.z, Z);
});
const headPart = (L, k) => () => B((b) => {
  const A = sh('castAlu'), floor = D + 0.058, zo = L.zo(k), z0 = zo - L.HL, z1 = zo + L.HL, cs = L.of(k), sI = -L.side(k), sE = -sI, bolts = L.bounds(k).flatMap((z) => [-1, 1].map((x) => [x * 0.056, z, 0.0054]));
  const pI = cs.map((c) => [c.z, PY, 0.0145]), pE = cs.map((c) => [c.z, PY, 0.0125]), nz = [[sI * 0.030, D + 0.024, 0.0085]];
  drilledBox(b, A, [-0.068, 0.068], [D, floor], [z0, z1], { ny: [...cs.map((c) => [0, c.z, RB]), ...bolts], [sI < 0 ? 'nx' : 'px']: pI, [sE < 0 ? 'nx' : 'px']: pE, nz });
  const at = (z) => M4(0, 0, z), dome = SPEC.dome;
  for (const c of cs) {
    const u = under(b, at(c.z)), vI = V(sI * VX, VY, 0), vE = V(sE * VX, VY, 0), pl = V(plugAt.p[0], 0, plugAt.p[2]);
    u.add(patchSurface((s, v, p) => { const r = RB * v, a = s * PI * 2; p.set(r * Math.cos(a), YC + Math.sqrt(dome * dome - r * r), r * Math.sin(a)); }, 72, 26, (p) => p.distanceTo(vI) < 0.0158 || p.distanceTo(vE) < 0.0134 || Math.hypot(p.x - pl.x, p.z - pl.z) < 0.0066), A);
    for (const [s, rv, rp] of [[sI, SPEC.valve.rI, 0.0145], [sE, SPEC.valve.rE, 0.0125]]) {
      const til = M4(s * VX, VY, 0, 0, 0, -s * T);
      u.addM(turned([[rp, 0.0052], [rp, 0.0032], [rv - 0.0006, 0.0004], [rv + 0.0012, -0.0004], [rv + 0.0016, 0.0052], [rp, 0.0052]], 32), sh('steel'), til);
      const pt = (d) => [s * (VX + S * d), VY + C * d, 0], cv = new THREE.CatmullRomCurve3([pt(0.003), pt(0.010), pt(0.019), [s * 0.040, PY - 0.0005, 0], [s * 0.054, PY, 0], [s * 0.0681, PY, 0]].map((p) => V(...p)), false, 'centripetal');
      u.add(inward(new THREE.TubeGeometry(cv, 30, rp, 22)), A);
      u.addM(turned([[0.0031, 0.024], [0.0050, 0.026], [0.0056, 0.034], [0.0056, 0.057], [0.0031, 0.057], [0.0031, 0.024]], 14), fx('brass'), til); u.addM(sleeve(0.0032, 0.0115, 0.0485, 0.0515, 20), fx('steel'), til); u.addM(sleeve(0.0172, 0.0208, 0.080, 0.096, 28), A, til);
      for (const z of [-1, 1]) u.addM(rbox(0.012, 0.030, 0.012, 0.002), A, til.clone().multiply(M4(0, 0.076, z * 0.0235)));
      const f = roundRect(0.064, 0.042, 0.012); f.holes.push(hole(0, 0, rp)); u.add(ext(f, 0.005, 0, 20), A, s * 0.0705, PY, 0, 0, Z);
    }
    // Well for the plug or injector, with a tube that carries it up past the camshafts
    u.add(turned([[0.0112, 0.049], [0.0112, 0.019], [0.0070, 0.019], [0.0070, -0.004]], 20), A, ...plugAt.p); u.add(sleeve(0.0113, 0.0128, D + 0.056, D + 0.158, 22), fx('steel'), plugAt.p[0], 0, plugAt.p[2]);
    u.add(inward(rbox(0.018, 0.022, 0.040, 0.003)), A, 0, D + 0.038, 0.026);
  }
  for (const s of [-1, 1]) {
    b.add(rbox(0.018, 0.007, L.HL * 2, 0.002), A, s * 0.077, D + 0.058, zo); b.add(rbox(0.006, 0.026, L.HL * 2, 0.002), A, s * 0.083, D + 0.071, zo); b.add(rbox(0.160, 0.026, 0.005, 0.002), A, 0, D + 0.071, zo + s * (L.HL - 0.0027));
    for (const z of coverZ(L, k)) b.add(rbox(0.018, 0.008, 0.018, 0.003), A, s * 0.092, D + 0.080, z);
  }
  const y0 = D + 0.057, t = [[-0.079, y0], [0.079, y0], [0.079, CAM.y], ...arcPts(0.0131, 0, -PI, 12, CAM.x, CAM.y), [0.030, CAM.y], [0.018, CAM.y - 0.03], [-0.018, CAM.y - 0.03], [-0.030, CAM.y], ...arcPts(0.0131, 0, -PI, 12, -CAM.x, CAM.y), [-0.079, CAM.y]];
  for (const z of L.towers(k)) b.add(ext(poly(t), 0.011, 0), A, 0, 0, z);
  b.add(sleeve(0.0085, 0.0125, 0, 0.018, 24), A, sI * 0.030, D + 0.024, z0, -Z);
});
const coverZ = (L, k) => [-1, 0, 1].map((j) => L.zo(k) + j * (L.HL - 0.026));
const camCover = (L, k) => () => B((b) => {
  const G = sh(L.diesel ? 'castAlu' : 'graphite'), y = D + 0.0842, zo = L.zo(k), d = L.HL * 2, o = [[0.086, 0], [0.086, 0.050], [0.080, 0.066], [0.066, 0.075], [-0.066, 0.075], [-0.080, 0.066], [-0.086, 0.050], [-0.086, 0]], n = [[-0.082, 0], [-0.082, 0.049], [-0.077, 0.063], [-0.065, 0.071], [0.065, 0.071], [0.077, 0.063], [0.082, 0.049], [0.082, 0]];
  b.add(ext(poly([...o, ...n]), d - 0.001, 0), G, 0, y, zo); b.add(ext(poly(o, [-1, 1].map((s) => hole(s * CAM.x, CAM.y - y, 0.0150))), 0.004, 0, 24), G, 0, y, zo + d / 2 - 0.0025); b.add(ext(poly(o), 0.004, 0), G, 0, y, zo - d / 2 + 0.0025);
  for (const s of [-1, 1]) { for (const z of coverZ(L, k)) b.add(rbox(0.018, 0.007, 0.018, 0.003), G, s * 0.092, y + 0.0035, z); for (const j of [0, 1, 2]) b.add(rbox(0.004, 0.005, d - 0.05, 0.0015), sh('machined'), s * (0.030 + j * 0.011), y + 0.0765, zo); }
  for (const c of L.of(k)) { b.add(turned([[0.0135, 0], [0.0185, 0], [0.0185, 0.005], [0.0135, 0.007], [0.0135, 0]], 26), sh('rubber'), plugAt.p[0], y + 0.0735, c.z + plugAt.p[2]); }
  if (k === 0) { const x = 0.052, z = zo + L.HL - 0.045; b.add(cyl(0.019, 0.010, 28), G, x, y + 0.078, z); b.add(turned([[0, 0.012], [0.017, 0.012], [0.018, 0.010], [0.018, 0], [0, 0]], 28), sh('plasticAmber'), x, y + 0.083, z); b.add(rbox(0.022, 0.006, 0.006, 0.002), sh('plasticAmber'), x, y + 0.097, z); }
});
const camLadder = (L, k) => () => B((b) => {
  const A = sh('castAlu'), t = [[0.079, CAM.y], [0.076, CAM.y + 0.014], [-0.076, CAM.y + 0.014], [-0.079, CAM.y], ...arcPts(0.0131, PI, 0, 12, -CAM.x, CAM.y), ...arcPts(0.0131, PI, 0, 12, CAM.x, CAM.y)], z = L.towers(k), a = z[0], c = z.at(-1);
  for (const q of z) b.add(ext(poly(t), 0.011, 0), A, 0, 0, q); for (const s of [-1, 1]) b.add(rbox(0.005, 0.008, c - a, 0.0015), A, s * 0.0185, CAM.y + 0.0092, (a + c) / 2);
});
// The V engines have one cover over both chains, so its outline follows both banks.
export function coverShape(L) {
  if (L.banks === 1) return { pts: E.COVER, bolts: E.COVERBOLTS };
  const a = L.lean.find((v) => v > 0), r = (x, y) => lean(a, [x, y]).slice(0, 2), right = [r(0.069, 0.06), r(0.082, 0.16), r(0.108, 0.29), r(0.108, D + 0.150), r(0.088, D + 0.176), r(-0.088, D + 0.176), r(-0.108, D + 0.150), r(-0.108, 0.29), r(-0.082, 0.165)], mir = ([x, y]) => [-x, y];
  return { pts: [[-0.070, -0.055], [0.070, -0.055], ...right, [0, a > 40 ? 0.128 : 0.172], ...right.slice().reverse().map(mir)], bolts: [[-0.058, -0.045], [0.058, -0.045], r(0.068, 0.13), mir(r(0.068, 0.13)), r(0.094, 0.34), mir(r(0.094, 0.34)), r(-0.094, 0.34), mir(r(-0.094, 0.34))] };
}
const timingCover = (L) => () => B((b) => {
  const A = sh('castAlu'), { pts, bolts } = coverShape(L), e = L.e, rim = poly(pts); rim.holes.push(pathOf(inset(pts, 0.006).reverse()));
  b.add(ext(rim, 0.035 + e, 0), A, 0, 0, 0.0876 + e / 2); b.add(ext(poly(pts, [hole(0, 0, 0.017)]), 0.005, 0.001), A, 0, 0, 0.1066 + e); b.add(sleeve(0.0155, 0.021, 0, 0.004, 32), sh('rubber'), 0, 0, 0.1085 + e, Z);
  for (const [x, y] of bolts) b.add(cyl(0.0085, 0.037 + e, 18), A, x, y, 0.0896 + e / 2, Z);
  for (const a of L.lean) { const u = under(b, M4(0, 0, 0, 0, 0, -a * RAD)); for (const s of [-1, 1]) { u.add(torus(E.R38 + 0.005, 0.0022, 40, 6), A, s * CAM.x, CAM.y, 0.1088 + e); } u.add(rbox(0.005, 0.20, 0.005, 0.002), A, 0.030, 0.17, 0.1085 + e); u.add(rbox(0.005, 0.20, 0.005, 0.002), A, -0.030, 0.17, 0.1085 + e); }
});

// ---- moving parts ----
const cam = (L, k) => () => B((b) => { // one shaft, a lobe over every cylinder of the bank, each turned to its place in the firing order
  const M = mv('machined'), z0 = L.towers(k)[0] - 0.010, z1 = L.F + CHAINZ + k * STEP - 0.0065, prof = E.camProfile();
  b.add(cyl(0.0100, z1 - z0, 24), mv('steel'), 0, 0, (z0 + z1) / 2, Z); for (const z of L.towers(k)) b.add(cyl(0.0126, 0.014, 28), M, 0, 0, z, Z);
  for (const c of L.of(k)) b.add(ext(poly(prof), 0.015, 0), M, 0, 0, c.z, 0, 0, (L.spec.off[c.i] / 2) * RAD);
  b.add(cyl(0.0165, 0.003, 28), M, 0, 0, L.towers(k).at(-1) + 0.009, Z); b.add(box(0.003, 0.003, 0.010), mv('blackOxide'), 0, 0.0105, z1 - 0.004);
});
const crank = (L) => () => B((b) => {
  const M = mv('machined'), W = mv('blackOxide'), r = SPEC.stroke / 2, { F, e, zf } = L, edge = L.pin + L.web;
  const web = new THREE.Shape(); web.moveTo(0.029, r).absarc(0, r, 0.029, 0, PI, false).lineTo(-0.036, 0.004).absarc(0, 0, 0.072, PI * 1.12, PI * 1.88, false).lineTo(0.036, 0.004).closePath();
  for (let t = 0; t < L.m; t++) {
    const cs = L.cyl.filter((c) => c.k === t), z = L.zp(t), pins = [...new Set(cs.map((c) => ((c.pin % 360) + 360) % 360))];
    const ang = (d) => -d * RAD, spot = (d) => [r * Math.sin(d * RAD), r * Math.cos(d * RAD)];
    const p0 = ((cs[0].pin % 360) + 360) % 360, p1 = ((cs.at(-1).pin % 360) + 360) % 360;
    for (const [s, d] of [[1, p0], [-1, p1]]) b.add(ext(web, L.web, 0.0015, 22), W, 0, 0, z + s * (L.pin + L.web / 2), 0, 0, ang(d));
    if (pins.length === 1) b.add(cyl(0.0222, L.pin * 2 + 0.002, 36), M, ...spot(p0), z, Z);
    else { for (const [s, d] of [[1, p0], [-1, p1]]) b.add(cyl(0.0222, L.pin - 0.002, 36), M, ...spot(d), z + s * (L.pin / 2 + 0.002), Z); const mid = (((p0 - p1 + 540) % 360) - 180) / 2 + p1, h = new THREE.Shape(); h.absarc(0, 0.040, 0.0400, PI * 0.02, PI * 0.98, false); h.lineTo(-0.030, 0.012).lineTo(0.030, 0.012).closePath(); b.add(ext(h, 0.0080, 0.001, 20), W, 0, 0, z, 0, 0, ang(mid)); } // a flying web joins the two halves of a split pin
  }
  const ends = [-zf - 0.001]; for (let t = L.m - 1; t >= 0; t--) ends.push(L.zp(t) - edge, L.zp(t) + edge); ends.push(zf + 0.002); for (let i = 0; i < ends.length; i += 2) b.add(cyl(0.0246, ends[i + 1] - ends[i] + 0.002, 36), M, 0, 0, (ends[i] + ends[i + 1]) / 2, Z);
  b.add(cyl(0.0145, 0.044 + e, 32), M, 0, 0, 0.0905 + e / 2 + F, Z); b.add(box(0.004, 0.004, 0.02), W, 0, 0.0145, 0.108 + e + F); b.add(gear(22, 0.0232, 0.0205, 0.013, 0.0045), mv('steel'), 0, 0, 0.0800 + F);
  for (let k = 0; k < L.banks; k++) b.add(gear(19, R19 + 0.0018, R19 - 0.0022, 0.013, 0.0038), mv('steel'), 0, 0, CHAINZ + F + k * STEP, 0, 0, -L.lean[k] * RAD); E.mark(b, 0, 0.0165, CHAINZ + 0.0021 + F + (L.banks - 1) * STEP);
  b.add(cyl(0.036, 0.012, 40), M, 0, 0, -0.0765 - F, Z);
});
const mains = (L) => () => B((b) => { for (const z of L.mains) b.add(sleeve(0.0248, 0.0285, -0.0095, 0.0095, 36), fx('copper'), 0, 0, z, Z); });
const rings = () => { const g = new THREE.Group(); for (const q of [E.ring(0.0251, 0.0016, 0.5, 'chrome')(), E.ring(0.0195, 0.0016, 2.6, 'steel')(), E.oilRing()]) g.add(...q.children); return g; };

// ---- intake, fuel and exhaust ----
const flangeRun = (b, k, u, c, sI, up, r1, r0) => { // one intake runner: flange on the head, then a pipe
  const f = roundRect(0.064, 0.042, 0.012); f.holes.push(hole(0, 0, 0.0145)); u.add(ext(f, 0.007, 0, 20), k, sI * 0.0768, PY, c.z, 0, Z);
  for (const q of duct(up, r1, r0, 20, 30)) b.add(q, k);
};
export const throttleAt = (L) => (L.banks === 1 ? M4(-0.046, 0.014, 0) : M4(0, plenumY(L) - D - 0.046, L.zf - 0.176, 0, Z, 0)); // carries the test engine's throttle and filter to where this engine has them
export const plenumY = (L) => (L.lean[0] === 45 ? 0.374 : 0.392);
const intake = (L) => () => {
  const A = sh('castAlu'), y = D + 0.034, tm = throttleAt(L), g = B((b) => {
    for (const c of L.cyl) {
      const s = L.side(c.b), sI = -s, a = L.lean[c.b], u = under(b, M4(0, 0, 0, 0, 0, -a * RAD)), W = (x, yy) => lean(a, [sI * x, yy, c.z]);
      const way = L.banks === 1 ? [W(0.0733, y), W(0.095, y + 0.001), W(0.125, y + 0.008), W(0.150, y + 0.022), W(0.168, y + 0.030)] : [W(0.0733, y), W(0.088, y), W(0.104, y + 0.002), ...(L.lean[0] === 45 ? [[s * 0.066, 0.322, c.z], [s * 0.040, plenumY(L) - 0.018, c.z]] : [[s * 0.043, 0.325, c.z], [s * 0.036, plenumY(L) - 0.020, c.z]])];
      flangeRun(b, A, u, c, sI, way, 0.0180, 0.0145); u.add(cyl(0.0095, 0.020, 18), A, sI * 0.100, y + 0.020, c.z, 0, 0, -sI * E.INJ.a);
    }
    const len = L.HL * 2 - 0.010;
    if (L.banks === 1) { b.add(turned([[0, -len / 2], [0.026, -len / 2], [0.034, -len / 2 + 0.008], [0.034, len / 2 - 0.008], [0.026, len / 2], [0, len / 2]], 36), A, -0.186, y + 0.034, 0, Z); for (const z of [-0.14, -0.05, 0.05, 0.14]) b.add(torus(0.0342, 0.0024, 36, 8), A, -0.186, y + 0.034, z); }
    else { const h = plenumY(L); b.add(rbox(0.112, 0.060, L.zf * 2 - 0.030, 0.016), A, 0, h, 0); for (let i = -3; i <= 3; i++) b.add(rbox(0.004, 0.005, L.zf * 2 - 0.08, 0.0015), sh('machined'), i * 0.014, h + 0.031, 0); }
    const u = under(b, tm); u.add(turned([[0.0145, -0.012], [0.022, -0.012], [0.026, 0], [0.026, 0.006], [0.0225, 0.008], [0.0225, 0.036], [0.0245, 0.038], [0.0245, 0.050], [0.0185, 0.050], [0.0180, 0], [0.0145, -0.012]], 36), A, -0.164, y + 0.012, 0, 0, 0, Z);
    u.add(cyl(0.006, 0.056, 16), sh('steel'), -0.186, y + 0.012, 0, Z); u.add(cyl(0.016, 0.004, 24), sh('blackOxide'), -0.186, y + 0.012, 0.029, Z); u.add(rbox(0.030, 0.026, 0.014, 0.004), sh('plastic'), -0.186, y + 0.012, -0.032);
  });
  const hold = new THREE.Group(), flap = B((b) => b.add(cyl(0.0177, 0.0014, 32), mv('brass'))); hold.applyMatrix4(tm); flap.position.set(-0.186, y + 0.012, 0); hold.add(flap); g.add(hold); g.userData.flap = flap; return g;
};
const petrolInjector = (sI) => () => bake(E.injector(), sI < 0 ? M4() : M4(0, 0, 0, 0, PI));
const railAt = (sI) => [sI * (0.100 + Math.sin(E.INJ.a) * 0.066), E.INJ.p[1] + Math.cos(E.INJ.a) * 0.066];
const rail = (L, k) => () => B((b) => {
  const s = -L.side(k), [x, y] = railAt(s), cs = L.of(k), z0 = cs.at(-1).z - 0.030, z1 = cs[0].z + 0.022, m = M4(0, 0, 0, 0, 0, -s * E.INJ.a);
  b.add(cyl(0.0085, z1 - z0, 20), fx('steel'), x, y, (z0 + z1) / 2, Z); b.add(cyl(0.0095, 0.006, 20), fx('brass'), x, y, z1, Z); for (const c of cs) b.add(turned([[0.0060, -0.012], [0.0085, -0.012], [0.0085, 0.004], [0, 0.004]], 18), fx('steel'), x - s * Math.sin(E.INJ.a) * 0.008, y - Math.cos(E.INJ.a) * 0.008, c.z, 0, 0, -s * E.INJ.a); void m;
  for (const z of railBolts(L, k)) { b.beam([x, y, z], [x - s * 0.014, y - 0.040, z], 0.010, 0.004, fx('steel')); }
});
const railBolts = (L, k) => { const cs = L.of(k); return [(cs[0].z + cs[1].z) / 2, (cs.at(-1).z + cs.at(-2).z) / 2 - (cs.length === 2 ? 0.02 : 0)]; };
const coilPart = () => B((b) => { const at = plugAt.p, y = 0.150, A = (g, k, x, yy, z) => b.add(g, fx(k), at[0] + x, D + 0.0112 + yy, at[2] + z); // a pencil coil: the boot reaches down past the camshafts to the plug
  A(turned([[0.0062, 0.040], [0.0098, 0.040], [0.0102, y], [0.0062, y], [0.0062, 0.040]], 20), 'rubber', 0, 0, 0); A(rbox(0.034, 0.022, 0.030, 0.004), 'plastic', 0, y + 0.012, 0); A(rbox(0.016, 0.010, 0.016, 0.002), 'plasticGrey', 0, y + 0.014, 0.021); A(rbox(0.040, 0.004, 0.016, 0.0015), 'plastic', -0.026, y + 0.0045, 0); });
export const coilBolt = [plugAt.p[0] - 0.036, D + 0.0112 + 0.1565, plugAt.p[2], U];
export const tail = (L, k) => { const s = L.side(k), x = L.banks === 1 ? 0.205 : L.lean[0] === 45 ? 0.300 : 0.285; return [s * x, L.banks === 1 ? D + 0.46 : D + 0.42, -0.165 - L.F]; };
const manifold = (L, k) => () => B((b) => {
  const s = L.side(k), a = L.lean[k], H = ht('castIron'), P = ht('steel'), cs = L.of(k), u = under(b, M4(0, 0, 0, 0, 0, -a * RAD)), W = (x, y, z) => lean(a, [s * x, y, z]), cx = L.banks === 1 ? 0.122 : 0.116, cy = PY - (L.banks === 1 ? 0.030 : 0.012), t = tail(L, k), y = L.banks === 1 ? PY : PY - 0.04;
  for (const c of cs) { const f = roundRect(0.062, 0.038, 0.012); f.holes.push(hole(0, 0, 0.0125)); u.add(ext(f, 0.008, 0, 20), H, s * 0.0772, PY, c.z, 0, Z); for (const q of duct([W(0.0733, PY, c.z), W(0.090, PY, c.z), W(cx - 0.012, cy + 0.012, c.z - 0.008), W(cx, cy, c.z - 0.022)], 0.0165, 0.0125, 18, 20)) b.add(q, H); }
  const zl = cs.at(-1).z - 0.045, z0 = cs[0].z + 0.004, end = W(cx, cy, 0); for (const q of duct([W(cx, cy, z0), W(cx, cy, 0), W(cx, cy, zl)], 0.0215, 0.0175, 22, 24)) b.add(q, H);
  for (const q of duct([W(cx, cy, zl + 0.01), W(cx, cy, zl - 0.030), [(end[0] + t[0]) / 2, end[1] + 0.012, t[2] + 0.030], [t[0], Math.max(end[1], 0.09) + 0.045, t[2]], [t[0], y + 0.10, t[2]], [t[0], y + 0.15, t[2]]], 0.0190, 0.0155, 22, 44)) b.add(q, P);
  b.add(turned([[0.0155, 0.14], [0.030, 0.145], [0.038, 0.155], [0.038, 0.325], [0.030, 0.335], [0.0175, 0.34], [0.0175, 0.425], [0.0155, 0.425], [0.0155, 0.14]], 36), fx('steel'), t[0], y, t[2]); b.add(rbox(0.052, 0.010, 0.010, 0.002), fx('blackOxide'), t[0], y + 0.235, t[2] - 0.040);
});

// ---- cooling ----
export const radiator = (L) => ({ x: L.banks === 1 ? -0.300 : -0.250, z: -0.345 - L.F, w: L.banks === 1 ? 0.300 : 0.380 });
export const hosePaths = (L) => {
  const R = radiator(L), out = (k) => lean(L.lean[k], [L.side(k) * -0.030, D + 0.024, L.zo(k) - L.HL]), o = L.lean.map((_, k) => out(k)), top = [R.x + R.w / 2 - 0.045, 0.200, R.z + 0.050], P = L.pump, z = 0.082 + L.F + L.e, bot = [R.x - R.w / 2 + 0.040, -0.065, R.z + 0.050];
  const T_ = o.map((p, k) => { const q = [p[0], p[1], p[2] - 0.004], r = [p[0], p[1], p[2] - 0.030]; return k === 0 ? [q, r, [p[0] * 0.75 + top[0] * 0.25, (p[1] + top[1]) / 2 + 0.02, (p[2] + top[2]) / 2 + 0.02], [top[0], top[1], top[2] + 0.030], top] : [q, r, [p[0] * 0.6 + top[0] * 0.4, (p[1] + top[1]) / 2 + 0.01, (p[2] + top[2]) / 2 + 0.02], [top[0], top[1], top[2] + 0.034], [top[0], top[1], top[2] + 0.020]]; });
  const Bt = [[P.x - 0.053, P.y - 0.004, z], [P.x - 0.080, P.y - 0.006, z - 0.004], [Math.min(P.x - 0.13, bot[0] + 0.03), (P.y - 0.02) / 2 - 0.02, z - 0.06], [bot[0] - 0.020, -0.045, -0.05 - L.F * 0.3], [bot[0], -0.062, bot[2] + 0.09], bot];
  return { T: T_, B: Bt };
};
const hose = (paths) => () => B((b) => { for (const [i, p] of paths.entries()) { for (const g of duct(p, 0.0160, 0.0122, 18, 48)) b.add(g, fx('rubber')); const c = new THREE.CatmullRomCurve3(p.map((q) => V(...q)), false, 'centripetal'); for (const t of i ? [0.035] : [0.035, 0.965]) { b.addM(sleeve(0.0158, 0.0170, -0.0045, 0.0045, 28), fx('steel'), new THREE.Matrix4().compose(c.getPointAt(t), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), c.getTangentAt(t)), V(1, 1, 1))); } } });

// ---- the rig round the engine ----
export function buildRig(L, y0) {
  const g = new THREE.Group(), R = radiator(L), F = L.F, mz = L.mountZ;
  const main = B((b) => {
    b.add(rbox(0.86, 0.012, 0.94 + F * 0.8, 0.003), 'galv', -0.02, y0 + 0.006, -0.10);
    for (const s of [-1, 1]) {
      for (const z of [-mz, mz]) { b.add(cyl(0.017, 0.014, 24), 'rubber', s * 0.110, -0.0065, z); b.add(cyl(0.020, 0.004, 24), 'steel', s * 0.110, -0.0155, z); b.add(rbox(0.060, 0.012, 0.030, 0.003), 'yellow', s * 0.135, -0.0235, z); b.add(rbox(0.026, -y0 - 0.024, 0.026, 0.003), 'yellow', s * 0.176, (y0 - 0.020) / 2, z); b.bolt('hex', s * 0.176, y0 + 0.020, z + 0.030, [0, 1, 0], 0.012); }
      b.add(rbox(0.030, 0.014, mz * 2 + 0.04, 0.003), 'yellow', s * 0.176, -0.030, 0); b.add(rbox(0.05, 0.010, mz * 2 + 0.10, 0.003), 'yellow', s * 0.176, y0 + 0.012, 0);
    }
    b.add(rbox(0.20, 0.004, L.zf * 2 + 0.02, 0.002), 'steel', 0, y0 + 0.014, 0.01);
    // Radiator with electric fan
    const { x, z, w } = R; for (const y of [0.185, -0.075]) b.add(rbox(w + 0.010, 0.036, 0.056, 0.006), 'blackOxide', x, y, z); for (const s of [-1, 1]) { b.add(rbox(0.008, 0.25, 0.050, 0.002), 'blackOxide', x + (s * w) / 2, 0.055, z); b.add(rbox(0.020, -0.090 - y0, 0.040, 0.003), 'yellow', x + s * (w / 2 - 0.03), (y0 - 0.090) / 2, z); }
    b.add(box(w - 0.006, 0.226, 0.020), 'rubber', x, 0.055, z); for (let k = 0; k < 13; k++) b.add(box(w - 0.006, 0.0022, 0.040), 'castAlu', x, -0.050 + k * 0.0175, z); const nf = Math.round(w / 0.0088); for (let k = 0; k < nf; k++) b.add(box(0.0012, 0.224, 0.036), 'castAlu', x - w / 2 + 0.008 + (k * (w - 0.016)) / (nf - 1), 0.055, z);
    b.add(sleeve(0.0085, 0.0118, 0, 0.040, 22), 'blackOxide', x + w / 2 - 0.045, 0.200, z + 0.012, Z); b.add(sleeve(0.0085, 0.0118, 0, 0.040, 22), 'blackOxide', x - w / 2 + 0.040, -0.065, z + 0.012, Z); b.add(cyl(0.016, 0.014, 24), 'steel', x - 0.06, 0.209, z);
    b.add(torus(0.100, 0.003, 40, 6), 'steel', x, 0.055, z + 0.050); b.add(torus(0.062, 0.0016, 36, 6), 'steel', x, 0.055, z + 0.050); for (let i = 0; i < 4; i++) { const a = i * Z + 0.4; b.rod([x, 0.055, z + 0.050], [x + Math.cos(a) * 0.100, 0.055 + Math.sin(a) * 0.100, z + 0.050], 0.002, 'steel', 8); }
    // Two brake calipers gripping the flywheel
    for (const s of [-1, 1]) { b.add(rbox(0.052, 0.064, 0.062, 0.008), 'yellow', s * 0.142, 0.050, -0.102 - F); b.add(rbox(0.024, 0.052, 0.012, 0.002), 'blackOxide', s * 0.114, 0.050, -0.128 - F); b.add(cyl(0.013, 0.030, 24), 'steel', s * 0.150, 0.050, -0.066 - F, Z); b.beam([s * 0.185, y0 + 0.01, -0.102 - F], [s * 0.168, 0.030, -0.102 - F], 0.026, 0.030, 'yellow'); }
    // Fuel tank on a stand at the back
    const tx = 0.14, tz = R.z + 0.01, ty = 0.30; b.add(cyl(0.062, 0.200, 36), 'red', tx, ty, tz, 0, 0, Z); for (const s of [-1, 1]) { b.add(torus(0.062, 0.0025, 36, 8), 'red', tx + s * 0.098, ty, tz, 0, Z); b.rod([tx + s * 0.075, y0, tz - 0.03], [tx + s * 0.075, ty - 0.056, tz - 0.012], 0.009, 'steel'); } b.add(cyl(0.015, 0.018, 24), 'blackOxide', tx + 0.04, ty + 0.066, tz);
  });
  g.add(main);
  const f = B((b) => { b.add(cyl(0.022, 0.018, 24), 'plastic', 0, 0, 0, Z); for (let i = 0; i < 7; i++) b.addM(rbox(0.030, 0.080, 0.002, 0.0009), 'plastic', new THREE.Matrix4().makeRotationZ((i / 7) * PI * 2).multiply(M4(0, 0.056, 0, 0, 0.55, 0))); }); f.position.set(R.x, 0.055, R.z + 0.036); g.add(f); g.userData.fan = f; return g;
}

// ---- every part of one engine ----
const rot = (a, [x, y, z]) => lean(a, [x, y, z]);
const num = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
export function buildParts(spec, pre) {
  const L = layout(spec), id = (s) => `${pre}-${s}`, one = L.banks === 1, bk = (k) => (one ? '' : k + 1), side = (k) => (one ? '' : L.side(k) > 0 ? ', left bank' : ', right bank'), F = L.F, e = L.e, d = L.diesel, cc = Math.round((L.G.VD * 1e6 * L.n * (d ? 1.728 : 1)) / 10) * 10; L.mountZ = Math.min(0.12, L.zf - 0.075) + 0; L.pre = pre;
  const sz = d ? 1.2 : 1, mm = (v) => `${+(v * sz).toFixed(1)} mm`, P = [], add = (o) => P.push(o), all = (f) => L.cyl.map((c) => f(c)), B0 = L.lean.map((_, k) => k), H = d ? null : hosePaths(L), clampAt = (p, t) => { const c = new THREE.CatmullRomCurve3(p.map((q) => V(...q)), false, 'centripetal'), a = c.getPointAt(t); return [a.x, a.y + 0.0170, a.z]; };
  add({ id: id('block'), name: 'Engine block', kind: 'Casting', build: block(L), fixed: true, big: true, wear: null, ex: [0, 0, 0], text: one ? 'Four cylinders in one row, cast in iron, with the crankshaft slung underneath. The narrow gaps round the bores are the water jacket.' : `Two rows of ${num[L.m]} cylinders share one crankshaft, leaning ${spec.lean[0] < 0 ? -spec.lean[0] * 2 : spec.lean[0] * 2}° apart. That makes the engine short and stiff, at the price of two heads, four camshafts and two chains.`, facts: [['Displacement', `${cc.toLocaleString('en-GB')} cc`], ['Bore and stroke', `${mm(84)} × ${mm(90)}`]] });
  // front: belt, pulley, pump
  if (d) P.push(...dieselExtras.before(L, id));
  else {
    const tm = throttleAt(L), dir = V(-1, 0, 0).transformDirection(tm).toArray().map((v) => +v.toFixed(3)), at = (p) => V(...p).applyMatrix4(tm).toArray(), up = V(0, 1, 0).transformDirection(tm).toArray();
    add({ id: id('filter'), name: 'Air filter', kind: 'Intake', on: id('intake'), build: () => bake(E.filter(), tm), out: dir, ex: dir.map((v) => v * 0.10), lay: one ? [0, 0, PI / 2] : [PI / 2, 0, 0], wear: 'filter', dirty: true, text: 'Pleated paper traps dust before it reaches the cylinders. A clogged one starves every cylinder at once, so the whole engine goes flat.', facts: [['Element', 'Pleated paper']], bolts: [3, 7, 4, 10, 'screwdriver', [...at([-0.217, D + 0.046 + 0.0302, 0]), up]] });
    for (const k of B0) { const a = spec.lean[k], sI = -L.side(k), [rx, ry] = railAt(sI); add({ id: id('rail' + bk(k)), name: 'Fuel rail' + side(k), kind: 'Fuel system', on: id('intake'), build: rail(L, k), at: { p: [0, 0, 0], tilt: -a * RAD }, out: rot(a, [sI * 0.5, 0.85, 0]), ex: rot(a, [sI * 0.05, 0.10, 0]), text: 'A pipe full of petrol at 3 bar that feeds every injector on this side. Lift it off to get at the injectors.', facts: [['Pressure', '3 bar']], bolts: [8, 8, 5, 14, 'socket', ...railBolts(L, k).map((z) => [rx - sI * 0.014 + sI * 0.0045, ry - 0.036, z, [sI * 0.94, -0.0 + 0.33, 0]])] }); }
    for (const c of L.cyl) { const a = spec.lean[c.b], sI = -L.side(c.b); add({ id: id('injector' + (c.i + 1)), name: `Fuel injector ${c.i + 1}`, kind: 'Fuel system', on: id('intake'), by: [id('rail' + bk(c.b))], build: petrolInjector(sI), at: { p: [0, 0, c.z], tilt: -a * RAD }, out: rot(a, [sI * 0.5, 0.85, 0]), ex: rot(a, [sI * 0.03, 0.055, 0]), small: true, wear: 'injector', dirty: true, text: `Sprays petrol for cylinder ${c.i + 1} only. When one of them clogs, that cylinder runs lean and pulls less than its neighbours.`, facts: [['Mixture', '14.2 parts air to 1 of fuel']] }); }
    const fl = L.cyl.flatMap((c) => { const a = spec.lean[c.b], sI = -L.side(c.b); return [-1, 1].map((z) => [...lean(a, [sI * 0.0803, D + 0.034, c.z + z * 0.0245]), rot(a, [sI, 0, 0])]); });
    add({ id: id('intake'), name: 'Intake manifold and throttle', kind: 'Intake', on: id('block'), need: B0.map((k) => id('head' + bk(k))), build: intake(L), out: one ? [-1, 0, 0] : U, ex: one ? [-0.13, 0, 0] : [0, 0.30, 0], lay: [0, 0, 0], big: true, text: 'One throttle feeds a shared box, and a runner leads from there to each cylinder. The air in a runner has weight: once moving it keeps pushing, and at the right speed it packs the cylinder fuller than still air would.', facts: [['Runners', String(L.n)], ['Best filling', 'About 3,000 rpm']], bolts: [10, 10, 6, 18, 'socket', ...fl] });
  }
  for (const k of B0) { const a = spec.lean[k], s = L.side(k), ends = L.of(k).flatMap((c) => [-1, 1].map((z) => [...lean(a, [s * 0.0812, PY, c.z + z * 0.0235]), rot(a, [s, 0, 0])])); add({ id: id('exhaust' + bk(k)), name: 'Exhaust manifold' + side(k), kind: 'Exhaust', on: id('block'), by: d ? [id('turbo')] : [], need: [id('head' + bk(k))], build: d ? dieselExtras.manifold(L, manifoldKit) : manifold(L, k), out: rot(a, [s, 0, 0]), ex: rot(a, [s * 0.13, 0, 0]), lay: [0, 0, s * PI / 2], big: true, text: d ? 'Collects the exhaust from all four cylinders and blows it straight into the turbine.' : `Gathers the exhaust of ${L.m} cylinders into one pipe. After hard running it glows dull red nearest the head.`, facts: [['Material', 'Cast iron']], bolts: [20, 12, 8, 20, 'socket', ...ends] }); }
  // ignition or diesel injection
  if (d) P.push(...dieselExtras.injection(L, id)); else for (const c of L.cyl) {
    const h = id('head' + bk(c.b)), n = c.i + 1;
    add({ id: id('coil' + n), name: `Ignition coil ${n}`, kind: 'Ignition', on: h, build: coilPart, at: { p: [0, 0, c.z] }, out: U, ex: [0, 0.40, 0], lay: [PI / 2, 0, 0], small: true, text: `Fires the plug in cylinder ${n}. Its rubber boot reaches down a tube between the camshafts. Unplug one with the engine running and you will hear a gap in the beat.`, facts: [['Output', '25 kV'], ['Fires at', `${spec.off[c.i]}° after cylinder 1`]], bolts: [8, 8, 5, 16, 'socket', coilBolt] });
    add({ id: id('plug' + n), name: `Spark plug ${n}`, kind: 'Ignition', on: h, by: [id('coil' + n)], build: E.plugPart, at: { p: [plugAt.p[0], plugAt.p[1], c.z + plugAt.p[2]], d: U }, thread: [25, 16, 12, 19, 'socket', 0.019], out: U, ex: [0, 0.33, 0], lay: [0, 0, PI / 2], wear: 'plug', dirty: true, small: true, text: 'The spark jumps the 0.8 mm gap at its tip and lights the mixture. Take one out and that cylinder pumps air in and out of the hole.', facts: [['Gap', '0.8 mm'], ['Thread', 'M12']] });
  }
  for (const k of B0) add({ id: id('rocker' + bk(k)), name: 'Cam cover' + side(k), kind: 'Cover', on: id('head' + bk(k)), by: L.of(k).map((c) => id((d ? 'inj' : 'coil') + (c.i + 1))).concat(d ? [] : one ? [] : [id('intake')]), build: camCover(L, k), out: U, ex: [0, 0.23, 0], big: true, text: 'Keeps oil in and dirt out of the valve gear. The rubber rings seal round the tubes that lead down to the cylinders.', facts: [['Material', d ? 'Cast aluminium' : 'Painted aluminium']], bolts: [10, 10, 6, 20, 'socket', ...coverZ(L, k).flatMap((z) => [-1, 1].map((x) => [x * 0.092, D + 0.0912, z, U]))] });
  add({ id: id('belt'), need: [id('pulley'), id('water')], name: 'Drive belt', kind: 'Cooling', on: id('block'), build: () => E.belt(L.belt), at: { p: [0, 0, F + e] }, by: d ? [id('fan')] : [], out: N, ex: [0, 0, 0.42], text: 'Turns the water pump from the crankshaft pulley. If it breaks the coolant stands still and the engine boils within minutes.', facts: [['Ratio', '1 to 1.33']] });
  add({ id: id('pulley'), name: 'Crankshaft pulley', kind: 'Cooling', on: id('crank'), by: [id('belt'), ...(d ? [id('fan')] : [])], build: E.pulley, at: { p: [0, 0, F + e] }, out: N, ex: [0, 0, 0.30], text: 'Keyed to the front of the crankshaft and held by one large bolt.', facts: [['Diameter', mm(80)]], bolts: [90, 17, 10, 26, 'socket', [0, 0, BELTZ + 0.011, N]] });
  if (!d) {
    add({ id: id('hoseT'), need: B0.map((k) => id('head' + bk(k))), name: one ? 'Top hose' : 'Top hoses', kind: 'Cooling', on: id('block'), build: hose(H.T), out: [0, 0.8, -0.6], ex: [0, 0.10, -0.05], lay: [0.3, 0, 0], text: 'Hot coolant leaves the back of the cylinder head here and flows to the top of the radiator.', facts: [['Bore', '24 mm']], bolts: [3, 7, 4, 10, 'screwdriver', ...H.T.flatMap((p, i) => (i ? [0.035] : [0.035, 0.965]).map((t) => [...clampAt(p, t), U]))] });
    add({ id: id('hoseB'), need: [id('water')], name: 'Bottom hose', kind: 'Cooling', on: id('block'), build: hose([H.B]), out: [-0.8, 0.5, 0.2], ex: [-0.10, 0, 0.05], lay: [0.2, 0, 0], text: 'Cooled water returns from the bottom of the radiator to the pump.', facts: [['Bore', '24 mm']], bolts: [3, 7, 4, 10, 'screwdriver', ...[0.035, 0.965].map((t) => [...clampAt(H.B, t), U])] });
  }
  add({ id: id('water'), name: 'Water pump', kind: 'Cooling', on: id('block'), by: [id('belt'), id('hoseB')], build: () => E.waterPump(L.pump), at: { p: [0, 0, F + e] }, out: N, ex: [-0.06, 0, 0.14], lay: [-PI / 2, 0, 0], wear: 'waterPump', text: 'A small impeller pushes coolant round the engine and radiator. Flow rises with engine speed, just as the heat does.', facts: [['Drive', 'Belt'], ['Coolant', `${spec.coolant} litres`]], bolts: [10, 10, 6, 22, 'socket', ...E.PUMPBOLTS.map(([x, y]) => [L.pump.x + x, L.pump.y + y, 0.0802, N])] });
  add({ id: id('timing'), name: 'Timing cover', kind: 'Cover', on: id('block'), by: [id('pulley'), id('belt'), ...(one ? [] : [])], build: timingCover(L), at: { p: [0, 0, F] }, out: N, ex: [0, 0, 0.30], lay: [-PI / 2, 0, one ? PI / 2 : 0], big: true, text: one ? 'Seals the chain drive at the front of the engine.' : 'One casting closes off both chains. Take it off to see why a V engine needs careful timing: each bank has its own.', facts: [['Material', 'Cast aluminium']], bolts: [10, 10, 6, 34, 'socket', ...coverShape(L).bolts.map(([x, y]) => [x, y, 0.1092 + e, N])] });
  for (const k of B0) {
    const a = spec.lean[k], at = { p: [0, 0, F + k * STEP], tilt: -a * RAD }, h = id('head' + bk(k)), q = bk(k);
    add({ id: id('tension' + q), need: [id('chain' + q)], name: 'Chain tensioner' + side(k), kind: 'Timing drive', on: id('block'), by: [id('timing')], build: E.tensioner, at, out: N, ex: rot(a, [-0.05, 0, 0.14]), lay: [-PI / 2, 0, 0], text: 'Oil pressure pushes the amber shoe against the slack side of the chain, taking up wear as the links stretch.', facts: [['Type', 'Hydraulic']], bolts: [10, 10, 6, 22, 'socket', ...E.TENSBOLTS.map(([x, y]) => [x, y, 0.0823, N])] });
    add({ id: id('guide' + q), name: 'Chain guide' + side(k), kind: 'Timing drive', on: id('block'), by: [id('timing')], build: E.guide, at, out: N, ex: rot(a, [0.05, 0, 0.11]), lay: [-PI / 2, 0, 0], text: 'Keeps the tight side of the chain running straight so it cannot whip.', facts: [['Material', 'Nylon on steel']], bolts: [10, 10, 6, 22, 'socket', ...E.GUIDEBOLTS.map(([x, y]) => [x, y, 0.0823, N])] });
    add({ id: id('chain' + q), span: [[-0.1, -0.03, 0.084], [0.1, 0.4, 0.092]], need: [id('sprocketI' + q), id('sprocketE' + q)], name: 'Timing chain' + side(k), kind: 'Timing drive', on: id('block'), by: [id('timing'), id('tension' + q)], build: E.chain, at, out: N, ex: [0, 0, 0.19], text: 'Ties this pair of camshafts to the crankshaft. Each camshaft turns once for every two turns of the crank. Fit it with the marks out of line and valves can meet pistons.', facts: [['Teeth', '19 crank, 38 cam']] });
    for (const v of ['I', 'E']) { const s = (v === 'I' ? -1 : 1) * L.side(k); add({ id: id(`sprocket${v}${q}`), name: `${v === 'I' ? 'Intake' : 'Exhaust'} cam sprocket${side(k)}`, kind: 'Timing drive', on: id(`cam${v}${q}`), by: [id('timing'), id('chain' + q)], build: E.camSprocket, at: { p: [0, 0, F + k * STEP], tilt: -(((SPEC.cam[v] / 2) * RAD) + PI - s * T) }, out: N, ex: [0, 0, 0.045], lay: [-PI / 2, 0, 0], text: 'Twice the teeth of the crank sprocket, so it turns at half the speed. Its white dot points along the bank when cylinder 1 is at top dead centre on the power stroke.', facts: [['Teeth', '38']], bolts: [40, 14, 8, 24, 'socket', [0, 0, CHAINZ + 0.0035, N]] }); }
    add({ id: id('ladder' + q), name: 'Camshaft bearing caps' + side(k), kind: 'Valve gear', on: h, by: [id('rocker' + q)], build: camLadder(L, k), out: U, ex: [0, 0.165, 0], text: 'Clamps both camshafts down in their bearings against the push of the valve springs.', facts: [['Bearings', `${(L.m + 1) * 2} × ${mm(25)}`]], bolts: [12, 10, 6, 34, 'socket', ...L.towers(k).flatMap((z) => [-1, 1].map((x) => [x * 0.0245, CAM.y + 0.0140, z, U]))] });
    for (const v of ['I', 'E']) {
      const s = (v === 'I' ? -1 : 1) * L.side(k), nm = v === 'I' ? 'Intake' : 'Exhaust', cs = L.of(k);
      add({ id: id(`cam${v}${q}`), need: cs.map((c) => id(`bucket${v}${c.i + 1}`)), name: `${nm} camshaft${side(k)}`, kind: 'Valve gear', on: h, by: [id('ladder' + q), id('chain' + q)], build: cam(L, k), at: { p: [s * CAM.x, CAM.y, 0] }, out: U, ex: [s * 0.012, 0.115, 0], lay: [0, 0, 0.6], wear: 'cams', text: `One lobe for each cylinder of this bank, each turned to its place in the firing order. Follow the noses along the shaft and you can read the order off it.`, facts: [['Lobes', String(L.m)], ['Lift', mm(9)], ['Open for', '250° of crank rotation']] });
    }
  }
  for (const c of L.cyl) for (const v of ['I', 'E']) {
    const k = c.b, s = (v === 'I' ? -1 : 1) * L.side(k), h = id('head' + bk(k)), q = bk(k), n = c.i + 1, nm = v === 'I' ? 'Intake' : 'Exhaust', out = [s * S, C, 0], at = { p: [s * VX, VY, c.z], tilt: -s * T };
    add({ id: id(`bucket${v}${n}`), need: [id(`spring${v}${n}`)], name: `${nm} bucket ${n}`, kind: 'Valve gear', on: h, by: [id(`cam${v}${q}`)], build: E.bucket, at, out, ex: [s * 0.020, 0.072, 0], small: true, text: 'A hardened steel cup between the cam and the valve. It takes the sideways rub of the lobe.', facts: [['Diameter', mm(33.6)]] });
    add({ id: id(`spring${v}${n}`), need: [id(`valve${v}${n}`)], name: `${nm} valve spring ${n}`, kind: 'Valve gear', on: h, by: [id(`bucket${v}${n}`), h], build: E.spring, at, out, ex: [s * 0.012, 0.042, 0], small: true, text: 'Pulls the valve shut and keeps the bucket pressed to the cam. Without it the valve hangs open and that cylinder is dead.', facts: [['Fitted length', mm(34.6)]] });
    add({ id: id(`valve${v}${n}`), name: `${nm} valve ${n}`, kind: 'Valve gear', on: h, by: [id(`spring${v}${n}`), h], build: v === 'I' ? E.valve(SPEC.valve.rI, 'machined') : E.valve(SPEC.valve.rE, 'steel'), at, out: [-s * S, -C, 0], ex: [-s * 0.016, -0.055, 0], lay: [PI / 2, 0, 0], small: true, wear: 'seats', dirty: true, text: v === 'I' ? `Lets fresh ${d ? 'air' : 'mixture'} into cylinder ${n}.` : `Lets burnt gas out of cylinder ${n}. It runs red hot on full load and is cooled only through its seat.`, facts: [['Head', mm(v === 'I' ? 35 : 30)], ['Stem', mm(6)]] });
  }
  for (const k of B0) {
    const a = spec.lean[k], q = bk(k), cs = L.of(k), zs = L.bounds(k), mid = zs.slice().sort((x, y) => Math.abs(x - L.zo(k)) - Math.abs(y - L.zo(k)));
    add({ id: id('head' + q), name: 'Cylinder head' + side(k), kind: 'Casting', on: id('block'), by: [id('rocker' + q), id('ladder' + q), id('camI' + q), id('camE' + q), id('chain' + q), id('hoseT'), id('exhaust' + q), id('intake')], build: headPart(L, k), at: { p: [0, 0, 0], tilt: -a * RAD }, out: rot(a, U), ex: rot(a, [0, 0.46, 0]), big: true, wear: 'head', dirty: true, text: `Closes ${num[L.m]} cylinders at once. Its bolts are tightened from the middle outwards so it pulls down flat.`, facts: [['Compression', `${spec.ratio || 10.4} to 1`], ['Material', 'Cast aluminium']], bolts: [55, 14, 10, 92, 'socket', ...mid.flatMap((z) => [-1, 1].map((x) => [x * 0.056, D + 0.0583, z, U]))] });
    add({ id: id('gasket' + q), name: 'Head gasket' + side(k), kind: 'Seal', on: id('block'), by: [id('head' + q)], build: gasket(L, k), at: { p: [0, 0, 0], tilt: -a * RAD }, out: rot(a, U), ex: rot(a, [0, 0.37, 0]), wear: 'gasket', text: `Holds back ${d ? 'over 100' : 'up to 90'} bar of burning gas on one side and coolant on the other, round every cylinder. Overheating is what usually kills it.`, facts: [['Thickness', mm(1.2)]] }); void cs;
  }
  add({ id: id('drain'), name: 'Oil drain plug', kind: 'Lubrication', on: id('sump'), build: null, thread: [30, 17, 12, 12, 'socket', 0], at: { p: [0.103, -0.118, 0.022], d: [1, 0, 0] }, out: [1, 0, 0], ex: [0.05, 0, 0], small: true, text: 'Undo it to let the oil out into the tray.', facts: [['Thread', d ? 'M14' : 'M12']] });
  add({ id: id('sump'), name: 'Sump', kind: 'Lubrication', on: id('block'), build: sump(L), out: DN, ex: [0, -0.30, 0], lay: [0, 0, 0], big: true, needsDry: true, text: 'Holds the oil. The pump sucks it up through the strainer, pushes it through the bearings, and it drips back down here to cool.', facts: [['Capacity', `${spec.oil} litres`]], bolts: [10, 10, 6, 16, 'socket', ...sumpBolts(L)] });
  add({ id: id('oilpump'), name: 'Oil pump', kind: 'Lubrication', on: id('block'), by: [id('timing'), ...B0.map((k) => id('chain' + bk(k)))], build: E.oilPump, at: { p: [0, 0, F] }, out: N, ex: [0.05, -0.05, 0.07], lay: [-PI / 2, 0, 0], wear: 'oilPump', text: 'Driven by a gear on the crankshaft. It keeps a film of oil a few hundredths of a millimetre thick in every bearing. Lose that film and the engine seizes.', facts: [['Relief valve', '4.4 bar']], bolts: [10, 8, 5, 18, 'socket', ...E.OILBOLTS.map(([x, y]) => [x, y, 0.0772, N])] });
  for (const c of L.cyl) {
    const n = c.i + 1, a = spec.lean[c.b], q = bk(c.b), pist = id('piston' + n), rod = id('rod' + n);
    add({ id: id('rodcap' + n), name: `Connecting-rod cap ${n}`, kind: 'Crank train', on: rod, by: [id('sump')], build: E.rodCap, out: DN, ex: [0, -0.05, 0], small: true, text: 'The lower half of the big end. Its two bolts take the full pull of the piston at the top of every exhaust stroke, so their torque matters more than any other pair.', facts: [['Bolts', d ? '2 × M8' : '2 × M7']], bolts: [32, 11, 7, 32, 'socket', [-0.0318, -SPEC.rod - 0.0181, 0, DN], [0.0318, -SPEC.rod - 0.0181, 0, DN]] });
    add({ id: pist, need: [id('crank'), rod, id('pin' + n)], name: `Piston ${n}`, kind: 'Crank train', on: id('block'), by: [id('head' + q), id('rodcap' + n), id('gasket' + q)], build: d ? dieselExtras.piston : E.piston, at: { p: [0, 0, c.z], tilt: -a * RAD }, out: rot(a, U), ex: rot(a, [0, 0.29, 0]), lay: [PI / 2, 0, 0], wear: 'piston', dirty: true, text: d ? 'The bowl in its crown gives the spray somewhere to burn. A diesel piston carries far more pressure than a petrol one, so it is thick and heavy.' : `Fires ${spec.off[c.i] ? `${spec.off[c.i]}° of crank after cylinder 1` : 'first in the order'}. It lifts out of the top with its connecting rod attached.`, facts: [['Diameter', mm(83.4)], ['Stroke', mm(90)]] });
    add({ id: id('rings' + n), name: `Piston rings ${n}`, kind: 'Crank train', on: pist, by: [pist], build: rings, out: U, ex: [0, 0.045, 0], small: true, wear: 'rings', text: 'Two compression rings that hold the gas in, and an oil ring below them that wipes the wall. Worn ones lose power and burn oil.', facts: [['Set', '2 compression, 1 oil']] });
    add({ id: id('pin' + n), need: [rod], name: `Gudgeon pin ${n}`, kind: 'Crank train', on: pist, by: [pist], build: E.pin, out: N, ex: [0, 0, 0.09], small: true, text: 'A hollow, hardened pin that joins the piston to the connecting rod and lets the rod swing.', facts: [['Diameter', mm(21)]] });
    add({ id: rod, name: `Connecting rod ${n}`, kind: 'Crank train', on: pist, by: [id('pin' + n), pist], build: E.rod, out: DN, ex: [0, -0.045, 0], lay: [PI / 2, 0, 0], text: one ? 'Turns the straight push of the piston into rotation of the crank.' : 'Turns the push of the piston into rotation. In a V engine two rods sit side by side on each crank throw, which is why one bank is set slightly ahead of the other.', facts: [['Length', `${mm(150)} between centres`]] });
    add({ id: id('shells' + n), name: `Big-end shells ${n}`, kind: 'Crank train', on: rod, by: [id('rodcap' + n), pist], build: E.shells, out: N, ex: [0, 0, 0.055], small: true, wear: 'bearings', text: 'Soft lining that rides on a film of oil and is meant to wear instead of the crankshaft.', facts: [['Clearance', '0.035 mm']] });
  }
  add({ id: id('starter'), name: 'Starter motor', kind: 'Starting', on: id('block'), build: E.starter, at: { p: [0, 0, -F] }, out: N, ex: [0.10, -0.03, 0.09], text: 'Its small gear slides back into the flywheel teeth and spins the engine fast enough to fire.', facts: [['Gear ratio', '9.5 to 1'], ['Torque at the crank', `${spec.crankT} Nm`]], bolts: [25, 12, 8, 22, 'wrench', [0.120, -0.084 + 0.033, -0.0638, N], [0.120, -0.084 - 0.034, -0.0638, N]] });
  add({ id: id('fly'), name: 'Flywheel', kind: 'Crank train', on: id('crank'), by: [id('starter'), ...(d ? [id('alt')] : [])], build: E.flywheel, at: { p: [0, 0, -F] }, out: BACK, ex: [0, 0, -0.14], lay: [PI / 2, 0, 0], text: `Smooths out the pushes of ${num[L.n]} cylinders and gives the starter a big gear to turn.`, facts: [['Ring gear', '104 teeth']], bolts: [60, 13, 8, 20, 'socket', ...[0, 2, 4, 1, 3].map((i) => [Math.sin((i / 5) * PI * 2) * 0.024, Math.cos((i / 5) * PI * 2) * 0.024, -0.0996, BACK])] });
  add({ id: id('bed'), need: [id('crank')], name: 'Main bearing bedplate', kind: 'Casting', on: id('block'), by: [id('sump'), id('oilpump'), id('timing'), ...all((c) => id('rodcap' + (c.i + 1)))], build: bedplate(L), out: DN, ex: [0, -0.17, 0], big: true, text: `Clamps the crankshaft from below and ties all ${num[L.m + 1]} main bearings into one stiff frame.`, facts: [['Main bearings', String(L.m + 1)]], bolts: [45, 13, 9, 60, 'socket', ...L.mains.flatMap((z) => [-1, 1].map((x) => [x * 0.045, -0.045, z, DN]))] });
  const shape = { 4: 'The outer two throws point one way and the inner two the other, so two pistons rise as two fall.', 6: 'Each pair of cylinders has its crankpin split and turned 60° apart, which spaces the firing evenly.', 8: 'Four throws at right angles, seen end-on as a cross. Together with the firing order it gives the uneven burble of a V8.' }[L.n];
  add({ id: id('crank'), need: [id('mains')], name: 'Crankshaft', kind: 'Crank train', on: id('block'), by: [id('bed'), ...all((c) => id('rodcap' + (c.i + 1))), ...all((c) => id('piston' + (c.i + 1))), id('timing'), ...B0.map((k) => id('chain' + bk(k))), id('fly'), id('pulley')], build: crank(L), out: DN, ex: [0, -0.085, 0], lay: [0, 0, PI / 2], text: shape, facts: [['Throw', mm(45)], ['Main bearings', String(L.m + 1)]] });
  add({ id: id('mains'), name: 'Main bearing shells', kind: 'Crank train', on: id('block'), by: [id('crank')], build: mains(L), out: DN, ex: [0, -0.035, 0], wear: 'bearings', text: 'Plain bearings that carry the crankshaft on pressurised oil.', facts: [['Diameter', mm(49)]] });
  if (d) P.push(...dieselExtras.after(L, id));
  for (const p of P) if (p.by) p.by = p.by.filter((q) => P.some((o) => o.id === q));
  return { L, parts: P };
}
const manifoldKit = { PY, RB };
