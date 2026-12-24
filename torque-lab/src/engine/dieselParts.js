// The parts that only the diesel generator has: turbocharger, common-rail injection, radiator and fan, the
// three-phase alternator behind the flywheel, and the control panel, battery and transfer switch that run it.
// Drawn in the same measurements as the car engines; the whole machine is then built 1.2 times larger.
import * as THREE from 'three';
import { PI, V, box, rbox, cyl, torus, turned, ext, poly, hole, roundRect, pipe } from '../core/geo.js';
import { M4, sleeve, duct, inward } from './shapes.js';
import * as E from './singleParts.js';

const { B, sh, fx, mv, ht, D, BELTZ, PUMP } = E, Z = PI / 2, N = [0, 0, 1], U = [0, 1, 0], BACK = [0, 0, -1], RIGHT = [1, 0, 0], LEFT = [-1, 0, 0];
const PY = D + 0.034;
export const FLOOR = -0.360, RAILY = -0.170;                 // workshop floor and top of the chassis rails
export const TURBO = V(0.182, PY + 0.066, 0);                // the turbocharger's shaft
export const RADZ = 0.432, RADX = -0.13, STACK = [TURBO.x, 1.015, -0.165], PANEL = { x: 0.062, y0: 0.150, y1: 0.460, z0: -0.955, z1: -0.700 };
export const ATS = { x: -0.560, y0: FLOOR, y1: 0.420, z: -0.700, w: 0.360, d: 0.170 }, SLOT = { kn: ATS.x - 0.080, kg: ATS.x + 0.080 };
const HOSET = [[-0.030, D + 0.024, -0.2165], [-0.030, D + 0.024, -0.245], [-0.100, D + 0.032, -0.262], [-0.196, D + 0.040, -0.235], [-0.214, D + 0.042, -0.120], [-0.214, D + 0.044, 0.100], [-0.206, D + 0.047, 0.270], [-0.160, D + 0.049, 0.365], [RADX, D + 0.049, 0.394], [RADX, D + 0.049, 0.408]];
const HOSEB = [[PUMP.x - 0.053, PUMP.y - 0.004, 0.225], [PUMP.x - 0.080, PUMP.y - 0.008, 0.226], [-0.236, 0.060, 0.252], [-0.232, -0.040, 0.320], [-0.190, -0.115, 0.372], [RADX - 0.010, -0.140, 0.396], [RADX, -0.140, 0.408]];
const CHARGE = [[0.1465, PY + 0.086, 0.035], [0.1465, PY + 0.120, 0.038], [0.135, PY + 0.160, 0.070], [0.085, PY + 0.193, 0.140], [0.000, PY + 0.200, 0.172], [-0.085, PY + 0.180, 0.176], [-0.140, PY + 0.115, 0.170], [-0.150, PY + 0.066, 0.165], [-0.150, PY + 0.048, 0.165]];
const curve = (p) => new THREE.CatmullRomCurve3(p.map((q) => V(...q)), false, 'centripetal');
const clampPt = (p, t, r) => { const a = curve(p).getPointAt(t); return [a.x, a.y + r, a.z]; };
const tube = (p, r1, r0, clampR, mat = 'rubber') => () => B((b) => { for (const g of duct(p, r1, r0, 20, 60)) b.add(g, fx(mat)); const c = curve(p); for (const t of [0.022, 0.978]) b.addM(sleeve(r1 - 0.0002, clampR, -0.0045, 0.0045, 30), fx('steel'), new THREE.Matrix4().compose(c.getPointAt(t), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), c.getTangentAt(t)), V(1, 1, 1))); });
const cable = (b, k, pts, r = 0.0055) => b.add(pipe(pts, r, 10), fx(k));

// ---- chassis with the fuel tank inside it ----
const skid = () => B((b) => {
  const G = sh('graphite'), y0 = FLOOR + 0.022, y1 = -0.236, zc = -0.235, len = 1.42;
  b.add(rbox(0.640, y1 - y0, len, 0.010), G, 0, (y0 + y1) / 2, zc); for (const s of [-1, 1]) for (const z of [-0.60, -0.10, 0.40]) b.add(rbox(0.060, 0.026, 0.110, 0.004), fx('rubber'), s * 0.270, FLOOR + 0.012, z);
  for (const s of [-1, 1]) { b.add(rbox(0.070, 0.012, len, 0.003), sh('yellow'), s * 0.215, RAILY - 0.006, zc); b.add(rbox(0.012, 0.054, len, 0.003), sh('yellow'), s * 0.186, (RAILY + y1) / 2, zc); b.add(rbox(0.070, 0.012, len, 0.003), sh('yellow'), s * 0.215, y1 + 0.006, zc);
    for (const z of [-0.12, 0.12]) { b.add(rbox(0.030, 0.150, 0.034, 0.003), sh('yellow'), s * 0.197, -0.100, z); b.add(rbox(0.105, 0.012, 0.034, 0.003), sh('yellow'), s * 0.150, -0.0245, z); b.add(cyl(0.020, 0.004, 24), fx('steel'), s * 0.110, -0.0163, z); b.add(cyl(0.017, 0.014, 24), fx('rubber'), s * 0.110, -0.0075, z); } }
  // Filler, gauge, and the post that carries the control panel
  b.add(cyl(0.024, 0.030, 28), fx('blackOxide'), -0.285, y1 + 0.012, -0.32); b.add(cyl(0.014, 0.010, 24), fx('chrome'), -0.285, y1 + 0.004, -0.22);
  for (const z of [-0.905, -0.750]) b.add(rbox(0.040, 0.330, 0.026, 0.003), sh('yellow'), 0.010, -0.008, z); b.add(rbox(0.440, 0.012, 0.200, 0.003), sh('yellow'), 0, RAILY + 0.004, -0.828);
  b.add(rbox(0.076, 0.006, 0.170, 0.002), fx('plastic'), 0.284, y1 + 0.002, 0.050);
});
// ---- cooling ----
const radPart = () => B((b) => {
  const K = sh('blackOxide'), z = RADZ, w = 0.400, y0 = -0.110, y1 = 0.246, cy = 0; b.add(rbox(w + 0.012, 0.058, 0.060, 0.008), K, 0, 0.276, z); b.add(rbox(w + 0.012, 0.058, 0.060, 0.008), K, 0, -0.140, z);
  for (const s of [-1, 1]) { b.add(rbox(0.012, 0.42, 0.056, 0.002), K, s * (w / 2 + 0.002), 0.068, z); b.add(rbox(0.050, 0.010, 0.060, 0.002), K, s * 0.216, RAILY + 0.005, z); }
  b.add(box(w - 0.006, y1 - y0, 0.022), fx('rubber'), 0, (y0 + y1) / 2, z); for (let k = 0; k < 20; k++) b.add(box(w - 0.006, 0.0022, 0.042), fx('castAlu'), 0, y0 + 0.009 + k * 0.0178, z); for (let k = 0; k < 46; k++) b.add(box(0.0012, y1 - y0, 0.038), fx('castAlu'), -w / 2 + 0.008 + (k * (w - 0.016)) / 45, (y0 + y1) / 2, z);
  for (const y of [D + 0.049, -0.140]) b.add(sleeve(0.0085, 0.0118, 0, 0.040, 22), K, RADX, y, z - 0.036, Z); b.add(cyl(0.017, 0.016, 26), fx('steel'), 0.12, 0.311, z); b.add(rbox(0.030, 0.006, 0.008, 0.002), fx('steel'), 0.12, 0.321, z);
  // Shroud, so the fan pulls air through the core and not from round its edges
  b.add(sleeve(0.1600, 0.1635, -0.030, 0.045, 60), sh('plastic'), 0, cy, 0.362, Z); const p = poly([[-0.196, -0.108], [0.196, -0.108], [0.196, 0.244], [-0.196, 0.244]], []); const h = new THREE.Path(); h.absarc(0, cy, 0.1602, 0, PI * 2, true); if (cy - 0.1602 > -0.108) p.holes.push(h); else p.holes.push(new THREE.Path(Array.from({ length: 40 }, (_, i) => { const a = -(i / 40) * PI * 2; return new THREE.Vector2(Math.cos(a) * 0.1602, Math.max(-0.1075, Math.sin(a) * 0.1602)); })));
  b.add(ext(p, 0.003, 0, 30), sh('plastic'), 0, 0, 0.4065);
});
const RADBOLTS = [-1, 1].flatMap((s) => [-0.018, 0.018].map((z) => [s * 0.228, RAILY + 0.010, RADZ + z, U]));
const FANZ = BELTZ;
const fan = () => B((b) => { // origin on the crank centre line
  b.add(sleeve(0.0135, 0.0300, FANZ + 0.0115, FANZ + 0.0370, 30), mv('machined'), 0, 0, 0, Z); b.add(ext((() => { const s = new THREE.Shape(); s.absarc(0, 0, 0.046, 0, PI * 2, false); s.holes.push(hole(0, 0, 0.0135)); return s; })(), 0.005, 0, 30), mv('steel'), 0, 0, FANZ + 0.0395);
  for (let i = 0; i < 8; i++) b.addM(rbox(0.050, 0.112, 0.0032, 0.0014), mv('plasticAmber'), new THREE.Matrix4().makeRotationZ((i / 8) * PI * 2).multiply(M4(0, 0.092, FANZ + 0.040, 0, 0.62, 0)));
});
const FANBOLTS = [0, 1, 2, 3].map((i) => [Math.cos(i * Z + 0.4) * 0.022, Math.sin(i * Z + 0.4) * 0.022, FANZ + 0.042, N]);
// ---- air ----
const filterPart = () => B((b) => {
  const { x, y } = TURBO; b.add(turned([[0.0225, 0.085], [0.0265, 0.085], [0.0265, 0.112], [0.052, 0.122], [0.056, 0.130], [0.056, 0.270], [0.050, 0.278], [0, 0.280]], 44), sh('graphite'), x, y, 0, Z); b.add(sleeve(0.0262, 0.0285, 0.0885, 0.0975, 34), fx('steel'), x, y, 0, Z);
  for (const z of [0.150, 0.250]) b.add(torus(0.0562, 0.0022, 44, 8), fx('steel'), x, y, z); for (let i = 0; i < 14; i++) { const a = (i / 14) * PI * 2; b.add(box(0.004, 0.012, 0.030), fx('blackOxide'), x + Math.cos(a) * 0.0562, y + Math.sin(a) * 0.0562, 0.200, 0, 0, a); }
  for (let i = 0; i < 40; i++) { const a = (i / 40) * PI * 2; b.add(box(0.0008, 0.017, 0.120), fx('white'), x + Math.cos(a) * 0.040, y + Math.sin(a) * 0.040, 0.200, 0, 0, a - Z); }
});
const intake = (L) => () => B((b) => {
  const A = sh('castAlu'), y = PY + 0.012, x = -0.150;
  for (const c of L.cyl) { const f = roundRect(0.064, 0.042, 0.012); f.holes.push(hole(0, 0, 0.0145)); b.add(ext(f, 0.007, 0, 20), A, -0.0768, PY, c.z, 0, Z); for (const q of duct([[-0.0733, PY, c.z], [-0.095, PY, c.z], [-0.112, PY + 0.006, c.z], [-0.130, y, c.z]], 0.0180, 0.0145, 20, 16)) b.add(q, A); }
  for (const q of duct([[x, y, -0.186], [x, y, 0], [x, y, 0.186]], 0.0270, 0.0232, 30, 20)) b.add(q, A); for (const s of [-1, 1]) { b.add(cyl(0.0270, 0.004, 32), A, x, y, s * 0.187, Z); b.add(torus(0.0262, 0.0022, 32, 8), A, x, y, s * 0.186); }
  b.add(sleeve(0.0125, 0.0165, y + 0.022, y + 0.052, 26), A, x, 0, 0.165); b.add(cyl(0.006, 0.012, 16), fx('brass'), x, y + 0.030, -0.060);
});
// ---- exhaust side ----
const FOOT = [TURBO.x, TURBO.y - 0.052, -0.045];
const manifold = (L, { PY: py }) => () => B((b) => {
  const H = ht('castIron'), x = 0.120, y = py - 0.026, cs = L.cyl;
  for (const c of cs) { const f = roundRect(0.062, 0.038, 0.012); f.holes.push(hole(0, 0, 0.0125)); b.add(ext(f, 0.008, 0, 20), H, 0.0772, py, c.z, 0, Z); for (const q of duct([[0.0733, py, c.z], [0.090, py, c.z], [x - 0.012, y + 0.012, c.z * 0.98], [x, y, c.z * 0.93]], 0.0165, 0.0125, 18, 20)) b.add(q, H); }
  for (const q of duct([[x, y, 0.158], [x, y, 0], [x, y, -0.158]], 0.0225, 0.0185, 24, 24)) b.add(q, H); for (const s of [-1, 1]) b.add(cyl(0.0225, 0.004, 28), H, x, y, s * 0.158, Z);
  for (const q of duct([[x + 0.004, y, -0.045], [x + 0.030, y - 0.004, -0.045], [FOOT[0] - 0.006, y + 0.008, -0.045], [FOOT[0], FOOT[1] - 0.012, -0.045], [FOOT[0], FOOT[1] - 0.002, -0.045]], 0.0215, 0.0170, 22, 26)) b.add(q, H); const f = roundRect(0.094, 0.066, 0.012); f.holes.push(hole(0, 0, 0.0170)); b.add(ext(f, 0.009, 0, 24), H, FOOT[0], FOOT[1] - 0.0048, -0.045, -Z);
});
const FOOTBOLTS = [-1, 1].flatMap((s) => [-1, 1].map((z) => [FOOT[0] + s * 0.038, FOOT[1] + 0.0085, -0.045 + z * 0.024, U]));
const wheel = (r, r0, n, z0, z1, twist, mat) => (b) => { b.add(turned([[0, z0], [r, z0], [r * 0.62, z0 + (z1 - z0) * 0.30], [r0, z1], [0, z1]], 26), mv(mat), 0, 0, 0, Z); for (let i = 0; i < n; i++) b.addM(box(r * 0.62, 0.0009, Math.abs(z1 - z0) * 0.85), mv(mat), new THREE.Matrix4().makeRotationZ((i / n) * PI * 2).multiply(M4(r * 0.62, 0, (z0 + z1) / 2, twist, 0, 0))); };
const turboPart = () => {
  const { x, y } = TURBO, H = ht('castIron'), A = sh('castAlu'), I = sh('castIron'), g = B((b) => {
    // turbine housing
    b.add(torus(0.0335, 0.0165, 44, 18), H, x, y, -0.045); b.add(sleeve(0.0230, 0.0300, -0.098, -0.036, 36), H, x, y, 0, Z); b.add(sleeve(0.0225, 0.0360, -0.0985, -0.0905, 36), H, x, y, 0, Z);
    for (const q of duct([[FOOT[0], FOOT[1] + 0.001, -0.045], [FOOT[0] + 0.004, FOOT[1] + 0.014, -0.045], [FOOT[0] + 0.018, FOOT[1] + 0.028, -0.045]], 0.0205, 0.0165, 20, 12)) b.add(q, H); const f = roundRect(0.094, 0.066, 0.012); f.holes.push(hole(0, 0, 0.0165)); b.add(ext(f, 0.008, 0, 24), H, FOOT[0], FOOT[1] + 0.0042, -0.045, -Z);
    // bearing housing with its oil pipes
    b.add(sleeve(0.0075, 0.0235, -0.030, 0.020, 34), I, x, y, 0, Z); b.add(sleeve(0.0232, 0.0330, -0.0320, -0.0275, 34), I, x, y, 0, Z); b.add(cyl(0.0085, 0.012, 6), fx('brass'), x, y + 0.027, -0.004); b.add(pipe([[x, y + 0.034, -0.004], [x - 0.008, y + 0.058, -0.006], [0.120, PY + 0.085, -0.020], [0.098, PY + 0.030, -0.100], [0.074, 0.190, -0.100]], 0.0030, 10), fx('steel'));
    b.add(pipe([[x, y - 0.022, 0.004], [x - 0.004, y - 0.060, 0.010], [0.150, 0.180, 0.012], [0.110, 0.085, 0.010], [0.078, 0.062, 0.008]], 0.0062, 12), fx('steel'));
    // compressor housing
    b.add(torus(0.0350, 0.0150, 44, 18), A, x, y, 0.035); b.add(sleeve(0.0240, 0.0450, 0.0180, 0.0230, 40), A, x, y, 0, Z); b.add(sleeve(0.0225, 0.0290, 0.040, 0.078, 36), A, x, y, 0, Z); b.add(sleeve(0.0200, 0.0224, 0.074, 0.096, 36), A, x, y, 0, Z); b.add(sleeve(0.0112, 0.0150, y - 0.002, y + 0.026, 24), A, 0.1465, 0, 0.035);
    b.add(cyl(0.015, 0.020, 26), fx('machined'), x + 0.052, y - 0.018, 0.020, Z); b.rod([x + 0.052, y - 0.018, 0.010], [x + 0.044, y - 0.006, -0.050], 0.0022, fx('steel')); // boost actuator and its rod
  }), spin = B((b) => { b.add(cyl(0.0042, 0.110, 18), mv('steel'), 0, 0, -0.002, Z); wheel(0.0215, 0.0062, 11, -0.032, -0.060, 0.62, 'blackOxide')(b); wheel(0.0215, 0.0058, 12, 0.030, 0.060, -0.62, 'machined')(b); b.add(cyl(0.0055, 0.008, 6), mv('brass'), 0, 0, 0.063, Z); });
  spin.position.set(x, y, 0); g.add(spin); g.userData.spin = spin; return g;
};
const stackPart = () => {
  const [x, top, z] = STACK, y = TURBO.y, P = ht('steel'), g = B((b) => {
    b.add(sleeve(0.0230, 0.0360, -0.1065, -0.0990, 36), P, x, y, 0, Z); for (const q of duct([[x, y, -0.099], [x, y, -0.122], [x, y + 0.012, -0.148], [x, y + 0.045, z], [x, y + 0.12, z], [x, 0.600, z]], 0.0260, 0.0225, 26, 50)) b.add(q, P);
    b.add(turned([[0.0225, 0.570], [0.046, 0.580], [0.054, 0.594], [0.054, 0.846], [0.046, 0.860], [0.0260, 0.868], [0.0260, top - 0.028], [0.0225, top - 0.028], [0.0225, 0.570]], 40), fx('steel'), x, 0, z); for (const yy of [0.63, 0.81]) b.add(torus(0.0542, 0.0022, 40, 8).rotateX(Z), fx('blackOxide'), x, yy, z);
    b.add(rbox(0.010, 0.030, 0.012, 0.002), fx('blackOxide'), x, top - 0.026, z - 0.030); b.add(sleeve(0.0355, 0.0400, -0.1075, -0.0980, 40), fx('chrome'), x, y, 0, Z);
  }), cap = B((b) => { b.add(cyl(0.0300, 0.0030, 34), fx('blackOxide'), 0, 0, 0.030); b.add(rbox(0.014, 0.004, 0.030, 0.001), fx('blackOxide'), 0, 0.002, 0.002); b.add(box(0.014, 0.012, 0.012), fx('steel'), 0, 0.001, -0.014); });
  cap.position.set(x, top - 0.012, z - 0.030); g.add(cap); g.userData.cap = cap; return g;
};
// ---- fuel ----
const at = [0.0020, 0, -0.0145], JY = D + 0.0112;
const injectorPart = () => B((b) => {
  const A = (g, k, x, y, z, ...r) => b.add(g, fx(k), at[0] + x, JY + y, at[2] + z, ...r); A(turned([[0, -0.0035], [0.0022, -0.0030], [0.0032, 0.001], [0.0062, 0.003], [0.0062, 0.0185], [0.0095, 0.0200], [0.0095, 0.148], [0.0085, 0.152], [0.0085, 0.192], [0, 0.192]], 26), 'steel', 0, 0, 0);
  A(cyl(0.0110, 0.012, 6), 'machined', 0, 0.160, 0); A(rbox(0.017, 0.022, 0.026, 0.003), 'plasticBlue', 0, 0.196, 0.008); A(rbox(0.012, 0.012, 0.012, 0.002), 'plastic', 0, 0.198, 0.026); A(cyl(0.0052, 0.012, 14), 'machined', -0.0135, 0.1835, 0, 0, 0, Z); A(rbox(0.044, 0.005, 0.016, 0.0015), 'steel', -0.026, 0.1540, 0); A(torus(0.0064, 0.0011, 20, 8).rotateX(Z), 'copper', 0, 0.003, 0);
});
const RAIL = { x: -0.112, y: D + 0.142, z0: -0.172, z1: 0.108 }, RAILBOLTS = [-0.100, 0.060].map((z) => [-0.0965, D + 0.0705, z, LEFT]);
const pipesPart = (L) => () => B((b) => {
  const { x, y, z0, z1 } = RAIL; b.add(cyl(0.0105, z1 - z0, 24), fx('steel'), x, y, (z0 + z1) / 2, Z); for (const z of [z0, z1]) b.add(cyl(0.0080, 0.010, 6), fx('brass'), x, y, z, Z);
  for (const [, , z] of RAILBOLTS) { b.beam([x, y - 0.004, z], [-0.0945, D + 0.076, z], 0.014, 0.005, fx('steel')); b.add(rbox(0.006, 0.022, 0.018, 0.0015), fx('steel'), -0.0925, D + 0.0705, z); }
  for (const c of L.cyl) { const zi = c.z + at[2], zr = Math.max(z0 + 0.012, Math.min(z1 - 0.012, zi - Math.sign(c.z) * 0.008)), yi = JY + 0.1835; b.add(cyl(0.0050, 0.012, 6), fx('machined'), x, y + 0.013, zr); b.add(pipe([[x, y + 0.017, zr], [x + 0.002, y + 0.044, zr], [x + 0.030, y + 0.062, (zr + zi) / 2], [-0.045, yi + 0.006, zi], [-0.0195, yi, zi]], 0.0030, 10), fx('steel')); b.add(cyl(0.0056, 0.010, 6), fx('machined'), -0.0205, yi, zi, 0, 0, Z); }
  b.add(pipe([[PUMP.x, PUMP.y + 0.040, 0.085], [PUMP.x + 0.004, PUMP.y + 0.058, 0.070], [-0.105, 0.185, 0.020], [-0.103, 0.260, 0.000], [-0.108, y - 0.026, 0.000], [x, y - 0.009, 0.000]], 0.0034, 10), fx('steel'));
});
const PZ1 = 0.0545 + 0.143, PUMPB = [[0, 0.0385], [-0.0370, 0.0060], [-0.0120, -0.0375]];
const pumpPart = () => B((b) => {
  const { x, y } = PUMP, A = sh('castAlu'); b.add(turned([[0, PZ1], [0.0270, PZ1], [0.0270, PZ1 - 0.012], [0.0330, PZ1 - 0.020], [0.0330, PZ1 - 0.088], [0.0240, PZ1 - 0.100], [0, PZ1 - 0.100]].reverse(), 34), A, x, y, 0, Z); for (const [dx, dy] of PUMPB) { b.add(cyl(0.0090, 0.012, 18), A, x + dx, y + dy, PZ1 - 0.006, Z); b.beam([x + dx * 0.5, y + dy * 0.5, PZ1 - 0.006], [x + dx, y + dy, PZ1 - 0.006], 0.014, 0.011, A); }
  for (let i = 0; i < 3; i++) { const a = PI / 2 + (i / 3) * PI * 2; b.add(cyl(0.0125, 0.018, 22), A, x + Math.cos(a) * 0.034, y + Math.sin(a) * 0.034, PZ1 - 0.056, 0, 0, a - Z); } b.add(cyl(0.0050, 0.012, 6), fx('machined'), x, y + 0.045, 0.085 + 0.0565 - 0.0565);
  b.add(rbox(0.026, 0.024, 0.030, 0.003), fx('plasticBlue'), x - 0.012, y + 0.010, PZ1 - 0.112); b.add(rbox(0.014, 0.012, 0.012, 0.002), fx('plastic'), x - 0.012, y + 0.010, PZ1 - 0.132);
});
const FF = { x: -0.140, y: 0.014, z: 0.004 };
const fuelFilter = () => B((b) => {
  const { x, y, z } = FF; b.add(turned([[0, -0.056], [0.0200, -0.056], [0.0280, -0.048], [0.0290, -0.040], [0.0290, 0.034], [0.0270, 0.038], [0, 0.038]], 36), sh('white'), x, y, z); b.add(cyl(0.012, 0.012, 20), fx('plasticAmber'), x, y - 0.062, z); b.add(rbox(0.052, 0.020, 0.062, 0.005), sh('castAlu'), x + 0.004, y + 0.048, z); b.add(rbox(0.010, 0.036, 0.100, 0.002), sh('castAlu'), -0.1015, y + 0.034, z);
  b.add(pipe([[x, y + 0.060, z + 0.018], [x - 0.004, y + 0.080, z + 0.030], [PUMP.x - 0.020, PUMP.y - 0.010, 0.075], [PUMP.x - 0.020, PUMP.y + 0.002, 0.100]], 0.0048, 12), fx('rubber')); b.add(pipe([[x - 0.018, y + 0.050, z - 0.016], [x - 0.048, y + 0.044, z - 0.030], [-0.232, -0.040, -0.080], [-0.284, -0.200, -0.190], [-0.285, -0.232, -0.215]], 0.0048, 12), fx('rubber'));
});
const FFBOLTS = [-1, 1].map((s) => [-0.1068, FF.y + 0.034, FF.z + s * 0.040, LEFT]);
// ---- alternator ----
const AZ = { f: -0.2205, b: -0.302, r: -0.640, s0: -0.360, s1: -0.580 };
const altPart = () => B((b) => {
  const G = sh('green'), C = fx('copper'), len = AZ.s0 - AZ.s1, zc = (AZ.s0 + AZ.s1) / 2;
  b.add(sleeve(0.1770, 0.1840, AZ.b, AZ.f, 64), G, 0, 0, 0, Z); b.add(sleeve(0.1600, 0.1840, AZ.b - 0.008, AZ.b, 64), G, 0, 0, 0, Z); b.add(sleeve(0.1600, 0.1680, AZ.r, AZ.b, 64), G, 0, 0, 0, Z);
  for (let i = 0; i < 40; i++) { const a = (i / 40) * PI * 2; if (Math.sin(a) < -0.86 || Math.sin(a) > 0.90) continue; b.add(box(0.012, 0.003, AZ.b - AZ.r - 0.030), G, Math.cos(a) * 0.173, Math.sin(a) * 0.173, (AZ.b + AZ.r) / 2, 0, 0, a); }
  for (const s of [-1, 1]) { b.beam([s * 0.040, 0.176, AZ.f - 0.006], [s * 0.058, 0.196, AZ.f - 0.006], 0.022, 0.0115, G); b.add(cyl(0.012, 0.0115, 22), G, s * 0.058, 0.196, AZ.f - 0.006, Z); b.beam([s * 0.120, -0.105, zc], [s * 0.170, -0.158, zc], 0.016, len + 0.04, G); b.add(rbox(0.110, 0.012, len + 0.060, 0.003), G, s * 0.195, RAILY + 0.006, zc); }
  b.add(sleeve(0.1100, 0.1602, AZ.s1, AZ.s0, 64), fx('steel'), 0, 0, 0, Z); for (let i = 0; i < 48; i++) { const a = (i / 48) * PI * 2; b.add(box(0.016, 0.0070, len + 0.030), C, Math.cos(a) * 0.1195, Math.sin(a) * 0.1195, zc, 0, 0, a); }
  for (const z of [AZ.s0 + 0.018, AZ.s1 - 0.018]) { b.add(torus(0.1310, 0.0175, 64, 14), C, 0, 0, z); for (let i = 0; i < 24; i++) { const a = (i / 24) * PI * 2; b.add(torus(0.0178, 0.0016, 14, 6), fx('white'), Math.cos(a) * 0.1310, Math.sin(a) * 0.1310, z, Z, a, 0); } }
  b.add(rbox(0.150, 0.014, 0.170, 0.003), G, 0, 0.170, -0.470);
});
const ALTBOLTS = [...[-1, 1].map((s) => [s * 0.058, 0.196, AZ.f - 0.0120, BACK]), ...[-1, 1].flatMap((s) => [-0.385, -0.555].map((z) => [s * 0.222, RAILY + 0.0125, z, U]))];
const rotorPart = () => B((b) => {
  const S = mv('steel'), C = mv('copper'), zc = (AZ.s0 + AZ.s1) / 2, len = AZ.s0 - AZ.s1; b.add(cyl(0.0220, 0.440, 34), mv('machined'), 0, 0, -0.490, Z); b.add(cyl(0.0720, 0.006, 48), S, 0, 0, -0.2668, Z); b.add(turned([[0.020, -0.270], [0.040, -0.272], [0.030, -0.300], [0.022, -0.306]].reverse(), 34), S, 0, 0, 0, Z);
  // Four poles, wound north and south by turns
  for (let i = 0; i < 4; i++) { const m = new THREE.Matrix4().makeRotationZ(i * Z + PI / 4), A = (g, k, x, y, z) => b.addM(g, k, m.clone().multiply(M4(x, y, z))); A(rbox(0.052, 0.074, len, 0.003), S, 0, 0.054, zc); const s = new THREE.Shape(); s.absarc(0, 0, 0.1068, Z - 0.52, Z + 0.52, false); s.lineTo(-0.040, 0.082).lineTo(0.040, 0.082).closePath(); A(ext(s, len, 0, 20), S, 0, 0, zc); for (const q of [-1, 1]) A(rbox(0.017, 0.044, len + 0.020, 0.005), C, q * 0.0345, 0.058, zc); for (const q of [-1, 1]) A(rbox(0.074, 0.044, 0.014, 0.005), C, 0, 0.058, zc + q * (len / 2 + 0.006)); }
  b.add(sleeve(0.0215, 0.1040, -0.3275, -0.3235, 48), S, 0, 0, 0, Z); for (let i = 0; i < 16; i++) { const a = (i / 16) * PI * 2; b.add(box(0.034, 0.0022, 0.014), S, Math.cos(a) * 0.086, Math.sin(a) * 0.086, -0.3165, 0, 0, a + 0.5); }
  b.add(sleeve(0.0220, 0.0470, -0.692, -0.664, 40), S, 0, 0, 0, Z); for (let i = 0; i < 18; i++) { const a = (i / 18) * PI * 2; b.add(box(0.006, 0.0055, 0.034), C, Math.cos(a) * 0.0455, Math.sin(a) * 0.0455, -0.678, 0, 0, a); } b.add(box(0.0024, 0.0006, 0.020), mv('white'), 0, 0.0223, -0.7000);
});
const ROTORBOLTS = [0, 1, 2, 3, 4, 5].map((i) => [Math.sin((i / 6) * PI * 2) * 0.056, Math.cos((i / 6) * PI * 2) * 0.056, -0.2700, BACK]);
const rearPart = () => B((b) => {
  const G = sh('green'), s = new THREE.Shape(); s.absarc(0, 0, 0.1680, 0, PI * 2, false); s.holes.push(hole(0, 0, 0.0560)); for (let i = 0; i < 16; i++) { const a = (i / 16) * PI * 2 + 0.2, q = new THREE.Path(), r0 = 0.088, r1 = 0.136, w = 0.10; q.absarc(0, 0, r1, a - w, a + w, false); q.absarc(0, 0, r0, a + w, a - w, true); s.holes.push(q); }
  b.add(ext(s, 0.010, 0, 40), G, 0, 0, AZ.r - 0.0055); b.add(sleeve(0.0640, 0.0720, -0.716, AZ.r - 0.010, 44), G, 0, 0, 0, Z); b.add(turned([[0, -0.722], [0.0660, -0.722], [0.0720, -0.716], [0.0640, -0.714], [0, -0.714]], 44), G, 0, 0, 0, Z); b.add(sleeve(0.0222, 0.0360, -0.664, -0.646, 34), fx('machined'), 0, 0, 0, Z); b.add(sleeve(0.0360, 0.0565, -0.6605, -0.6480, 34), G, 0, 0, 0, Z);
  b.add(sleeve(0.0500, 0.0635, -0.692, -0.668, 40), fx('steel'), 0, 0, 0, Z); for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2; b.add(rbox(0.010, 0.016, 0.032, 0.002), fx('copper'), Math.cos(a) * 0.0570, Math.sin(a) * 0.0570, -0.680, 0, 0, a); }
});
const REARBOLTS = [0, 1, 2, 3, 4, 5].map((i) => { const a = (i / 6) * PI * 2 + 0.52; return [Math.cos(a) * 0.1535, Math.sin(a) * 0.1535, AZ.r - 0.0108, BACK]; });
const avrPart = () => B((b) => {
  const y = 0.177; b.add(rbox(0.082, 0.0024, 0.066, 0.0008), fx('greenDark'), 0, y + 0.007, -0.470); for (const s of [-1, 1]) for (const z of [-0.027, 0.027]) b.add(cyl(0.0032, 0.006, 12), fx('brass'), s * 0.036, y + 0.003, -0.470 + z); b.add(rbox(0.030, 0.018, 0.012, 0.001), fx('blackOxide'), -0.018, y + 0.017, -0.492); for (const [x, z] of [[0.016, -0.488], [0.030, -0.488]]) b.add(cyl(0.0058, 0.016, 18), fx('plasticBlue'), x, y + 0.016, z); b.add(rbox(0.018, 0.008, 0.010, 0.001), fx('plasticAmber'), -0.024, y + 0.012, -0.455); b.add(rbox(0.044, 0.009, 0.009, 0.001), fx('plasticBlue'), 0.012, y + 0.013, -0.445);
});
const AVRBOLTS = [-1, 1].map((s) => [s * 0.036, 0.1856, -0.443, U]).concat([-1, 1].map((s) => [s * 0.036, 0.1856, -0.497, U]));
const lidPart = () => B((b) => { const G = sh('green'), y0 = 0.177, h = 0.072; for (const s of [-1, 1]) { b.add(rbox(0.004, h, 0.170, 0.001), G, s * 0.073, y0 + h / 2, -0.470); b.add(rbox(0.150, h, 0.004, 0.001), G, 0, y0 + h / 2, -0.470 + s * 0.083); } b.add(rbox(0.158, 0.005, 0.178, 0.002), G, 0, y0 + h + 0.0025, -0.470); b.add(rbox(0.050, 0.0006, 0.030, 0.0002), fx('yellow'), 0, y0 + h + 0.0053, -0.470); for (const s of [-1, 1]) b.add(cyl(0.014, 0.012, 20), fx('blackOxide'), -0.079, y0 + 0.030, -0.470 + s * 0.030, 0, 0, Z); });
const LIDBOLTS = [-1, 1].flatMap((s) => [-1, 1].map((q) => [s * 0.066, 0.2540, -0.470 + q * 0.076, U]));
// ---- control panel, battery, transfer switch ----
export const SPOTS = { lcd: [0.386, -0.8275], knob: [0.225, -0.770], stop: [0.225, -0.895], leds: [0.300, [-0.905, -0.853, -0.802, -0.750]] }; // y, z on the face
const panelPart = () => {
  const { x, y0, y1, z0, z1 } = PANEL, h = y1 - y0, w = z1 - z0, zc = (z0 + z1) / 2, g = B((b) => { b.add(rbox(0.084, h, w, 0.006), sh('white'), x - 0.042, (y0 + y1) / 2, zc); b.add(rbox(0.004, h - 0.020, w - 0.020, 0.002), sh('graphite'), x + 0.001, (y0 + y1) / 2, zc); b.add(rbox(0.006, 0.090, 0.176, 0.003), sh('plastic'), x + 0.003, SPOTS.lcd[0], SPOTS.lcd[1]); b.add(cyl(0.016, 0.004, 26), fx('chrome'), x + 0.004, SPOTS.knob[0], SPOTS.knob[1], 0, 0, Z); b.add(cyl(0.022, 0.004, 28), fx('yellow'), x + 0.004, SPOTS.stop[0], SPOTS.stop[1], 0, 0, Z); cable(b, 'rubber', [[x - 0.050, y0 + 0.004, zc], [x - 0.060, y0 - 0.050, zc + 0.030], [-0.030, 0.120, -0.735], [-0.070, 0.208, -0.560], [-0.0790, 0.207, -0.500]], 0.0085); }),
    knob = B((b) => { b.add(cyl(0.0125, 0.012, 24), fx('plastic'), 0.006, 0, 0, 0, 0, Z); b.add(rbox(0.008, 0.026, 0.006, 0.002), fx('plastic'), 0.013, 0, 0); b.add(box(0.0006, 0.010, 0.0016), fx('white'), 0.0172, 0.007, 0); }), stop = B((b) => b.add(turned([[0, 0], [0.007, 0], [0.007, 0.010], [0.0185, 0.012], [0.0185, 0.018], [0.0150, 0.022], [0, 0.023]], 30), fx('plasticRed'), 0, 0, 0, 0, 0, -Z));
  knob.position.set(x + 0.005, ...SPOTS.knob); stop.position.set(x + 0.004, ...SPOTS.stop); g.add(knob, stop); Object.assign(g.userData, { knob, stop }); return g;
};
const PANELBOLTS = [PANEL.y0 + 0.016, PANEL.y1 - 0.016].flatMap((y) => [PANEL.z0 + 0.016, PANEL.z1 - 0.016].map((z) => [PANEL.x + 0.0035, y, z, RIGHT]));
const BAT = { x: 0.284, y: -0.232, z: 0.050 };
const batteryPart = () => B((b) => {
  const { x, y, z } = BAT; b.add(rbox(0.066, 0.092, 0.150, 0.004), sh('plastic'), x, y + 0.046, z); b.add(rbox(0.068, 0.012, 0.152, 0.003), sh('plasticGrey'), x, y + 0.098, z); for (const [s, k] of [[-1, 'plasticRed'], [1, 'plastic']]) { b.add(cyl(0.0075, 0.012, 18), fx('steel'), x, y + 0.109, z + s * 0.052); b.add(rbox(0.018, 0.009, 0.020, 0.002), fx(k), x, y + 0.110, z + s * 0.052); }
  cable(b, 'plasticRed', [[x, y + 0.111, z - 0.052], [x - 0.010, y + 0.122, z - 0.090], [0.236, -0.060, -0.100], [0.170, -0.050, -0.165], [0.140, -0.075, -0.190]]); cable(b, 'plastic', [[x, y + 0.111, z + 0.052], [x - 0.012, y + 0.126, z + 0.070], [0.244, -0.070, 0.060], [0.180, -0.028, 0.040], [0.120, 0.012, 0.030], [0.098, 0.014, 0.020]]);
});
const BATBOLTS = [-1, 1].map((s) => [BAT.x, BAT.y + 0.1150, BAT.z + s * 0.052, U]);
const cabinet = () => B((b) => {
  const { x, y0, y1, z, w, d } = ATS, K = fx('plasticGrey'), y = (y0 + y1) / 2 + 0.03, h = y1 - y0 - 0.06; b.add(rbox(w, h, 0.006, 0.002), K, x, y, z - d / 2 + 0.003); for (const s of [-1, 1]) { b.add(rbox(0.006, h, d, 0.002), K, x + s * (w / 2 - 0.003), y, z); b.add(rbox(w, 0.006, d, 0.002), K, x, y + s * (h / 2 - 0.003), z); b.add(rbox(0.030, 0.062, d - 0.010, 0.003), fx('blackOxide'), x + s * (w / 2 - 0.030), y0 + 0.031, z); }
  b.add(box(w - 0.030, h - 0.040, 0.003), fx('galv'), x, y, z - d / 2 + 0.010);
  // Three bars feed the building; the mains comes in on the left, the generator on the right
  for (let k = 0; k < 3; k++) { b.add(box(w - 0.070, 0.012, 0.004), fx('copper'), x, 0.215 - k * 0.022 + 0.045, z - d / 2 + 0.030); for (const q of [SLOT.kn, SLOT.kg]) { b.add(pipe([[q - 0.028 + k * 0.028, 0.138, z - 0.010], [q - 0.028 + k * 0.028, 0.170, z - 0.014], [q - 0.028 + k * 0.028, 0.260 - k * 0.022, z - d / 2 + 0.033]], 0.0042, 8), fx(['plasticAmber', 'blackOxide', 'plasticGrey'][k])); b.add(pipe([[q - 0.028 + k * 0.028, -0.026, z - 0.010], [q - 0.028 + k * 0.028, -0.070, z - 0.012], [q * 0.6 + x * 0.4 - 0.020 + k * 0.014, -0.170, z - 0.040], [q * 0.6 + x * 0.4 - 0.020 + k * 0.014, y0 + 0.066, z - 0.040]], 0.0042, 8), fx(['plasticAmber', 'blackOxide', 'plasticGrey'][k])); } }
});
const doorPart = () => B((b) => { const { x, y0, y1, z, w, d } = ATS, K = fx('plasticGrey'), zf = z + d / 2, y = (y0 + y1) / 2 + 0.03, h = y1 - y0 - 0.06; b.add(rbox(w - 0.004, h - 0.004, 0.006, 0.003), K, x, y, zf + 0.003); b.add(rbox(0.012, 0.070, 0.012, 0.003), fx('chrome'), x + w / 2 - 0.024, y, zf + 0.012); for (const s of [-1, 1]) b.add(cyl(0.006, 0.050, 14), fx('blackOxide'), x - w / 2 + 0.002, y + s * h * 0.36, zf); b.add(rbox(0.060, 0.052, 0.0008, 0.0002), fx('yellow'), x, 0.020, zf + 0.0065); });
const DOORBOLTS = [-1, 1].map((s) => [ATS.x + ATS.w / 2 - 0.018, 0.060 + s * 0.300, ATS.z + ATS.d / 2 + 0.0068, N]);
const contactor = (k) => () => {
  const x = SLOT[k], z = ATS.z - 0.020, g = B((b) => { b.add(rbox(0.110, 0.150, 0.070, 0.004), fx('plastic'), x, 0.056, z - 0.010); b.add(rbox(0.100, 0.060, 0.022, 0.004), fx('plasticGrey'), x, 0.056, z + 0.034); for (let i = 0; i < 3; i++) for (const y of [-0.006, 0.118]) { b.add(rbox(0.018, 0.014, 0.010, 0.001), fx('brass'), x - 0.028 + i * 0.028, y, z + 0.022); b.add(cyl(0.0045, 0.005, 14), fx('steel'), x - 0.028 + i * 0.028, y, z + 0.029, Z); } });
  const arm = B((b) => { b.add(rbox(0.030, 0.022, 0.016, 0.002), fx('white'), 0, 0, 0); b.add(box(0.022, 0.0022, 0.0004), fx('plasticRed'), 0, 0, 0.0083); }); arm.position.set(x, 0.056, z + 0.047); g.add(arm); g.userData.arm = arm; return g;
};
const KBOLTS = (k) => [[SLOT[k] - 0.046, 0.138, ATS.z + 0.006, N], [SLOT[k] + 0.046, -0.026, ATS.z + 0.006, N]].map(([x, y, , d]) => [x, y - (y > 0.1 ? 0.0165 : -0.0165) * 0.2, ATS.z + 0.0155, d]);

export const extras = {
  before: (L, id) => [
    { id: id('skid'), name: 'Chassis and fuel tank', kind: 'Chassis', build: skid, fixed: true, still: true, big: true, ex: [0, 0, 0], text: 'Two steel rails carry the whole set, and the box between them is the fuel tank. The engine stands on rubber, so its shaking stays off the chassis.', facts: [['Tank', '60 litres'], ['At full load', 'About 5 hours']] },
    { id: id('hoseT'), need: [id('head'), id('rad')], name: 'Top hose', kind: 'Cooling', on: id('block'), build: tube(HOSET, 0.0160, 0.0122, 0.0172), out: [-0.8, 0.6, 0], ex: [-0.10, 0.05, 0], lay: [0.3, 0, 0], text: 'Carries hot coolant from the back of the head, along the side of the engine, to the top of the radiator.', facts: [['Bore', '29 mm']], bolts: [3, 7, 4, 10, 'screwdriver', ...[0.022, 0.978].map((t) => [...clampPt(HOSET, t, 0.0172), U])] },
    { id: id('hoseB'), need: [id('water'), id('rad')], name: 'Bottom hose', kind: 'Cooling', on: id('block'), build: tube(HOSEB, 0.0160, 0.0122, 0.0172), out: [-0.9, 0.3, 0.2], ex: [-0.11, -0.02, 0], lay: [0.2, 0, 0], text: 'Brings cooled water back from the bottom of the radiator to the pump.', facts: [['Bore', '29 mm']], bolts: [3, 7, 4, 10, 'screwdriver', ...[0.022, 0.978].map((t) => [...clampPt(HOSEB, t, 0.0172), U])] },
    { id: id('rad'), name: 'Radiator', kind: 'Cooling', on: id('skid'), by: [id('hoseT'), id('hoseB')], build: radPart, out: N, ex: [0, 0, 0.30], lay: [-Z, 0, 0], big: true, text: 'Engine heat leaves here: about as much heat goes into the coolant as goes out as electricity. The shroud makes the fan pull its air through the core.', facts: [['Coolant', `${L.spec.coolant} litres`], ['Boils over at', '108 °C']], bolts: [25, 13, 8, 20, 'socket', ...RADBOLTS] },
    { id: id('fan'), name: 'Cooling fan', kind: 'Cooling', on: id('pulley'), by: [id('rad')], build: fan, at: { p: [0, 0, 0] }, out: N, ex: [0, 0, 0.12], lay: [-Z, 0, 0], text: 'Bolted to the front of the crankshaft, so it turns whenever the engine does. A standing generator has no wind to cool it: without this fan it overheats under load.', facts: [['Blades', '8'], ['Diameter', '355 mm']], bolts: [10, 10, 6, 16, 'socket', ...FANBOLTS] },
    { id: id('filter'), name: 'Air filter', kind: 'Intake', on: id('turbo'), build: filterPart, out: N, ex: [0, 0, 0.14], lay: [-Z, 0, 0], wear: 'filter', dirty: true, text: 'Stops dust before it hits the compressor wheel, whose blade tips move faster than sound. When it clogs, the engine runs short of air and smokes black.', facts: [['Element', 'Pleated paper']], bolts: [3, 7, 4, 10, 'screwdriver', [TURBO.x, TURBO.y + 0.0287, 0.093, U]] },
    { id: id('charge'), need: [id('turbo'), id('intake')], name: 'Boost pipe', kind: 'Intake', on: id('block'), build: tube(CHARGE, 0.0190, 0.0152, 0.0204), out: U, ex: [0, 0.16, 0], lay: [Z, 0, 0], text: 'Takes the compressed air over the top of the engine to the intake manifold. Loosen it and the boost blows out into the room.', facts: [['Pressure', 'Up to 0.9 bar over the air outside']], bolts: [5, 7, 5, 12, 'screwdriver', [CHARGE[0][0] - 0.0204, CHARGE[0][1] + 0.005, CHARGE[0][2], LEFT], [CHARGE.at(-1)[0] - 0.0204, CHARGE.at(-1)[1] + 0.006, CHARGE.at(-1)[2], LEFT]] },
    { id: id('intake'), name: 'Intake manifold', kind: 'Intake', on: id('block'), need: [id('head')], by: [id('charge')], build: intake(L), out: LEFT, ex: [-0.13, 0, 0], lay: [0, 0, 0], big: true, text: 'There is no throttle. A diesel always breathes as much air as it can, and only the amount of fuel changes.', facts: [['Runners', '4'], ['Throttle', 'None']], bolts: [10, 10, 6, 18, 'socket', ...L.cyl.flatMap((c) => [-1, 1].map((z) => [-0.0803, PY, c.z + z * 0.0245, LEFT]))] },
  ],
  manifold,
  piston: () => B((b) => {
    const A = mv('castAlu'), dy = (y) => y, r = 0.0417, bowl = [[0, 0.0268], [0.008, 0.0225], [0.015, 0.0180], [0.021, 0.0180], [0.0245, 0.0215], [0.0230, 0.0275], [0.0225, 0.0318], [0.0240, 0.0320]]; // the W-shaped bowl in the crown
    b.add(turned([...bowl, [r - 0.0005, 0.0320], [r, 0.0315], [r, 0.0262], [0.0386, 0.0262], [0.0386, 0.0240], [r, 0.0240], [r, 0.0206], [0.0386, 0.0206], [0.0386, 0.0184], [r, 0.0184], [r, 0.0157], [0.0386, 0.0157], [0.0386, 0.0115], [r, 0.0115], [r, -0.0060], [0.0360, -0.0060], [0.0355, 0.0090], [0.0300, 0.0120], [0, 0.0125]].reverse().map(([x, y]) => [x, dy(y)]), 56), A);
    for (const s of [-1, 1]) { const w = new THREE.Shape(); w.absarc(0, 0, r, -0.78, 0.78, false); w.absarc(0, 0, r - 0.0038, 0.78, -0.78, true); w.closePath(); b.add(ext(w, 0.036, 0, 20), A, 0, -0.018, 0, -Z, 0, s > 0 ? 0 : PI); b.add(sleeve(0.0106, 0.0165, 0.0170, 0.0335, 26), A, 0, 0, s > 0 ? 0 : -0.0505, Z); b.add(rbox(0.030, 0.020, 0.012, 0.003), A, 0, 0.008, s * 0.0265); }
    b.add(cyl(0.0024, 0.0004, 12), mv('white'), 0, 0.0321, 0.033);
  }),
  injection: (L, id) => [
    { id: id('pipes'), name: 'Common rail and fuel pipes', kind: 'Fuel system', on: id('head'), need: L.cyl.map((c) => id('inj' + (c.i + 1))), build: pipesPart(L), out: [-0.6, 0.8, 0], ex: [-0.08, 0.13, 0], lay: [0, 0, 0], text: 'The thick tube is a store of diesel at over a thousand bar. Four steel pipes lead from it to the injectors. With this off, no cylinder gets any fuel.', facts: [['Pressure', 'Up to 1,600 bar']], bolts: [22, 13, 8, 20, 'socket', ...RAILBOLTS] },
    ...L.cyl.map((c) => { const n = c.i + 1; return { id: id('inj' + n), name: `Injector ${n}`, kind: 'Fuel system', on: id('head'), by: [id('pipes')], build: injectorPart, at: { p: [0, 0, c.z] }, out: U, ex: [0, 0.40, 0], lay: [Z, 0, 0], small: true, wear: 'injector', dirty: true, text: `Sprays a fine mist straight into cylinder ${n} just before the piston reaches the top. There is no spark: the squeezed air is hot enough to light it. Unplug one and you will hear a gap in the beat.`, facts: [['Opens', '9° before the top'], ['Holes', '7, each finer than a hair']], bolts: [10, 10, 6, 16, 'socket', [at[0] - 0.036, JY + 0.1565, at[2], U]] }; }),
    { id: id('pump'), name: 'High-pressure fuel pump', kind: 'Fuel system', on: id('block'), by: [id('pipes')], build: pumpPart, out: [-0.5, 0, -0.9], ex: [-0.12, -0.02, -0.02], lay: [Z, 0, 0], wear: 'pump', text: 'Three small pistons squeeze the diesel into the rail. It sits behind the water pump on the same shaft, so if the belt goes the fuel stops too.', facts: [['Drive', 'Belt, with the water pump'], ['Blue plug', 'Set by the governor']], bolts: [22, 13, 8, 24, 'wrench', ...PUMPB.map(([x, y]) => [PUMP.x + x, PUMP.y + y, PZ1 - 0.0122, BACK])] },
    { id: id('strain'), name: 'Fuel filter', kind: 'Fuel system', on: id('block'), build: fuelFilter, out: LEFT, ex: [-0.13, -0.02, 0], lay: [0, 0, 0], wear: 'filter', dirty: true, text: 'Catches dirt and water before they reach the pump. A blocked one feels fine at light load, then runs out of breath as soon as you ask for full power.', facts: [['Catches', 'Anything over 4 thousandths of a millimetre']], bolts: [22, 13, 8, 18, 'socket', ...FFBOLTS] },
  ],
  after: (L, id) => [
    { id: id('stack'), need: [id('turbo')], name: 'Exhaust stack and silencer', kind: 'Exhaust', on: id('block'), build: stackPart, out: [0.3, 1, -0.3], ex: [0.06, 0.16, -0.10], lay: [0, 0, Z], big: true, text: 'Leads the exhaust up and away. The flap on top keeps rain out and is blown open by the gas. By the time gas gets here the turbine has already taken a share of its energy.', facts: [['Pipe', '54 mm']], bolts: [15, 10, 6, 22, 'socket', [TURBO.x + 0.0400, TURBO.y, -0.1028, RIGHT]] },
    { id: id('turbo'), name: 'Turbocharger', kind: 'Intake', on: id('block'), need: [id('exhaust')], by: [id('filter'), id('charge'), id('stack')], build: turboPart, out: [0.6, 0.8, 0], ex: [0.10, 0.10, 0], lay: [0, 0, 0], big: true, wear: 'turbo', text: 'Exhaust gas spins the dark wheel, and the bright wheel on the same shaft squeezes air into the engine. It takes a moment to speed up, which is why a sudden load makes the engine sag first.', facts: [['Speed', 'Up to 110,000 rpm'], ['Boost', 'Up to 0.9 bar']], bolts: [25, 13, 8, 20, 'socket', ...FOOTBOLTS] },
    { id: id('altbox'), name: 'Terminal box lid', kind: 'Alternator', on: id('alt'), build: lidPart, out: U, ex: [0, 0.18, 0], text: 'Covers the voltage regulator and the output cables.', facts: [['Output', '400 V between phases, 230 V to neutral']], bolts: [3, 7, 4, 10, 'screwdriver', ...LIDBOLTS] },
    { id: id('avr'), name: 'Voltage regulator', kind: 'Alternator', on: id('alt'), by: [id('altbox')], build: avrPart, out: U, ex: [0, 0.07, 0], small: true, text: 'Watches the output and feeds a small current to the exciter to hold 230 volts. Below 47 hertz it lets the voltage fall on purpose, to take load off a struggling engine.', facts: [['Holds', '230 V'], ['Reacts in', 'A tenth of a second']], bolts: [2, 7, 4, 8, 'screwdriver', ...AVRBOLTS] },
    { id: id('altrear'), name: 'Rear bearing and exciter', kind: 'Alternator', on: id('alt'), by: [], build: rearPart, out: BACK, ex: [0, 0, -0.16], lay: [Z, 0, 0], text: 'Carries the back end of the rotor. The small coils inside are the exciter: they pass current to the spinning rotor without any brushes to wear out.', facts: [['Type', 'Brushless']], bolts: [22, 13, 8, 24, 'socket', ...REARBOLTS] },
    { id: id('altrotor'), name: 'Four-pole rotor', kind: 'Alternator', on: id('fly'), by: [id('alt')], build: rotorPart, at: { p: [0, 0, L.F] }, out: BACK, ex: [0, 0, -0.13], lay: [0, 0, 0], big: true, text: 'Four electromagnets on one shaft, north and south by turns. Each turn sweeps two north poles past every coil, so 1,500 rpm gives 50 cycles a second.', facts: [['Poles', '4'], ['Frequency', '1500 × 4 ÷ 120 = 50 Hz']], bolts: [45, 13, 8, 22, 'socket', ...ROTORBOLTS] },
    { id: id('alt'), name: 'Alternator housing and stator', kind: 'Alternator', on: id('block'), need: [id('altrotor')], by: [id('altrear')], build: altPart, out: BACK, ex: [0, 0, -0.36], lay: [Z, 0, 0], big: true, wear: 'stator', text: 'Three sets of copper coils sit in the slots of an iron ring, a third of a turn apart. The rotor passes them one after another, which makes three-phase power. Too much current cooks their varnish.', facts: [['Rating', '40 kW, 58 A a phase'], ['Phases', '3']], bolts: [45, 17, 10, 30, 'socket', ...ALTBOLTS] },
    { id: id('panel'), name: 'Control panel', kind: 'Controls', on: id('skid'), build: panelPart, out: RIGHT, ex: [0.16, 0, 0], lay: [0, 0, Z], big: true, text: 'Watches the mains, starts the engine when it fails, swaps the building over, and shuts the engine down before a fault can ruin it. It holds the speed too, by choosing how long each injector stays open.', facts: [['Starts after', '3 seconds without mains'], ['Tries', '3 times']], bolts: [3, 7, 4, 14, 'screwdriver', ...PANELBOLTS] },
    { id: id('battery'), name: 'Starting battery', kind: 'Electrical', on: id('skid'), build: batteryPart, out: [0.7, 0.7, 0], ex: [0.14, 0.03, 0], lay: [0, 0, 0], wear: null, text: 'Turns the starter and keeps the controller awake. A flat battery is the commonest reason a standby generator fails on the day it is needed.', facts: [['Voltage', '12 V'], ['Capacity', '90 Ah'], ['Starting current', 'About 700 A']], bolts: [10, 13, 8, 12, 'wrench', ...BATBOLTS] },
    { id: id('ats'), name: 'Transfer switch cabinet', kind: 'Electrical', build: cabinet, fixed: true, still: true, big: true, ex: [0, 0, 0], text: 'Two supplies come in, one goes out. Mains cables on the left, generator cables on the right, and the copper bars at the top feed the workshop. A bypass link keeps the lights on while you work on it.', facts: [['Rating', '80 A']] },
    { id: id('atsdoor'), name: 'Transfer switch door', kind: 'Electrical', on: id('ats'), build: doorPart, out: N, ex: [0, 0, 0.16], lay: [-Z, 0, 0], big: true, text: 'Take it off to watch the two contactors swap over.', facts: [['Danger', '400 V behind it']], bolts: [3, 7, 4, 10, 'screwdriver', ...DOORBOLTS] },
    ...[['kn', 'Mains contactor', 'The left-hand switch. It connects the workshop to the mains and drops out when the mains fails.'], ['kg', 'Generator contactor', 'The right-hand switch. It connects the workshop to the generator. The controller never lets both close together: the generator would be fighting the whole power grid.']].map(([k, name, text]) => ({ id: id(k), name, kind: 'Electrical', on: id('ats'), by: [id('atsdoor')], build: contactor(k), out: N, ex: [0, 0, 0.09], lay: [-Z, 0, 0], text, facts: [['Rating', '80 A, 3 poles']], bolts: [4, 7, 4, 12, 'screwdriver', ...KBOLTS(k)] })),
  ],
};
void inward;
