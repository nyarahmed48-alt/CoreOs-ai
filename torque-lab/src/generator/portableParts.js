// The portable generator, part by part. Metres, origin on the crankshaft centre, crank axis along x with the
// recoil starter at -x and the alternator at +x, cylinder upwards, control panel facing +z. The engine's
// dimensions come from the same GEN table the physics uses, so what you see is what is simulated.
import * as THREE from 'three';
import { Builder, PI, V, box, rbox, cyl, torus, turned, ext, poly, hole, pipe, ball, roundRect } from '../core/geo.js';
import { geometry } from '../engine/physics.js';
import { GEN } from './genset.js';
import { skin } from '../engine/skin.js';
import { M4, inward, drilledBox, patchSurface, sleeve, duct, inset, gear } from '../engine/shapes.js';
import { canvasTexture } from '../core/textures.js';

export const G = geometry(GEN), CROWN = 0.024, DECK = GEN.stroke / 2 + GEN.rod + CROWN + GEN.squish, D = DECK + GEN.gasket;
const RB = GEN.bore / 2, VX = GEN.valve.x, Z = PI / 2, DOMEH = GEN.dome - Math.sqrt(GEN.dome ** 2 - RB ** 2), DC = D + DOMEH - GEN.dome;
export const VY = D + 0.0070, TOP = D + 0.022;                                  // valve seat height, top face of the head
export const CAM = { x: VX, y: -0.0294, z: -0.054 }, ARM = 0.027, PIVOT = { y: 0.1885, z: CAM.z + ARM }, TIP = 0.1835; // camshaft, rocker arm and valve tip
const FOOT = CAM.y + GEN.cam.base, RODTOP = 0.1835;
const PD = [0.30, 0.80, 0.52].map((v) => v / Math.hypot(0.30, 0.80, 0.52)); export const PLUG = { p: [0.0118, D + 0.0040, 0.0185], d: PD };
export const TAIL = [0.232, 0.150, -0.150], ROPE = V(-0.168, 0.052, 0.074), PULL = V(-0.50, 0.62, 0.60).normalize();
const X = [1, 0, 0], NX = [-1, 0, 0], N = [0, 0, 1], U = [0, 1, 0], NZ = [0, 0, -1];

const sh = (n) => skin('shell', n), fx = (n) => skin('fixed', n), mv = (n) => skin('move', n), ht = (n) => skin('hot', n);
const B = (fn) => { const b = new Builder(), g = new THREE.Group(); fn(b, g); b.build(g); return g; };
const arc = (r, a0, a1, n, cx = 0, cy = 0) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
// Along the crank axis: tx turns a [radius, x] profile about x; px extrudes a (z, y) outline to a thickness centred on x.
const tx = (b, p, mat, y = 0, z = 0, seg = 36) => b.add(turned(p, seg), mat, 0, y, z, 0, 0, -Z);
const px = (b, shape, depth, x, mat, bevel = 0, curve = 16) => b.add(ext(shape, depth, bevel, curve), mat, x, 0, 0, 0, -Z, 0);
const sx = (b, r0, r1, x0, x1, mat, y = 0, z = 0, seg = 36) => b.add(sleeve(r0, r1, x0, x1, seg), mat, 0, y, z, 0, 0, -Z);
const holed = (shape, ...h) => { shape.holes.push(...h); return shape; };
const ringPts = (n, r, a0 = 0) => Array.from({ length: n }, (_, i) => { const a = a0 + (i / n) * PI * 2; return [Math.cos(a) * r, Math.sin(a) * r]; }); // [z, y]
const pathOf = (pts) => new THREE.Path(pts.slice().reverse().map(([x, y]) => new THREE.Vector2(x, y)));

// ---- engine castings ----
const CASE = [[-0.090, -0.085], [0.055, -0.085], [0.072, -0.068], [0.072, 0.045], [0.058, 0.062], [-0.078, 0.062], [-0.108, 0.022], [-0.108, -0.062]];
export const COVERBOLTS = [[-0.082, -0.076], [0.050, -0.076], [0.063, 0.036], [-0.076, 0.050], [-0.099, -0.02], [0.064, -0.02]];
const crankcase = () => B((b) => {
  const A = sh('castAlu'), o = CASE, i = inset(CASE, 0.007);
  b.add(ext(poly([o[5], o[6], o[7], o[0], o[1], o[2], o[3], o[4], i[4], i[3], i[2], i[1], i[0], i[7], i[6], i[5]]), 0.102, 0), A, 0.004, 0, 0, 0, -Z);   // floor and walls
  px(b, poly(o, [hole(0, 0, 0.0262)]), 0.008, -0.051, A); sx(b, 0.0262, 0.034, -0.062, -0.040, A);
  drilledBox(b, A, [-0.047, 0.055], [0.055, 0.0625], [-0.078, 0.058], { py: [[0, 0, 0.0372], [-VX, CAM.z, 0.0052], [VX, CAM.z, 0.0052]], ny: [[0, 0, 0.0372], [-VX, CAM.z, 0.0052], [VX, CAM.z, 0.0052]] });
  // Cylinder with an iron sleeve cast in, and its cooling fins
  b.add(sleeve(0.0372, 0.0415, 0.050, DECK, 48), A); b.add(sleeve(RB, 0.0372, 0.050, DECK, 56), sh('castIron')); b.add(turned([[RB - 0.0001, DECK - 0.0005], [RB - 0.0001, 0.0505]], 56), sh('honed'));
  for (let k = 0; k < 8; k++) { const y = 0.0705 + k * 0.0085, s = holed(roundRect(0.108, 0.106, 0.012, 0, 0.004), hole(0, 0, 0.0412)); b.add(ext(s, 0.0024, 0, 24), A, 0, y, 0, -Z); }
  drilledBox(b, A, [-0.027, 0.027], [0.0625, DECK], [-0.064, -0.0445], { py: [[-VX, CAM.z, 0.0052], [VX, CAM.z, 0.0052]], ny: [[-VX, CAM.z, 0.0052], [VX, CAM.z, 0.0052]] });
  for (const s of [-1, 1]) b.add(inward(sleeve(0, 0.0052, 0.056, DECK, 14)), A, s * VX, 0, CAM.z);
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.add(cyl(0.0085, DECK - 0.0625, 18), A, x * 0.041, (DECK + 0.0625) / 2, z * 0.040);
  // Bosses for the shroud, feet, dipstick
  for (const s of [-1, 1]) b.add(cyl(0.007, 0.026, 16), A, -0.050, 0.085, s * 0.050, 0, 0, Z);
  for (const z of [-0.075, 0.045]) for (const x of [-0.035, 0.040]) { b.add(rbox(0.030, 0.012, 0.030, 0.003), A, x, -0.089, z); b.add(cyl(0.014, 0.012, 20), fx('rubber'), x, -0.101, z); }
  b.add(cyl(0.012, 0.020, 20), A, -0.026, -0.030, 0.078, 0.9); b.add(turned([[0, 0.022], [0.013, 0.022], [0.0145, 0.019], [0.0145, 0.010], [0.010, 0.008], [0, 0.008]], 24), fx('plasticAmber'), -0.026, -0.030, 0.078, 0.9);
  for (const [z, y] of [[0.0745, -0.045], [0.0745, 0.010]]) b.add(rbox(0.070, 0.005, 0.006, 0.002), A, 0.004, y, z);
});
const sideCover = () => B((b) => {
  const A = sh('castAlu'); px(b, poly(CASE, [hole(0, 0, 0.0262)]), 0.008, 0.059, A, 0.001);
  sx(b, 0.0262, 0.035, 0.046, 0.064, A); for (const [z, y] of COVERBOLTS) b.add(cyl(0.0085, 0.010, 18), A, 0.060, y, z, 0, 0, Z);
  for (const [z, y] of ringPts(4, 0.056, PI / 4)) b.add(cyl(0.010, 0.012, 18), A, 0.061, y, z, 0, 0, Z);
  sx(b, 0.0128, 0.0262, 0.0605, 0.0635, fx('rubber')); // oil seal
});
const bearing = (x) => () => B((b) => { // deep-groove ball bearing
  sx(b, 0.0218, 0.0260, x - 0.0055, x + 0.0055, fx('machined'), 0, 0, 44); sx(b, 0.0126, 0.0165, x - 0.0055, x + 0.0055, fx('machined'), 0, 0, 44); for (const [z, y] of ringPts(9, 0.0192)) b.add(ball(0.0036, 14, 10), fx('chrome'), x, y, z); sx(b, 0.0184, 0.0200, x - 0.0012, x + 0.0012, fx('brass'));
});
const headPart = () => B((b) => {
  const A = sh('castAlu'), xs = [-0.050, 0.050], zs = [-0.066, 0.048], bolts = [-1, 1].flatMap((x) => [-1, 1].map((z) => [x * 0.041, z * 0.040, 0.0044])), rods = [[-VX, CAM.z, 0.0056], [VX, CAM.z, 0.0056]], stems = [[-VX, 0, 0.0048], [VX, 0, 0.0048]];
  drilledBox(b, A, xs, [D, TOP], zs, { ny: [[0, 0, RB], ...bolts, ...rods], py: [...bolts, ...rods, ...stems, [0.0190, 0.031, 0.0072]], pz: [[-VX, D + 0.0165, 0.0082]], px: [[0, D + 0.0160, 0.0082]] });
  const skip = (p) => [-VX, VX].some((x) => Math.hypot(p.x - x, p.z) < 0.0122) || Math.hypot(p.x - PLUG.p[0], p.z - PLUG.p[2]) < 0.0058;
  b.add(inward(patchSurface((u, v, p) => { const r = 0.0003 + v * (RB - 0.0003), a = -u * PI * 2; p.set(r * Math.cos(a), DC + Math.sqrt(GEN.dome ** 2 - r * r), r * Math.sin(a)); }, 90, 30, skip)), A);
  for (const [s, r, path] of [[-1, 0.0125, [[-VX, VY, 0], [-VX, VY + 0.0055, 0.002], [-VX, D + 0.0160, 0.014], [-VX, D + 0.0165, 0.030], [-VX, D + 0.0165, 0.048]]], [1, 0.0120, [[VX, VY, 0], [VX + 0.001, VY + 0.0050, 0], [VX + 0.012, D + 0.0155, 0], [0.036, D + 0.0160, 0], [0.050, D + 0.0160, 0]]]]) { for (const g of duct(path, 0.0104, 0.0082, 22, 30)) b.add(g, A); b.add(sleeve(r - 0.0022, r, 0, 0.0026, 32), fx('machined'), s * VX, VY + 0.0004, 0); b.add(sleeve(0.0031, 0.0050, D + 0.0180, TOP + 0.004, 18), fx('brass'), s * VX, 0, 0); }
  for (const y of [D + 0.0045, D + 0.0125, D + 0.0205]) b.add(ext(holed(roundRect(0.116, 0.126, 0.012, 0, 0.009), pathOf([[-0.049, -0.047], [0.049, -0.047], [0.049, 0.065], [-0.049, 0.065]])), 0.0022, 0), A, 0, y, 0, -Z);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.add(cyl(0.0058, 0.010, 16), A, x * 0.0315, TOP + 0.003, z < 0 ? -0.061 : 0.0135);
  const f = holed(roundRect(0.066, 0.082, 0.010, 0, 0.0235), roundRect(0.056, 0.072, 0.007, 0, 0.0235)); b.add(ext(f, 0.006, 0, 8), A, 0, TOP + 0.003, 0, -Z);
  b.add(inward(sleeve(0, 0.0060, -0.004, 0.030, 18)), A, 0, 0, 0).add(rbox(0.012, 0.006, 0.010, 0.001), A, 0, TOP + 0.002, PIVOT.z);
});
const gasket = () => B((b) => { const s = holed(roundRect(0.100, 0.110, 0.008, 0, 0.009), hole(0, 0, RB + 0.0008), ...[-1, 1].flatMap((x) => [hole(x * 0.041, 0.040, 0.005), hole(x * 0.041, -0.040, 0.005), hole(x * VX, 0.054, 0.0056)])); b.add(ext(s, 0.0010, 0, 40), fx('copper'), 0, DECK + 0.0005, 0, -Z); b.add(torus(RB + 0.0012, 0.0007, 56, 8), fx('steel'), 0, DECK + 0.0005, 0, Z); });
const rockerCover = () => B((b) => {
  const A = sh('graphite'), y = TOP + 0.0062, o = [[-0.0635, 0], [0.0165, 0], [0.0165, 0.030], [0.0085, 0.041], [-0.0560, 0.041], [-0.0635, 0.032]], i = inset(o, 0.0022);
  b.add(ext(poly([o[1], o[2], o[3], o[4], o[5], o[0], [i[0][0], 0], i[5], i[4], i[3], i[2], [i[1][0], 0]]), 0.066, 0), A, 0, y, 0, 0, -Z); for (const s of [-1, 1]) b.add(ext(poly(o), 0.0022, 0), A, s * 0.0320, y, 0, 0, -Z);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { b.add(cyl(0.0080, 0.004, 18), A, x * 0.0315 + x * 0.003, y + 0.002, z < 0 ? -0.061 : 0.0135); }
  for (let k = -2; k <= 2; k++) b.add(rbox(0.004, 0.0035, 0.050, 0.001), sh('machined'), k * 0.010, y + 0.0420, -0.0235); b.add(pipe([[-0.010, y + 0.030, 0.0165], [-0.012, y + 0.032, 0.034], [-0.0155, y + 0.018, 0.066], [-0.0155, y + 0.008, 0.094]], 0.0045, 12), fx('rubber')); // breather to the air filter
});
// ---- valve gear ----
const valve = (r, mat) => () => B((b) => b.add(turned([[0, -0.0004], [r - 0.0008, -0.0004], [r, 0.0002], [r, 0.0010], [r - 0.0022, 0.0030], [r * 0.5, 0.0055], [0.0042, 0.0095], [0.0029, 0.0150], [0.0028, TIP - VY - 0.004], [0.0024, TIP - VY - 0.0035], [0.0024, TIP - VY - 0.0025], [0.0028, TIP - VY - 0.002], [0.0028, TIP - VY], [0, TIP - VY]], 32), mv(mat)));
export const SPRING = { y0: TOP + 0.0045 - VY, y1: TIP - VY - 0.0050 };
const spring = () => {
  const g = new THREE.Group(), H = SPRING.y1 - SPRING.y0, pts = [], n = 4.4;
  for (let i = 0; i <= 110; i++) { const t = i / 110, a = t * n * PI * 2, y = 0.0010 + (H - 0.0020) * THREE.MathUtils.clamp((t - 0.10) / 0.80, 0, 1); pts.push(V(Math.cos(a) * 0.0078, y, Math.sin(a) * 0.0078)); }
  const coil = B((b) => b.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 140, 0.0011, 7), mv('blackOxide'))); coil.position.y = SPRING.y0;
  const top = B((b) => b.add(turned([[0.0029, SPRING.y1], [0.0096, SPRING.y1], [0.0096, SPRING.y1 + 0.0014], [0.0056, SPRING.y1 + 0.0032], [0.0029, SPRING.y1 + 0.0034], [0.0029, SPRING.y1]], 26), mv('steel'))); g.add(coil, top); g.userData.coil = coil; g.userData.top = top; return g;
};
const rocker = () => B((b) => { // origin at its pivot, valve end towards +z
  const S = mv('steel'); b.add(ext(poly([[-0.0305, -0.0022], [-0.0295, 0.0035], [-0.010, 0.0060], [0.010, 0.0060], [0.0295, 0.0010], [0.0305, -0.0050], [0.0235, -0.0050], [0.009, -0.0030], [-0.009, -0.0030], [-0.0230, -0.0022]]), 0.0100, 0.0008), S, 0, 0, 0, 0, -Z);
  b.add(ball(0.0058, 18, 12), mv('machined'), 0, 0.0022, 0); b.add(cyl(0.0042, 0.0060, 14), S, 0, -0.0030, -ARM);
});
const pushrod = () => B((b) => { const S = mv('chrome'), y0 = FOOT + 0.0265; b.rod([0, y0, 0], [0, RODTOP - 0.001, 0], 0.0026, S, 14); b.add(ball(0.0034, 14, 10), S, 0, y0, 0).add(ball(0.0034, 14, 10), S, 0, RODTOP - 0.0010, 0); });
const tappet = () => B((b) => b.add(turned([[0, FOOT], [0.0095, FOOT], [0.0095, FOOT + 0.0028], [0.0046, FOOT + 0.0040], [0.0046, FOOT + 0.0280], [0.0036, FOOT + 0.0280], [0, FOOT + 0.0255]], 26), mv('machined')));
export function camProfile() { const p = []; for (let i = 0; i < 160; i++) { const a = (i / 160) * PI * 2, u = a > PI ? a - PI * 2 : a, h = GEN.cam.base + G.camLift(u), k = G.camSlope(u); p.push([h * Math.sin(a) + k * Math.cos(a), h * Math.cos(a) - k * Math.sin(a)]); } return p.reverse(); }
const camshaft = () => B((b) => { // both lobes on one shaft; the noses sit where they point up at full lift
  const M = mv('machined'), S = mv('steel');
  for (const [s, k] of [[-1, 'I'], [1, 'E']]) b.addM(ext(poly(camProfile()), 0.0110, 0), M, M4(s * VX, 0, 0, ((GEN.cam[k] / 2) * PI) / 180).multiply(M4(0, 0, 0, 0, -Z)));
  tx(b, [[0, -0.046], [0.0065, -0.046], [0.0065, 0.0525], [0, 0.0525]], S); sx(b, 0.0060, 0.0125, 0.0340, 0.0445, S);
  b.add(gear(40, 0.0427, 0.0391, 0.006, 0.0062, ringPts(5, 0.0245).map(([x, y]) => hole(x, y, 0.0072))), S, 0.0390, 0, 0, camTurn, -Z); mark(b, 0.0422, -Math.cos(toCam) * 0.0370, -Math.sin(toCam) * 0.0370);
});
// Angles that put the gears in mesh: the crank gear has a tooth, and its white dot, on the line to the camshaft.
const step20 = PI / 10, toCam = Math.atan2(CAM.z, CAM.y), crankTurn = toCam - Math.round(toCam / step20) * step20, camTurn = toCam + PI - (Math.floor((toCam + PI) / (PI / 20)) + 0.5) * (PI / 20);
const govTurn = () => { const to = Math.atan2(GOV.z, GOV.y), off = crankTurn + Math.round((to - crankTurn) / step20) * step20 - to; return to + PI - (off * 20) / 18 - 0.5 * (PI / 9); };
const mark = (b, x, y, z) => b.add(cyl(0.0019, 0.0004, 12), mv('white'), x, y, z, 0, 0, Z);
// ---- crank train ----
const crank = () => B((b) => {
  const M = mv('machined'), F = mv('blackOxide'), r = GEN.stroke / 2, web = new THREE.Shape(); web.moveTo(0.0185, r).absarc(0, r, 0.0185, 0, PI, false).lineTo(-0.0225, 0.002).absarc(0, 0, 0.0415, PI * 1.13, PI * 1.87, false).lineTo(0.0225, 0.002).closePath();
  for (const s of [-1, 1]) px(b, web, 0.0125, s * 0.0172, F, 0.0012, 20);
  sx(b, 0, 0.0150, -0.0112, 0.0112, M, r); tx(b, [[0, -0.1375], [0.0068, -0.1375], [0.0068, -0.1010], [0.0095, -0.1005], [0.0125, -0.066], [0.0125, -0.0225], [0, -0.0225]], M); tx(b, [[0, 0.0225], [0.0125, 0.0225], [0.0125, 0.0680], [0.0088, 0.1040], [0, 0.1040]], M);
  b.add(gear(20, 0.0222, 0.0184, 0.012, 0.0062), mv('steel'), 0.0390, 0, 0, crankTurn, -Z); mark(b, 0.0422, Math.cos(toCam) * 0.0162, Math.sin(toCam) * 0.0162); b.add(box(0.012, 0.004, 0.004), F, -0.080, 0.0118, 0);
});
const sector = (r0, r1, a0, a1) => { const s = new THREE.Shape(); s.absarc(0, 0, r1, a0, a1, false); s.absarc(0, 0, r0, a1, a0, true); s.closePath(); return s; };
const rod = () => B((b) => { // origin at the small end
  const F = mv('castAlu'), L = GEN.rod; sx(b, 0.0075, 0.0118, -0.0100, 0.0100, F); px(b, poly([[-0.0060, -0.010], [-0.0085, -L + 0.0215], [0.0085, -L + 0.0215], [0.0060, -0.010]]), 0.0050, 0, F);
  for (const s of [-1, 1]) px(b, poly([[0.0045, -0.009], [0.0060, -L + 0.021], [0.0105, -L + 0.019], [0.0080, -0.009]].map(([x, y]) => [x * s, y]).slice()[s < 0 ? 'reverse' : 'slice']()), 0.0125, 0, F, 0.0008);
  px(b, sector(0.0153, 0.0225, 0, PI), 0.0195, 0, F, 0, 24); b.parts.get(F).at(-1).translate(0, -L, 0); for (const s of [-1, 1]) b.add(rbox(0.0190, 0.0130, 0.0095, 0.0015), F, 0, -L + 0.0066, s * 0.0225);
});
const rodCap = () => B((b) => { const F = mv('castAlu'), L = GEN.rod; px(b, sector(0.0153, 0.0225, PI, PI * 2), 0.0195, 0, F, 0, 24); b.parts.get(F).at(-1).translate(0, -L, 0); for (const s of [-1, 1]) b.add(rbox(0.0190, 0.0110, 0.0095, 0.0015), F, 0, -L - 0.0056, s * 0.0225); b.beam([0, -L - 0.021, 0], [0, -L - 0.036, 0.004], 0.007, 0.0035, F); }); // the finger is the oil dipper
const piston = () => B((b) => {
  const A = mv('castAlu'), P = mv('machined'), R = RB - 0.0003, g = R - 0.0028, side = (p) => Math.hypot(p.z, p.y) < 0.0078;
  b.add(turned([[R, 0.0055], [R, 0.0080], [g, 0.0080], [g, 0.0102], [R, 0.0102], [R, 0.0128], [g, 0.0128], [g, 0.0142], [R, 0.0142], [R, 0.0172], [g, 0.0172], [g, 0.0186], [R, 0.0186], [R - 0.0002, 0.0232], [R - 0.0009, CROWN]], 52), P); b.add(turned([[R - 0.0009, CROWN], [0, CROWN]], 52), A);
  b.add(patchSurface((u, v, p) => { const a = u * PI * 2; p.set(R * Math.sin(a), -0.0200 + v * 0.0256, R * Math.cos(a)); }, 110, 20, (p) => side(p)), P); b.add(inward(patchSurface((u, v, p) => { const a = u * PI * 2; p.set(0.0292 * Math.sin(a), -0.0200 + v * 0.0310, 0.0292 * Math.cos(a)); }, 110, 22, (p) => side(p))), A);
  b.add(turned([[0.0292, -0.0200], [R, -0.0200]], 52), P); b.add(turned([[0, 0.0110], [0.0292, 0.0110]], 44), A); for (const s of [-1, 1]) sx(b, 0.0075, 0.0112, s * 0.0205 - 0.0090, s * 0.0205 + 0.0090, A);
});
const pin = () => B((b) => sx(b, 0.0042, 0.0074, -0.0315, 0.0315, mv('chrome')));
const ring = (y, h, gap, mat) => () => B((b) => b.add(ext(sector(RB - 0.0030, RB, gap + 0.02, gap + PI * 2 - 0.02), h, 0, 52), mv(mat), 0, y, 0, Z));
const oilRing = () => B((b) => { for (const y of [0.0084, 0.0098]) b.add(ext(sector(RB - 0.0030, RB, 0.02, PI * 2 - 0.02), 0.0005, 0, 52), mv('chrome'), 0, y, 0, Z); b.add(new THREE.TorusGeometry(RB - 0.0021, 0.0005, 6, 56, PI * 2 - 0.06), mv('steel'), 0, 0.0091, 0, Z); });
// ---- governor ----
export const GOV = { y: -0.0272, z: 0.0272 };
const governor = () => { // spins on a stub shaft, driven by the crank gear; the two weights swing out with speed
  const g = B((b) => { b.add(gear(18, 0.0198, 0.0162, 0.004, 0.0060), fx('plasticGrey'), 0, 0, 0, govTurn(), -Z); sx(b, 0.0030, 0.0062, -0.012, 0.006, fx('plasticGrey')); sx(b, 0, 0.0029, -0.016, 0.0125, fx('chrome')); }), w = [];
  for (const s of [-1, 1]) { const arm = B((b) => { b.add(rbox(0.0110, 0.0055, 0.0100, 0.0012), mv('blackOxide'), -0.0060, 0, 0); b.add(rbox(0.0030, 0.0030, 0.0100, 0.0008), mv('blackOxide'), -0.0010, s * -0.0035, 0); }); arm.position.set(-0.0042, s * 0.0115, 0); g.add(arm); w.push(arm); } g.userData.weights = w; return g;
};
export const LEVER = { x: 0.030, y: 0.068, z: 0.0600 };
const govArm = () => { // the lever pivots where its shaft leaves the crankcase; the spring pulls it towards more throttle
  const g = B((b) => { b.add(rbox(0.014, 0.004, 0.018, 0.001), fx('steel'), 0.044, -0.004, -0.012); b.beam([0.044, -0.004, -0.010], [0.050, 0.052, -0.006], 0.010, 0.0025, fx('steel')); b.add(cyl(0.0045, 0.010, 16), fx('brass'), 0.050, 0.052, -0.0060, 0, 0, Z); b.add(cyl(0.0058, 0.020, 18), fx('blackOxide'), 0, -0.006, -0.002, 0.0); });
  const lever = B((b) => { b.add(cyl(0.0062, 0.0050, 18), mv('steel'), 0, 0.002, 0, Z); b.beam([0, 0, 0], [-0.004, 0.086, 0], 0.0100, 0.0022, mv('steel')); b.add(cyl(0.0024, 0.007, 12), mv('brass'), -0.004, 0.086, 0.001, Z); }); g.add(lever);
  const link = B((b) => b.add(cyl(0.0011, 1, 8), mv('chrome'), 0, 0.5, 0)); g.add(link); // one unit long, stretched between its two ends
  const pts = []; for (let i = 0; i <= 120; i++) { const t = i / 120, a = t * 11 * PI * 2; pts.push(V(t, Math.cos(a) * 0.0034, Math.sin(a) * 0.0034)); } const coil = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 220, 0.0007, 5), mv('steel')); coil.castShadow = true; link.scale.y = 0.022; coil.scale.x = 0.055; g.add(coil); Object.assign(g.userData, { lever, link, coil }); return g;
};
const float = () => B((b) => { b.add(rbox(0.030, 0.006, 0.024, 0.0015), fx('plastic'), 0, 0, 0); b.add(cyl(0.0095, 0.012, 24), fx('plasticGrey'), 0, 0.011, 0); b.rod([0, 0.004, 0], [0, 0.026, 0], 0.0018, fx('steel'), 10); b.add(cyl(0.0030, 0.0020, 12), fx('steel'), 0, 0.026, 0); b.add(pipe([[0.012, 0.004, -0.006], [0.020, 0.018, -0.004], [0.020, 0.040, 0.006]], 0.0011, 8), fx('plasticAmber')); });
// ---- starting side ----
export const FANBOLTS = [[0.060, -0.062], [-0.050, 0.085], [-0.060, -0.062], [0.050, 0.085]];
const flywheel = () => B((b) => {
  const I = mv('castAlu'); tx(b, [[0.0115, -0.0960], [0.022, -0.0960], [0.024, -0.0900], [0.058, -0.0880], [0.062, -0.0980], [0.0790, -0.0980], [0.0800, -0.0970], [0.0800, -0.0720], [0.0790, -0.0710], [0.062, -0.0710], [0.058, -0.0790], [0.024, -0.0770], [0.022, -0.0680], [0.0125, -0.0680], [0.0115, -0.0960]].reverse(), I, 0, 0, 64);
  for (const a of [0.0, 0.34]) b.addM(rbox(0.0200, 0.0050, 0.0190, 0.0010), mv(a ? 'machined' : 'blackOxide'), M4(-0.0845, 0, 0, a).multiply(M4(0, 0.0786, 0))); b.addM(rbox(0.0200, 0.0110, 0.026, 0.0020), mv('blackOxide'), M4(-0.0845, 0, 0, PI + 0.17).multiply(M4(0, 0.0690, 0)));
  b.add(box(0.0005, 0.014, 0.0022), mv('white'), -0.0983, 0.0705, 0);
});
const fan = () => B((b) => {
  const P = mv('plastic'); px(b, holed(new THREE.Shape(arc(0.0790, 0, PI * 2, 56).slice(0, -1).map(([x, y]) => new THREE.Vector2(x, y))), hole(0, 0, 0.016)), 0.0025, -0.0998, P);
  for (let i = 0; i < 18; i++) { const a = (i / 18) * PI * 2; b.addM(rbox(0.0200, 0.0330, 0.0020, 0.0008), P, M4(0, 0, 0, a).multiply(M4(-0.1110, 0.0600, 0, 0.35))); } sx(b, 0.040, 0.0425, -0.1210, -0.1005, P);
});
const cup = () => B((b) => { tx(b, [[0.0072, -0.1040], [0.0300, -0.1040], [0.0310, -0.1050], [0.0335, -0.1300], [0.0355, -0.1300], [0.0330, -0.1025], [0.0072, -0.1015], [0.0072, -0.1040]].reverse(), mv('steel'), 0, 0, 44); for (const [z, y] of ringPts(6, 0.0345)) b.add(box(0.0100, 0.0060, 0.0060), mv('blackOxide'), -0.1200, y, z); });
const coil = () => { // laminated legs reach down to the flywheel rim, where the magnets sweep past
  const m = M4(-0.0845, 0, 0, 0.72); return B((b) => { const S = fx('steel'), a = (g, k, x, y, z) => b.addM(g, k, m.clone().multiply(M4(x, y, z))); for (const s of [-1, 0, 1]) a(box(0.0120, 0.0240, 0.0075), S, 0, 0.0925, s * 0.0170); a(box(0.0120, 0.0080, 0.0415), S, 0, 0.1080, 0); a(rbox(0.0220, 0.0170, 0.0170, 0.003), fx('plastic'), 0, 0.0935, 0); a(rbox(0.0140, 0.0150, 0.0110, 0.002), fx('plasticRed'), 0.0130, 0.0960, 0); });
};
const lead = () => B((b) => { // plug cap and high-tension lead back to the coil
  const m = new THREE.Matrix4().compose(V(...PLUG.p), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), V(...PD)), V(1, 1, 1)), at = (y) => V(0, y, 0).applyMatrix4(m).toArray(); b.addM(turned([[0.0060, 0.0340], [0.0098, 0.0340], [0.0100, 0.0640], [0.0075, 0.0760], [0, 0.0770], [0, 0.0740], [0.0060, 0.0700], [0.0060, 0.0340]], 22), fx('rubber'), m);
  const e = at(0.074); b.add(pipe([e, [e[0] - 0.004, e[1] + 0.010, e[2] - 0.002], [0.004, 0.2150, 0.050], [-0.036, 0.1900, 0.058], [-0.0560, 0.1450, 0.0670], [-0.0660, 0.1000, 0.0700], [-0.0700, 0.0740, 0.0640]], 0.0032, 10, 60), fx('rubber'));
});
const plug = () => B((b) => { const A = (g, k) => b.add(g, fx(k)); // y along the plug, seat at 0.0170
  A(turned([[0.0024, -0.001], [0.0048, -0.001], ...Array.from({ length: 14 }, (_, i) => [i % 2 ? 0.0053 : 0.0059, i * 0.0012]), [0.0059, 0.0170], [0.0086, 0.0170], [0.0086, 0.0198], [0.0076, 0.0205]], 22), 'steel'); b.add(cyl(0.0088, 0.0090, 6), fx('steel'), 0, 0.0250, 0); A(turned([[0.0068, 0.0295], [0.0060, 0.0325], [0.0046, 0.0335], [0.0048, 0.0370], [0.0040, 0.0380], [0.0042, 0.0415], [0.0035, 0.0425], [0.0035, 0.0500], [0, 0.0500]], 22), 'white'); b.add(cyl(0.0023, 0.0060, 14), fx('brass'), 0, 0.0528, 0);
  b.add(cyl(0.0019, 0.0040, 12), fx('white'), 0, -0.001, 0); b.add(cyl(0.0010, 0.0030, 10), fx('chrome'), 0, -0.0030, 0); b.add(box(0.0020, 0.0045, 0.0011), fx('steel'), 0, -0.0033, 0.0047); b.add(box(0.0020, 0.0010, 0.0058), fx('steel'), 0, -0.0057, 0.0022); });
const VOL = () => [[0.056, 0.150], [0.086, 0.085], [0.0985, 0.030], ...arc(0.100, 0.15, -PI - 0.15, 26), [-0.0985, 0.030], [-0.086, 0.085], [-0.056, 0.150]];
const shroud = () => B((b) => { // steers the fan's air over the cylinder
  const P = sh('graphite'), o = VOL().reverse(), i = inset(o, 0.0020), s = poly(o, [pathOf(i)]); px(b, s, 0.0840, -0.1030, P); px(b, poly(o, [hole(0, 0, 0.0655)]), 0.0022, -0.1450, P);
  for (const [z, y] of FANBOLTS) { sx(b, 0.0034, 0.0066, -0.1440, -0.0640, P, y, z, 16); } b.add(rbox(0.0030, 0.0180, 0.0460, 0.001), sh('yellow'), -0.1470, 0.112, 0.0); b.add(box(0.0004, 0.0024, 0.034), sh('blackOxide'), -0.14865, 0.115, 0).add(box(0.0004, 0.0024, 0.024), sh('blackOxide'), -0.14865, 0.108, 0);
});
export const RECOILBOLTS = [90, 210, 330].map((d) => [Math.cos((d * PI) / 180) * 0.0735, Math.sin((d * PI) / 180) * 0.0735]);
const recoil = () => {
  const g = B((b) => {
    const R = sh('red'); tx(b, [[0.0800, -0.1475], [0.0800, -0.1500], [0.0660, -0.1510], [0.0640, -0.1780], [0.0580, -0.1830], [0.0300, -0.1850], [0, -0.1850], [0, -0.1830], [0.0300, -0.1830], [0.0570, -0.1808], [0.0620, -0.1770], [0.0640, -0.1475], [0.0800, -0.1475]].reverse(), R, 0, 0, 56);
    for (let i = 0; i < 16; i++) { const a = (i / 16) * PI * 2; b.addM(rbox(0.0016, 0.0200, 0.0050, 0.0007), sh('blackOxide'), M4(0, 0, 0, a).multiply(M4(-0.1851, 0.0420, 0))); } sx(b, 0, 0.0180, -0.1868, -0.1845, sh('steel'));
    sx(b, 0, 0.0062, -0.1830, -0.1500, fx('steel')); b.add(cyl(0.0085, 0.0140, 20), R, ROPE.x, ROPE.y - 0.002, ROPE.z - 0.008, Z);
  });
  const spool = B((b) => { for (const x of [-0.1720, -0.1600]) sx(b, 0.0100, 0.0560, x, x + 0.0030, mv('plasticGrey')); sx(b, 0.0060, 0.0520, -0.1690, -0.1600, mv('ash')); for (const s of [-1, 1]) b.add(rbox(0.0040, 0.0200, 0.0080, 0.001), mv('steel'), -0.1530, s * 0.0230, 0); }); g.add(spool); // the cord winds onto it, and its two dogs catch the cup
  const grip = B((b) => { b.rod([-0.024, 0, 0], [0.024, 0, 0], 0.0088, mv('rubber'), 20); for (const s of [-1, 1]) b.add(ball(0.0094, 18, 12), mv('rubber'), s * 0.024, 0, 0); b.add(cyl(0.0060, 0.0160, 18), mv('rubber'), 0, 0, -0.0100, Z); }); grip.position.copy(ROPE).add(V(0, 0, 0.018)); g.add(grip);
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.0020, 0.0020, 1, 8).translate(0, 0.5, 0), mv('ash')); rope.castShadow = true; rope.position.copy(ROPE); g.add(rope); Object.assign(g.userData, { grip, rope, spool }); return g;
};
// ---- fuel, air and exhaust ----
const CX = -VX, CY = D + 0.0165;
const carb = () => {
  const g = B((b) => {
    const A = sh('castAlu'), f = holed(roundRect(0.056, 0.026, 0.010), hole(0, 0, 0.0080)); for (const z of [0.0500, 0.0880]) b.add(ext(f.clone(), z < 0.06 ? 0.0040 : 0.0030, 0, 20), z < 0.06 ? sh('plastic') : A, CX, CY, z);
    b.add(turned([[0.0080, 0.052], [0.0150, 0.052], [0.0140, 0.066], [0.0150, 0.0865], [0.0092, 0.0865], [0.0068, 0.070], [0.0080, 0.052]], 28), A, CX, CY, 0, Z); b.add(cyl(0.0080, 0.0180, 20), A, CX, CY - 0.0150, 0.070);
    b.add(turned([[0, -0.0440], [0.0140, -0.0440], [0.0170, -0.0410], [0.0175, -0.0190], [0, -0.0190]], 32), sh('brass'), CX, CY, 0.070); b.add(cyl(0.0048, 0.0060, 6), fx('brass'), CX, CY - 0.0460, 0.070); b.rod([CX - 0.012, CY - 0.020, 0.070], [CX - 0.024, CY - 0.018, 0.070], 0.0032, fx('brass'), 14);
    for (const [z, m] of [[0.0600, 'steel'], [0.0810, 'steel']]) b.rod([CX, CY - 0.014, z], [CX, CY + 0.020, z], 0.0020, fx(m), 10);
  });
  const lev = (z, m, dir) => { const q = B((b) => { b.add(rbox(0.0240, 0.0018, 0.0070, 0.0007), mv(m), dir * 0.0100, 0, 0); b.add(cyl(0.0040, 0.0040, 14), mv(m), 0, 0, 0); b.add(cyl(0.0022, 0.0060, 10), mv('brass'), dir * 0.0200, 0.002, 0); }), p = B((b) => b.add(cyl(0.0076, 0.0010, 26), mv('brass'), 0, 0, 0, Z)); q.position.set(CX, CY + 0.0205, z); p.position.set(CX, CY, z); g.add(q, p); return [q, p]; };
  const [t, flap] = lev(0.0600, 'steel', 1), [c, cflap] = lev(0.0810, 'plasticAmber', -1); Object.assign(g.userData, { t, flap, c, cflap }); return g;
};
export const AIR = { x: CX, y: CY + 0.002, z: 0.0900 };
const airbox = () => B((b) => { const P = sh('plastic'), s = holed(roundRect(0.112, 0.104, 0.014), hole(0, -0.002, 0.0095)); b.add(ext(s, 0.0030, 0, 10), P, AIR.x, AIR.y, 0.0912); const r = holed(roundRect(0.112, 0.104, 0.014), roundRect(0.106, 0.098, 0.012)); b.add(ext(r, 0.0220, 0, 10), P, AIR.x, AIR.y, 0.1036); b.add(cyl(0.0040, 0.040, 12), fx('steel'), AIR.x, AIR.y + 0.020, 0.112, Z); });
const element = () => B((b) => { const s = holed(roundRect(0.094, 0.086, 0.010), hole(0, 0.020, 0.0055)); b.add(ext(s, 0.0260, 0.002, 8), fx('foam'), AIR.x, AIR.y, 0.1130); for (let k = -4; k <= 4; k++) b.add(box(0.0014, 0.080, 0.0010), fx('ash'), AIR.x + k * 0.0100, AIR.y, 0.12640); });
const airCover = () => B((b) => { const P = sh('plastic'), r = holed(roundRect(0.116, 0.108, 0.016), roundRect(0.1125, 0.1045, 0.0145)); b.add(ext(r, 0.0300, 0, 10), P, AIR.x, AIR.y, 0.1250); b.add(ext(roundRect(0.116, 0.108, 0.016), 0.0040, 0.0015, 10), P, AIR.x, AIR.y, 0.1410); for (let k = -3; k <= 3; k++) b.add(rbox(0.064, 0.0030, 0.0030, 0.001), P, AIR.x, AIR.y - 0.022 + k * 0.0068 - 0.006, 0.1435); });
const hose = () => B((b) => { const p = [[-0.0480, 0.2500, 0.0720], [-0.0490, 0.2380, 0.0720], [-0.0560, 0.2000, 0.0740], [-0.0540, 0.1580, 0.0720], [-0.0445, CY - 0.0185, 0.0700], [-0.0380, CY - 0.0180, 0.0700]]; for (const g of duct(p, 0.0048, 0.0030, 14, 40)) b.add(g, fx('rubber')); for (const [x, y, z] of [p[1], p[5]]) b.add(torus(0.0052, 0.0009, 20, 6), fx('steel'), x, y, z, y > 0.2 ? Z : 0, y > 0.2 ? 0 : Z); });
const MF = { x: 0.172, y: 0.1655, z: -0.020 };
const muffler = () => B((b) => {
  const H = ht('steel'), y = D + 0.0160, f = holed(roundRect(0.054, 0.030, 0.010), hole(0, 0, 0.0082)); px(b, f, 0.0060, 0.0533, H); for (const g of duct([[0.0510, y, 0], [0.0680, y, 0], [0.0820, y + 0.004, -0.006], [0.0980, MF.y - 0.004, -0.014]], 0.0108, 0.0084, 20, 26)) b.add(g, H);
  const s = holed(roundRect(0.128, 0.100, 0.030), roundRect(0.1252, 0.0972, 0.0286)); b.add(ext(s, 0.146, 0, 12), H, MF.x, MF.y, MF.z, 0, -Z); for (const k of [-1, 1]) b.add(ext(roundRect(0.132, 0.104, 0.031), 0.0040, 0.001, 12), H, MF.x + k * 0.0735, MF.y, MF.z, 0, -Z); b.add(ext(roundRect(0.125, 0.097, 0.028), 0.0015, 0, 12), H, MF.x + 0.012, MF.y, MF.z, 0, -Z);
  for (const g of duct([[0.232, 0.150, -0.080], [0.232, 0.150, -0.110], [0.232, 0.150, -0.150]], 0.0095, 0.0080, 20, 12)) b.add(g, H);
  for (let k = -3; k <= 3; k++) b.add(rbox(0.0120, 0.0880, 0.0012, 0.0005), fx('galv'), MF.x + k * 0.0185, MF.y, 0.0520); for (const k of [-1, 1]) b.add(rbox(0.134, 0.0070, 0.0012, 0.0005), fx('galv'), MF.x, MF.y + k * 0.044, 0.0520); // heat guard
  b.add(rbox(0.018, 0.0200, 0.040, 0.003), fx('steel'), 0.150, 0.1065, -0.060);
});
export const TANKBOX = { x0: -0.172, x1: 0.298, y0: 0.2580, y1: 0.3520, d: 0.300 };
const tank = () => B((b) => {
  const R = sh('red'), { x0, x1, y0, y1, d } = TANKBOX, w = x1 - x0, x = (x0 + x1) / 2, y = (y0 + y1) / 2, h = y1 - y0; b.add(rbox(w, h, d, 0.026), R, x, y, 0); b.add(inward(rbox(w - 0.004, h - 0.004, d - 0.004, 0.024)), R, x, y, 0); b.add(rbox(w + 0.012, 0.0050, d + 0.012, 0.002), R, x, y - 0.006, 0); // two pressings joined at a seam
  for (const [a, z] of TANKBOLTS) b.add(rbox(0.030, 0.0030, 0.028, 0.001), fx('steel'), a - Math.sign(a) * 0.004, 0.2655, z); b.add(cyl(0.026, 0.012, 32), R, 0.060, y1 + 0.003, 0); b.add(turned([[0, 0.020], [0.024, 0.020], [0.0290, 0.016], [0.0290, 0.004], [0, 0.004]], 32), sh('plastic'), 0.060, y1 + 0.004, 0); b.add(rbox(0.044, 0.0060, 0.0080, 0.002), sh('plastic'), 0.060, y1 + 0.0265, 0);
  b.add(cyl(0.0060, 0.0100, 6), fx('brass'), -0.0480, y0 - 0.002, 0.0720); b.add(rbox(0.0180, 0.0110, 0.0140, 0.002), fx('brass'), -0.0480, y0 - 0.0075 + 0.003, 0.0720);
});
export const TANKBOLTS = [[-0.190, 0.105], [0.316, -0.105], [-0.190, -0.105], [0.316, 0.105]];
const tapHandle = () => { const g = B((b) => { b.add(cyl(0.0038, 0.0080, 14), mv('plasticRed'), 0, 0, 0.004, Z); b.add(rbox(0.0060, 0.0200, 0.0050, 0.0012), mv('plasticRed'), 0, -0.007, 0.0090); }); g.position.set(-0.0480, 0.2535, 0.0790); return g; };
const tankPart = () => { const g = tank(), t = tapHandle(); g.add(t); g.userData.tap = t; return g; };
// ---- alternator ----
const adapter = () => B((b) => { // bell housing between engine and stator
  const A = sh('castAlu'), f = holed(new THREE.Shape(arc(0.0700, 0, PI * 2, 48).slice(0, -1).map(([x, y]) => new THREE.Vector2(x, y))), hole(0, 0, 0.0360)); px(b, f, 0.0070, 0.0675, A); sx(b, 0.0700, 0.0850, 0.0890, 0.0960, A, 0, 0, 56); for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2 + PI / 8; b.beam([0.0670, Math.sin(a) * 0.0650, Math.cos(a) * 0.0650], [0.0930, Math.sin(a) * 0.0790, Math.cos(a) * 0.0790], 0.0180, 0.0065, A); }
  for (const [z, y] of LONGBOLTS) b.add(cyl(0.0068, 0.0120, 16), A, 0.0900, y, z, 0, 0, Z);
});
export const ADAPTBOLTS = ringPts(4, 0.0560, PI / 4), LONGBOLTS = ringPts(4, 0.0880, PI / 4);
const stator = () => B((b) => {
  const teeth = 24, p = []; for (let i = 0; i < teeth; i++) for (const [f, r] of [[0.02, 0.0485], [0.60, 0.0485], [0.64, 0.0640], [0.98, 0.0640]]) { const a = ((i + f) / teeth) * PI * 2; p.push([Math.cos(a) * r, Math.sin(a) * r]); }
  const lam = holed(new THREE.Shape(arc(0.0830, 0, PI * 2, 72).slice(0, -1).map(([x, y]) => new THREE.Vector2(x, y))), pathOf(p)); px(b, lam, 0.1000, 0.1460, sh('steel')); for (let k = 0; k < 9; k++) sx(b, 0.0829, 0.0833, 0.1040 + k * 0.0105, 0.1052 + k * 0.0105, sh('blackOxide'), 0, 0, 56);
  const C = sh('copper'); for (const [x, s] of [[0.0960, -1], [0.1960, 1]]) for (let i = 0; i < teeth; i++) { const a = ((i + 0.81) / teeth) * PI * 2, P = (t, r, d) => [x + s * d, Math.sin(t) * r, Math.cos(t) * r], m = a + ((5 / teeth) * PI * 2) / 2; b.add(pipe([P(a, 0.0570, -0.002), P(a + 0.08, 0.0580, 0.0070), P(m, 0.0620, 0.0125), P(m * 2 - a - 0.08, 0.0660, 0.0070), P(m * 2 - a, 0.0670, -0.002)], 0.0034, 7, 18), C); }
  for (let i = 0; i < teeth; i++) { const a = ((i + 0.81) / teeth) * PI * 2; b.addM(box(0.1010, 0.0120, 0.0046), C, M4(0.1460, 0, 0, -a + Z).multiply(M4(0, 0.0568, 0))); }
  for (const s of [-1, 1]) b.addM(rbox(0.0900, 0.0060, 0.0140, 0.001), sh('steel'), M4(0.146, -0.0850, s * 0.030)); b.add(pipe([[0.2050, 0.050, 0.040], [0.2140, 0.055, 0.062], [0.2060, 0.040, 0.0840], [0.200, 0.030, 0.0980]], 0.0030, 9), fx('plasticAmber'));
});
const winding = (b, w, a0) => { for (let k = 0; k < 4; k++) { const d = k * 0.0034, y = 0.0190 + k * 0.0052; b.addM(roundedLoop(0.0980 + d, w + d, 0.0030), mv('copper'), M4(0.1460, 0, 0, a0).multiply(M4(0, y, 0))); } };
const roundedLoop = (L, W, r) => pipe([[-L / 2, 0, -W / 2 + 0.006], [-L / 2 + 0.005, 0, -W / 2], [0, 0, -W / 2], [L / 2 - 0.005, 0, -W / 2], [L / 2, 0, -W / 2 + 0.006], [L / 2, 0, W / 2 - 0.006], [L / 2 - 0.005, 0, W / 2], [0, 0, W / 2], [-L / 2 + 0.005, 0, W / 2], [-L / 2, 0, W / 2 - 0.006]], r, 7, 60, true);
const rotor = () => {
  const g = B((b) => { const S = mv('steel');
    tx(b, [[0, 0.0700], [0.0200, 0.0700], [0.0200, 0.0930], [0.0145, 0.0940], [0.0145, 0.2000], [0.0120, 0.2010], [0.0120, 0.2600], [0, 0.2600]], S); sx(b, 0.0118, 0.0205, 0.2180, 0.2290, mv('machined')); sx(b, 0.0120, 0.0135, 0.2330, 0.2570, mv('plastic')); for (const x of [0.2350, 0.2465]) sx(b, 0.0130, 0.0152, x, x + 0.0070, mv('brass'));
    for (let i = 0; i < 9; i++) { const a = (i / 9) * PI * 2; b.addM(rbox(0.0080, 0.0220, 0.0020, 0.0007), mv('plastic'), M4(0.0860, 0, 0, a).multiply(M4(0, 0.0310, 0, 0.5))); } }); // cooling fan
  const two = B((b) => { const F = mv('blackOxide'), y1 = 0.0130, s = [...arc(0.0465, Z - 0.80, Z + 0.80, 18), [-0.0170, y1 + 0.004], [-0.0170, -y1 - 0.004], ...arc(0.0465, -Z - 0.80, -Z + 0.80, 18), [0.0170, -y1 - 0.004], [0.0170, y1 + 0.004]]; px(b, poly(s), 0.0920, 0.1460, F); for (const a of [0, PI]) winding(b, 0.0440, a); b.add(box(0.0920, 0.0004, 0.0030), mv('white'), 0.1460, 0.04655, 0); });
  const four = B((b) => { const F = mv('blackOxide'), s = []; for (let i = 0; i < 4; i++) { const c = Z + i * Z; s.push(...arc(0.0465, c - 0.56, c + 0.56, 10)); const m = c + Z / 2; s.push([Math.cos(m - 0.40) * 0.0330, Math.sin(m - 0.40) * 0.0330], [Math.cos(m) * 0.0190, Math.sin(m) * 0.0190], [Math.cos(m + 0.40) * 0.0330, Math.sin(m + 0.40) * 0.0330]); } px(b, poly(s), 0.0920, 0.1460, F); for (let i = 0; i < 4; i++) for (let k = 0; k < 2; k++) b.addM(roundedLoop(0.0980, 0.0360 + k * 0.004, 0.0026), mv('copper'), M4(0.1460, 0, 0, i * Z).multiply(M4(0, 0.0290 + k * 0.0052, 0))); b.add(box(0.0920, 0.0004, 0.0030), mv('white'), 0.1460, 0.04655, 0); });
  four.visible = false; g.add(two, four); Object.assign(g.userData, { two, four }); return g;
};
const rearBell = () => B((b) => {
  const A = sh('castAlu'); sx(b, 0.0700, 0.0850, 0.1965, 0.2060, A, 0, 0, 56); sx(b, 0.0207, 0.0270, 0.2140, 0.2300, A); px(b, holed(new THREE.Shape(arc(0.0290, 0, PI * 2, 32).slice(0, -1).map(([x, y]) => new THREE.Vector2(x, y))), hole(0, 0, 0.0165)), 0.0020, 0.2305, A); for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2 + PI / 6; b.beam([0.2060, Math.sin(a) * 0.0780, Math.cos(a) * 0.0780], [0.2220, Math.sin(a) * 0.0250, Math.cos(a) * 0.0250], 0.0160, 0.0070, A); }
  for (const [z, y] of LONGBOLTS) b.add(cyl(0.0072, 0.0160, 16), A, 0.2040, y, z, 0, 0, Z); b.add(rbox(0.0220, 0.0200, 0.0900, 0.003), A, 0.2050, -0.0880, 0); for (const s of [-1, 1]) b.add(cyl(0.0130, 0.0090, 20), fx('rubber'), 0.2050, -0.1010, s * 0.0320);
  for (const [z, y] of [...AVRBOLTS, BRUSHBOLT, ...ENDBOLTS]) b.add(cyl(0.0048, 0.0220, 12), A, 0.2180, y, z, 0, 0, Z);
});
export const AVRBOLTS = [[0.0400, -0.0100], [0.0400, -0.0560]], BRUSHBOLT = [-0.0300, 0.0440], ENDBOLTS = [[0.0700, 0.0280], [-0.0700, -0.0280]];
const avr = () => B((b) => { b.add(rbox(0.0200, 0.0600, 0.0360, 0.002), fx('plastic'), 0.2400, -0.0330, 0.0520 - 0.004); b.add(rbox(0.0030, 0.0560, 0.0320, 0.001), fx('plasticGrey'), 0.2510, -0.0330, 0.0480); for (const [y, m] of [[-0.018, 'copper'], [-0.030, 'plasticBlue'], [-0.044, 'plasticAmber']]) b.add(cyl(0.0050, 0.0060, 18), fx(m), 0.2540, y, 0.0520, 0, 0, Z); for (const [z, y] of AVRBOLTS) b.add(rbox(0.0040, 0.0120, 0.0120, 0.001), fx('plastic'), 0.2310, y, z); b.add(pipe([[0.2450, -0.0060, 0.0450], [0.2480, 0.0100, 0.0300], [0.2440, 0.0280, 0.0060]], 0.0016, 8), fx('plasticRed')).add(pipe([[0.2450, -0.0060, 0.0510], [0.2520, 0.0140, 0.0350], [0.2500, 0.0300, 0.0070]], 0.0016, 8), fx('plastic')); });
const brush = () => B((b) => { b.add(rbox(0.0260, 0.0240, 0.0150, 0.002), fx('plastic'), 0.2440, 0.0320, 0); for (const x of [0.2385, 0.2500]) { b.add(box(0.0055, 0.0100, 0.0055), fx('graphite'), x, 0.0180, 0); b.add(cyl(0.0022, 0.0060, 10), fx('brass'), x, 0.0460, 0); } b.beam([0.2330, 0.0380, -0.004], [0.2330, 0.0440, -0.0300], 0.0100, 0.0040, fx('plastic')); });
const endCover = () => B((b) => { const P = sh('plastic'); tx(b, [[0.0850, 0.2075], [0.0850, 0.2560], [0.0800, 0.2640], [0, 0.2640], [0, 0.2620], [0.0790, 0.2620], [0.0830, 0.2550], [0.0830, 0.2075], [0.0850, 0.2075]], P, 0, 0, 56); for (let k = -4; k <= 4; k++) { const w = Math.sqrt(0.070 ** 2 - (k * 0.0125) ** 2) * 1.6; b.add(rbox(0.0020, 0.0050, w, 0.0007), sh('blackOxide'), 0.2645, k * 0.0125, 0); } for (const [z, y] of ENDBOLTS) b.add(cyl(0.0075, 0.0030, 18), P, 0.2650, y, z, 0, 0, Z); });
// ---- control panel ----
export const PZ = 0.1660, PANEL = { x0: 0.072, x1: 0.332, y0: -0.066, y1: 0.176 };
export const SPOT = { outA: [0.120, 0.004], outB: [0.196, 0.004], breaker: [0.276, 0.012], meter: [0.128, 0.110], sw: [0.210, 0.110], dc: [0.288, 0.092], led: [0.288, 0.146] };
const panel = () => B((b) => {
  const P = sh('graphite'), w = PANEL.x1 - PANEL.x0, h = PANEL.y1 - PANEL.y0, cx = (PANEL.x0 + PANEL.x1) / 2, cy = (PANEL.y0 + PANEL.y1) / 2, s = roundRect(w, h, 0.010), at = ([x, y]) => [x - cx, y - cy]; for (const k of ['outA', 'outB']) s.holes.push(hole(...at(SPOT[k]), 0.0220)); s.holes.push(hole(...at(SPOT.meter), 0.0300), hole(...at(SPOT.sw), 0.0135)); s.holes.push(pathOf(roundRect(0.030, 0.052, 0.002, ...at(SPOT.breaker)).getPoints(3).map((p) => [p.x, p.y])));
  b.add(ext(s, 0.0030, 0, 20), P, cx, cy, PZ); const r = holed(roundRect(w, h, 0.010), roundRect(w - 0.005, h - 0.005, 0.008)); b.add(ext(r, 0.0320, 0, 8), P, cx, cy, PZ - 0.0170); for (const [x, y] of PANELBOLTS) b.add(cyl(0.0070, 0.0010, 18), P, x, y, PZ + 0.0018, Z);
  for (const [x, y, k] of [[SPOT.dc[0] - 0.015, SPOT.dc[1], 'plasticRed'], [SPOT.dc[0] + 0.015, SPOT.dc[1], 'rubber']]) { b.add(cyl(0.0035, 0.0140, 12), fx('brass'), x, y, PZ + 0.008, Z); b.add(cyl(0.0085, 0.0100, 6), fx(k), x, y, PZ + 0.0105, Z); } b.add(cyl(0.0060, 0.0060, 18), fx('chrome'), SPOT.led[0], SPOT.led[1], PZ + 0.0030, Z);
  b.add(cyl(0.0075, 0.0100, 18), fx('plastic'), SPOT.dc[0], SPOT.dc[1] - 0.030, PZ + 0.0060, Z); // fuse holder
  const q = fx('rubber'); b.add(pipe([[0.150, 0.004, PZ - 0.012], [0.170, 0.050, PZ - 0.030], [0.200, 0.030, 0.1080], [0.200, 0.030, 0.0980]], 0.0050, 10), q); b.add(pipe([[0.268, 0.030, PZ - 0.014], [0.240, 0.060, PZ - 0.026], [0.190, 0.060, PZ - 0.026], [0.160, 0.030, PZ - 0.016]], 0.0026, 8), fx('plasticBlue')); b.add(pipe([[0.284, 0.030, PZ - 0.014], [0.250, 0.075, PZ - 0.024], [0.170, 0.075, PZ - 0.024], [0.132, 0.080, PZ - 0.018]], 0.0026, 8), fx('plasticAmber'));
});
export const PANELBOLTS = [[PANEL.x0 + 0.011, PANEL.y0 + 0.011], [PANEL.x1 - 0.011, PANEL.y1 - 0.011], [PANEL.x1 - 0.011, PANEL.y0 + 0.011], [PANEL.x0 + 0.011, PANEL.y1 - 0.011]];
const outlet = (k) => () => B((b) => { // round socket with two contacts and earth clips
  const P = sh('plasticBlue'), [x, y] = SPOT[k]; b.add(turned([[0.0205, -0.0150], [0.0212, -0.0150], [0.0212, 0.0015], [0.0290, 0.0020], [0.0290, 0.0060], [0.0265, 0.0085], [0.0205, 0.0085], [0.0195, 0.0060], [0.0195, -0.0100], [0, -0.0100], [0, -0.0150], [0.0205, -0.0150]].map(([r, z]) => [r, z]), 40), P, x, y, PZ, Z);
  for (const s of [-1, 1]) { b.add(cyl(0.0028, 0.0010, 14), fx('blackOxide'), x + s * 0.0095, y, PZ - 0.0094, Z); b.add(rbox(0.0050, 0.0020, 0.0130, 0.0006), fx('brass'), x, y + s * 0.0188, PZ - 0.0020); b.add(cyl(0.0020, 0.0120, 10), fx('brass'), x + s * 0.0095, y, PZ - 0.0200, Z); }
  for (const s of [-1, 1]) b.add(rbox(0.0110, 0.0090, 0.0034, 0.0015), P, x, y + s * 0.0310, PZ + 0.0032);
});
const breaker = () => { const [x, y] = SPOT.breaker, g = B((b) => { b.add(rbox(0.0290, 0.0510, 0.0340, 0.002), sh('plasticGrey'), x, y, PZ - 0.0110); b.add(rbox(0.0190, 0.0230, 0.0100, 0.0015), sh('white'), x, y, PZ + 0.0080); b.add(rbox(0.0360, 0.0030, 0.0120, 0.001), fx('steel'), x, y + 0.030, PZ - 0.010); }), t = B((b) => { b.add(rbox(0.0110, 0.0110, 0.0100, 0.0015), mv('blackOxide'), 0, 0, 0.0070); }); t.position.set(x, y, PZ + 0.0110); g.add(t); g.userData.toggle = t; return g; };
const dialFace = () => canvasTexture(256, 256, (c, w) => {
  c.fillStyle = '#f3f3ec'; c.fillRect(0, 0, w, w); c.translate(w / 2, w * 0.60); c.strokeStyle = c.fillStyle = '#15191b'; c.textAlign = 'center'; c.textBaseline = 'middle'; const a = (v) => -PI / 2 + ((v / 300) * 2 - 1) * 0.86;
  c.lineWidth = 9; c.strokeStyle = '#2f8a4b'; c.beginPath(); c.arc(0, 0, 90, a(215), a(245)); c.stroke(); c.strokeStyle = '#15191b'; for (let v = 0; v <= 300; v += 10) { const big = v % 50 === 0; c.lineWidth = big ? 4 : 2; c.beginPath(); c.moveTo(Math.cos(a(v)) * 98, Math.sin(a(v)) * 98); c.lineTo(Math.cos(a(v)) * (big ? 80 : 88), Math.sin(a(v)) * (big ? 80 : 88)); c.stroke(); if (v % 100 === 0) { c.font = '700 21px Arial'; c.fillText(v, Math.cos(a(v)) * 63, Math.sin(a(v)) * 63); } } c.font = '700 26px Arial'; c.fillText('V', 0, 44);
});
const meter = () => {
  const [x, y] = SPOT.meter, g = B((b) => { b.add(turned([[0.0280, -0.0200], [0.0296, -0.0200], [0.0296, 0.0015], [0.0335, 0.0020], [0.0335, 0.0055], [0.0300, 0.0075], [0.0280, 0.0075], [0.0280, -0.0200]], 44), sh('blackOxide'), x, y, PZ, Z); b.add(cyl(0.0290, 0.0030, 36), sh('plastic'), x, y, PZ - 0.0185, Z); });
  const f = new THREE.Mesh(new THREE.CircleGeometry(0.0281, 40), new THREE.MeshStandardMaterial({ map: dialFace(), roughness: 0.6, name: 'dial' })); f.position.set(x, y, PZ - 0.0005); g.add(f); const n = B((b) => { b.add(box(0.0010, 0.0230, 0.0006), mv('red'), 0, 0.0095, 0); b.add(cyl(0.0024, 0.0016, 14), mv('blackOxide'), 0, 0, 0, Z); }); n.position.set(x, y - 0.0056, PZ + 0.0010); g.add(n); g.userData.needle = n; return g;
};
const engSwitch = () => { const [x, y] = SPOT.sw, g = B((b) => { b.add(turned([[0.0100, -0.0180], [0.0130, -0.0180], [0.0130, 0.0015], [0.0185, 0.0020], [0.0185, 0.0040], [0.0165, 0.0050], [0.0100, 0.0050], [0.0100, -0.0180]], 32), sh('plastic'), x, y, PZ, Z); b.add(cyl(0.0110, 0.0020, 24), sh('plastic'), x, y, PZ - 0.0060, Z); }), t = B((b) => { b.add(rbox(0.0150, 0.0190, 0.0080, 0.002), mv('red'), 0, 0, 0); b.add(box(0.0016, 0.0045, 0.0002), mv('white'), 0, 0.0055, 0.0041).add(torus(0.0021, 0.0005, 16, 5), mv('white'), 0, -0.0052, 0.0041); }); t.position.set(x, y, PZ + 0.0040); g.add(t); g.userData.rocker = t; return g; };
const rectifier = () => B((b) => { const x = SPOT.dc[0], y = SPOT.dc[1] - 0.004; for (let k = -3; k <= 3; k++) b.add(box(0.0016, 0.0300, 0.0120), fx('castAlu'), x + k * 0.0045, y, PZ - 0.0250); b.add(box(0.0320, 0.0300, 0.0020), fx('castAlu'), x, y, PZ - 0.0180); b.add(rbox(0.0220, 0.0220, 0.0070, 0.0015), fx('plastic'), x, y, PZ - 0.0135); for (const [u, v] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) b.add(box(0.0060, 0.0008, 0.0050), fx('copper'), x + u * 0.0065, y + v * 0.0065, PZ - 0.0080); });
// ---- frame ----
export const BASE = -0.1300;
const frame = () => B((b) => {
  const T = sh('graphite'), R = 0.0125, x0 = -0.222, x1 = 0.352, y0 = -0.1140, y1 = 0.3850, z = 0.1880, c = 0.060;
  for (const s of [-1, 1]) b.add(pipe([[x0 + c, y0, s * z], [x0 + 0.018, y0 + 0.018, s * z], [x0, y0 + c, s * z], [x0, y0 + c + 0.02, s * z], [x0, y1 - c - 0.02, s * z], [x0, y1 - c, s * z], [x0 + 0.018, y1 - 0.018, s * z], [x0 + c, y1, s * z], [x0 + c + 0.02, y1, s * z], [x1 - c - 0.02, y1, s * z], [x1 - c, y1, s * z], [x1 - 0.018, y1 - 0.018, s * z], [x1, y1 - c, s * z], [x1, y1 - c - 0.02, s * z], [x1, y0 + c + 0.02, s * z], [x1, y0 + c, s * z], [x1 - 0.018, y0 + 0.018, s * z], [x1 - c, y0, s * z], [x1 - c - 0.02, y0, s * z], [x0 + c + 0.02, y0, s * z]], R, 14, 130, true), T);
  for (const x of [x0 + c + 0.01, x1 - c - 0.01]) { b.rod([x, y1, -z], [x, y1, z], R * 0.92, T, 16); b.rod([x, y0, -z], [x, y0, z], R * 0.92, T, 16); for (const s of [-1, 1]) b.add(cyl(0.017, 0.012, 22), fx('rubber'), x, y0 - 0.0100, s * (z - 0.012)); }
  for (const r of [-0.075, 0.045]) b.add(rbox(x1 - x0 - 0.10, 0.0080, 0.0420, 0.002), T, (x0 + x1) / 2, y0 + 0.0030, r); b.add(rbox(0.050, 0.0060, 0.130, 0.002), T, 0.205, y0 + 0.0065 - 0.001, -0.004);
  for (const [x, k] of [[-0.190, -1], [0.316, 1]]) { b.beam([x, 0.2600, -z], [x, 0.2600, z], 0.0080, 0.0240, T); for (const s of [-1, 1]) b.beam([x, 0.2600, s * z], [k < 0 ? x0 : x1, 0.2600, s * z], 0.0200, 0.0060, T); }
  for (const x of [PANELBOLTS[0][0], PANELBOLTS[1][0]]) { b.beam([x, y0, z - 0.030], [x, 0.2600, z - 0.030], 0.0160, 0.0040, T); b.add(rbox(0.016, 0.0040, 0.034, 0.001), T, x, y0 + 0.006, z - 0.016); b.add(rbox(0.016, 0.0040, 0.034, 0.001), T, x, 0.2585, z - 0.016); }
});

// ---- the table: geometry, what carries it, what blocks it, how it comes out, how it lies on the bench ----
const caseLay = [-Z, 0, 0], star = [[-1, -1], [1, 1], [1, -1], [-1, 1]];
export const PARTS = [
  { id: 'g-frame', name: 'Frame', kind: 'Chassis', build: frame, fixed: true, still: true, big: true, text: 'Bent steel tube that carries everything and takes the knocks. The engine and alternator sit in it on rubber, so the shaking stays inside.', facts: [['Tube', '25 mm steel']], ex: [0, 0, 0] },
  { id: 'g-case', name: 'Crankcase and cylinder', kind: 'Casting', build: crankcase, fixed: true, big: true, text: 'One aluminium casting holds the crankshaft, the camshaft and the oil, with an iron cylinder cast into the top. There is no water: the fins give heat straight to the air.', facts: [['Displacement', '196 cc'], ['Bore × stroke', '68 × 54 mm']], ex: [0, 0, 0] },
  { id: 'g-hose', name: 'Fuel hose', kind: 'Fuel system', on: 'g-frame', need: ['g-tank', 'g-carb'], build: hose, out: [-0.7, 0, 0.7], ex: [-0.03, 0.10, 0.14], lay: [Z, 0, 0], small: true, text: 'Petrol runs down it from the tap to the carburettor by gravity alone. Close the tap before you pull it off.', facts: [['Bore', '6 mm']] },
  { id: 'g-tank', name: 'Fuel tank', kind: 'Fuel system', on: 'g-frame', by: ['g-hose'], build: tankPart, out: U, ex: [0, 0.36, 0], big: true, text: 'Two steel pressings welded at the seam. It sits above the engine so fuel flows without a pump. The red lever underneath is the tap.', facts: [['Capacity', '12 litres']], bolts: [10, 10, 6, 18, 'socket', ...TANKBOLTS.map(([x, z]) => [x, 0.2672, z, U])] },
  { id: 'g-outA', name: 'Outlet A', kind: 'Electrical', on: 'g-panel', build: outlet('outA'), out: N, ex: [0, 0, 0.07], small: true, text: 'A 230 V socket. Both outlets are wired in parallel, so each gets the full voltage and their currents add up in the breaker.', facts: [['Rating', '16 A, 230 V']], bolts: [1.5, 5, 4, 14, 'screwdriver', ...[1, -1].map((s) => [SPOT.outA[0], SPOT.outA[1] + s * 0.0310, PZ + 0.0049, N])] },
  { id: 'g-outB', name: 'Outlet B', kind: 'Electrical', on: 'g-panel', build: outlet('outB'), out: N, ex: [0, 0, 0.07], small: true, text: 'The second 230 V socket, in parallel with the first. The bench grinder plugs in here.', facts: [['Rating', '16 A, 230 V']], bolts: [1.5, 5, 4, 14, 'screwdriver', ...[1, -1].map((s) => [SPOT.outB[0], SPOT.outB[1] + s * 0.0310, PZ + 0.0049, N])] },
  { id: 'g-panel', name: 'Control panel', kind: 'Electrical', on: 'g-frame', build: panel, out: N, ex: [0.02, 0, 0.24], big: true, text: 'Carries the outlets, meter, breaker and switch. Take it off to reach the backs of them and the 12 V rectifier.', facts: [['Outlets', '2 × 230 V, 1 × 12 V']], bolts: [5, 8, 5, 16, 'socket', ...PANELBOLTS.map(([x, y]) => [x, y, PZ + 0.0023, N])] },
  { id: 'g-breaker', name: 'Circuit breaker', kind: 'Electrical', on: 'g-panel', by: ['g-panel'], build: breaker, out: NZ, ex: [0, 0, -0.07], small: true, text: 'Two protections in one. A strip of two metals bends as it warms and trips after a while on a mild overload. A magnet trips it at once on a short circuit.', facts: [['Rating', '10 A']], bolts: [1.5, 5, 4, 10, 'screwdriver', ...[1, -1].map((s) => [SPOT.breaker[0] + s * 0.0145, SPOT.breaker[1] + 0.030, PZ - 0.0165, NZ])] },
  { id: 'g-meter', name: 'Voltmeter', kind: 'Electrical', on: 'g-panel', by: ['g-panel'], build: meter, out: N, ex: [0, 0, 0.07], small: true, text: 'Reads the voltage at the outlets. Green marks the safe range for mains equipment.', facts: [['Range', '0 to 300 V']] },
  { id: 'g-switch', name: 'Engine switch', kind: 'Ignition', on: 'g-panel', by: ['g-panel'], build: engSwitch, out: N, ex: [0, 0, 0.07], small: true, text: 'Off does not cut a supply: it connects the ignition coil to the frame, so there is nothing left for a spark.', facts: [['Type', 'Rocker']] },
  { id: 'g-rect', name: 'Bridge rectifier', kind: 'Electrical', on: 'g-panel', by: ['g-panel'], build: rectifier, out: NZ, ex: [0, 0, -0.09], small: true, text: 'Four diodes. Each lets current through one way only, and between them they turn both halves of the AC wave the same way up. That is what charges a 12 V battery.', facts: [['Diodes', '4'], ['Rating', '15 A']], bolts: [1.5, 5, 4, 12, 'screwdriver', [SPOT.dc[0], SPOT.dc[1] - 0.004, PZ - 0.0190, NZ]] },
  { id: 'g-recoil', name: 'Recoil starter', kind: 'Starting', on: 'g-shroud', build: recoil, out: NX, ex: [-0.16, 0, 0], lay: [0, 0, Z], text: 'Pull the cord and two dogs swing out, catch the steel cup and spin the engine. When the engine runs faster than the cord the dogs let go, and a flat spring winds the cord back in.', facts: [['Cord', '1.25 m'], ['Spool', '110 mm']], bolts: [6, 8, 5, 14, 'socket', ...RECOILBOLTS.map(([z, y]) => [-0.1502, y, z, NX])] },
  { id: 'g-shroud', name: 'Fan shroud', kind: 'Cooling', on: 'g-case', by: ['g-recoil'], build: shroud, out: NX, ex: [-0.34, 0, 0], lay: [0, 0, Z], big: true, text: 'Turns the flywheel into a proper blower by steering its air up and over the cylinder fins. Run the engine without it and it cooks, however fast the fan spins.', facts: [['Material', 'Pressed steel']], bolts: [8, 10, 6, 90, 'socket', ...FANBOLTS.map(([z, y]) => [-0.1462, y, z, NX])] },
  { id: 'g-cup', name: 'Starter cup', kind: 'Starting', on: 'g-crank', by: ['g-shroud', 'g-recoil'], need: ['g-fan'], build: cup, out: NX, ex: [-0.27, 0, 0], lay: [0, 0, Z], small: true, text: 'The recoil starter grabs this. Its nut also clamps the fan and flywheel onto the tapered end of the crankshaft, so it is the tightest one on the engine.', facts: [['Drive', 'Six slots']], bolts: [70, 19, 12, 16, 'socket', [-0.1040, 0, 0, NX]] },
  { id: 'g-fan', name: 'Cooling fan', kind: 'Cooling', on: 'g-crank', by: ['g-cup', 'g-shroud'], need: ['g-fly'], build: fan, out: NX, ex: [-0.20, 0, 0], lay: [0, 0, Z], text: 'Moulded blades on the face of the flywheel. The faster the engine turns, the more air it moves.', facts: [['Blades', '18']] },
  { id: 'g-fly', name: 'Flywheel and magnets', kind: 'Ignition', on: 'g-crank', by: ['g-fan'], build: flywheel, out: NX, ex: [-0.12, 0, 0], lay: [0, 0, Z], text: 'Its weight carries the engine through the three strokes that make no power. The magnets in its rim sweep past the coil once a turn and make the spark, so this engine needs no battery.', facts: [['Mass', '4.6 kg'], ['Magnets', '1 pair']] },
  { id: 'g-coil', name: 'Ignition coil', kind: 'Ignition', on: 'g-case', by: ['g-shroud'], build: coil, out: [0, 0.75, 0.66], ex: [-0.05, 0.05, 0.07], small: true, text: 'As the magnets pass, the changing field drives a current in the coil. A transistor cuts that current at the right moment and the collapse makes about 15,000 V.', facts: [['Air gap', '0.4 mm'], ['Output', '15 kV']], bolts: [8, 8, 5, 26, 'socket', ...[-1, 1].map((s) => { const a = 0.72, y = 0.1122, z = s * 0.0170; return [-0.0845, Math.cos(a) * y - Math.sin(a) * z, Math.sin(a) * y + Math.cos(a) * z, [0, Math.cos(a), Math.sin(a)]]; })] },
  { id: 'g-lead', name: 'Plug lead', kind: 'Ignition', on: 'g-case', need: ['g-plug'], build: lead, out: PD, ex: [0.02, 0.20, 0.13], lay: [Z, 0, 0], small: true, text: 'Thick rubber around a thin wire, to keep 15,000 V from jumping to the nearest metal. Pull the cap off before any work near the fan.', facts: [['Voltage', '15 kV']] },
  { id: 'g-plug', name: 'Spark plug', kind: 'Ignition', on: 'g-head', by: ['g-lead'], build: plug, at: PLUG, thread: [22, 16, 12, 19, 'socket', 0.0170], out: PD, ex: [0.012, 0.075, 0.05], lay: [0, 0, Z], wear: 'plug', dirty: true, small: true, text: 'Fires once every turn, though only every second spark lights anything. The other falls on the exhaust stroke and is wasted.', facts: [['Gap', '0.7 mm']] },
  { id: 'g-aircover', name: 'Air filter cover', kind: 'Intake', on: 'g-airbox', build: airCover, out: N, ex: [0, 0, 0.12], text: 'One screw and the filter is in your hand.', facts: [['Material', 'Nylon']], bolts: [2, 7, 5, 24, 'screwdriver', [AIR.x, AIR.y + 0.020, 0.1432, N]] },
  { id: 'g-element', name: 'Air filter element', kind: 'Intake', on: 'g-airbox', by: ['g-aircover'], build: element, out: N, ex: [0, 0, 0.055], wear: 'filter', dirty: true, text: 'Oiled foam over pleated paper. On a building site it can clog in a week, and then the engine runs rich and cannot carry its load.', facts: [['Service', 'Clean every 50 hours']] },
  { id: 'g-airbox', name: 'Air filter base', kind: 'Intake', on: 'g-carb', by: ['g-element', 'g-aircover'], build: airbox, out: N, ex: [0, 0, 0.13], text: 'Leads clean air into the carburettor, and takes in oil mist from the breather hose so it is burnt and not dripped.', facts: [], bolts: [8, 10, 6, 14, 'socket', ...[-1, 1].map((s) => [CX + s * 0.0200, CY, 0.0929, N])] },
  { id: 'g-carb', name: 'Carburettor', kind: 'Fuel system', on: 'g-head', by: ['g-airbox', 'g-hose'], build: carb, out: N, ex: [0, 0, 0.13], wear: 'carb', dirty: true, text: 'Air speeds up through its narrow throat, the pressure drops, and petrol is drawn up from the brass bowl through a jet the size of a pinhole. Stale fuel blocks that jet: the commonest fault of all on generators.', facts: [['Throat', '14 mm'], ['Main jet', '0.68 mm']], bolts: [9, 10, 6, 52, 'socket', ...[-1, 1].map((s) => [CX + s * 0.0200, CY + s * 0.0070, 0.0897, N])] },
  { id: 'g-arm', name: 'Governor lever and spring', kind: 'Governor', on: 'g-case', build: govArm, at: { p: [LEVER.x, LEVER.y, LEVER.z] }, out: [0.3, 0.2, 0.9], ex: [0.06, 0, 0.10], lay: [-Z, 0, 0], small: true, text: 'A tug of war. The spring pulls the throttle open and the spinning weights inside push it shut. Where they balance is the running speed, and the screw on the spring sets it.', facts: [['Set speed', '3000 rpm']], bolts: [8, 8, 5, 12, 'socket', [LEVER.x + 0.044, LEVER.y - 0.0015, LEVER.z - 0.0165, U]] },
  { id: 'g-muffler', name: 'Silencer', kind: 'Exhaust', on: 'g-head', build: muffler, out: [0.4, 0.2, -0.9], ex: [0.12, 0.10, -0.20], lay: [0, 0, 0], text: 'The gas arrives at up to 700 °C in sharp pulses. Baffles inside smooth them out. After an hour on full load the pipe glows, which is what the wire guard is for.', facts: [['Material', 'Steel']], bolts: [18, 10, 8, 22, 'wrench', ...[1, -1].map((s) => [0.0563, D + 0.0160, s * 0.0190, X])] },
  { id: 'g-cover', name: 'Rocker cover', kind: 'Cover', on: 'g-head', build: rockerCover, out: U, ex: [0, 0.150, 0], text: 'Keeps the oil mist in. The hose leads it back to the air filter.', facts: [], bolts: [9, 8, 6, 14, 'socket', ...star.map(([x, z]) => [x * 0.0345, TOP + 0.0103, z < 0 ? -0.061 : 0.0135, U])] },
  ...[['I', -1], ['E', 1]].flatMap(([k, s]) => { const n = k === 'I' ? 'Intake' : 'Exhaust'; return [
    { id: 'g-rock' + k, name: `${n} rocker arm`, kind: 'Valve gear', on: 'g-head', by: ['g-cover'], need: ['g-push' + k, 'g-valve' + k], build: rocker, at: { p: [s * VX, PIVOT.y, PIVOT.z] }, out: U, ex: [s * 0.010, 0.100, 0], small: true, text: 'A see-saw. The pushrod lifts one end and the other pushes the valve open.', facts: [['Ratio', '1 to 1']], bolts: [10, 10, 6, 30, 'socket', [0, 0.0078, 0, U]] },
    { id: 'g-push' + k, name: `${n} pushrod`, kind: 'Valve gear', on: 'g-case', by: ['g-rock' + k], need: ['g-tap' + k, 'g-cam'], build: pushrod, at: { p: [s * VX, 0, CAM.z] }, out: U, ex: [s * 0.014, 0.100, -0.012], lay: [0, 0, Z], small: true, text: 'Carries the lift from the camshaft in the crankcase up to the head. Cheap, simple, and good enough at 3000 rpm.', facts: [['Length', '175 mm']] },
    { id: 'g-spring' + k, need: ['g-valve' + k], name: `${n} valve spring`, kind: 'Valve gear', on: 'g-head', by: ['g-rock' + k, 'g-head'], build: spring, at: { p: [s * VX, VY, 0] }, out: U, ex: [s * 0.004, 0.050, 0], small: true, text: 'Shuts the valve and keeps every part of the linkage in contact down to the cam.', facts: [] },
    { id: 'g-valve' + k, name: `${n} valve`, kind: 'Valve gear', on: 'g-head', by: ['g-spring' + k, 'g-head'], build: valve(GEN.valve['r' + k], k === 'I' ? 'machined' : 'steel'), at: { p: [s * VX, VY, 0] }, out: [0, -1, 0], ex: [s * 0.004, -0.035, 0], lay: [Z, 0, 0], small: true, wear: 'seats', dirty: true, text: k === 'I' ? 'Lets the mixture in from the carburettor.' : 'Lets the burnt gas out. It runs far hotter than its neighbour.', facts: [['Head', `${GEN.valve['r' + k] * 2000} mm`]] },
  ]; }),
  { id: 'g-head', name: 'Cylinder head', kind: 'Casting', on: 'g-case', by: ['g-shroud', 'g-tank', 'g-carb', 'g-muffler', 'g-cover', 'g-rockI', 'g-rockE', 'g-pushI', 'g-pushE', 'g-lead'], build: headPart, out: U, ex: [0, 0.150, 0], big: true, wear: 'head', dirty: true, text: 'Slice it open to see the shallow chamber and the two short ports: intake to the front, exhaust to the side. Deep fins carry the heat away.', facts: [['Compression', `${G.RATIO.toFixed(1)} to 1`]], bolts: [24, 12, 8, 62, 'socket', ...star.map(([x, z]) => [x * 0.041, TOP + 0.0004, z * 0.040, U])] },
  { id: 'g-gasket', name: 'Head gasket', kind: 'Seal', on: 'g-case', by: ['g-head'], build: gasket, out: U, ex: [0, 0.085, 0], wear: 'gasket', text: 'Seals 45 bar of burning gas on one side and the pushrod tunnel on the other.', facts: [['Thickness', '1 mm']] },
  { id: 'g-endcover', name: 'Alternator end cover', kind: 'Cover', on: 'g-rear', build: endCover, out: X, ex: [0.16, 0, 0], lay: [0, 0, -Z], text: 'Cooling air is drawn in through its slots. Behind it are the brushes and the voltage regulator.', facts: [], bolts: [3, 7, 5, 48, 'screwdriver', ...ENDBOLTS.map(([z, y]) => [0.2664, y, z, X])] },
  { id: 'g-avr', name: 'Voltage regulator', kind: 'Alternator', on: 'g-rear', by: ['g-endcover'], build: avr, out: X, ex: [0.09, -0.02, 0.05], lay: [0, 0, -Z], small: true, text: 'Watches the output and feeds just enough current to the rotor to hold 230 V. More load, more current. Without it the alternator makes only the few volts left over from the iron’s own magnetism.', facts: [['Type', 'Electronic, half-wave'], ['Holds', '230 V']], bolts: [2, 7, 4, 14, 'screwdriver', ...AVRBOLTS.map(([z, y]) => [0.2331, y, z, X])] },
  { id: 'g-brush', name: 'Brush holder', kind: 'Alternator', on: 'g-rear', by: ['g-endcover'], build: brush, out: U, ex: [0.07, 0.07, 0], small: true, wear: 'brush', text: 'Two sticks of carbon pressed onto the spinning brass rings by springs. They carry the regulator’s current to the rotor, and they wear away doing it.', facts: [['Current', '0.8 to 1.3 A']], bolts: [2, 7, 4, 12, 'screwdriver', [0.2352, BRUSHBOLT[1], BRUSHBOLT[0], X]] },
  { id: 'g-rear', name: 'Rear bearing housing', kind: 'Alternator', on: 'g-adapt', by: ['g-endcover', 'g-avr', 'g-brush'], need: ['g-stator', 'g-rotor'], build: rearBell, out: X, ex: [0.27, 0, 0], lay: [0, 0, Z], text: 'Holds the far end of the rotor in a ball bearing and clamps the stator with four long bolts.', facts: [['Bearing', '24 × 41 mm']], bolts: [9, 10, 6, 122, 'socket', ...LONGBOLTS.map(([z, y]) => [0.2122, y, z, X])] },
  { id: 'g-stator', name: 'Stator', kind: 'Alternator', on: 'g-adapt', by: ['g-rear'], build: stator, out: X, ex: [0.18, 0, 0], lay: [0, 0, Z], big: true, wear: 'stator', text: 'The part that stands still and makes the electricity. As the rotor’s field sweeps through its copper coils it pushes current one way, then the other. The iron is stacked from thin sheets so that no current can swirl in it.', facts: [['Output', '2.2 kW'], ['Slots', '24'], ['Winding', '0.9 Ω']] },
  { id: 'g-rotor', name: 'Rotor', kind: 'Alternator', on: 'g-crank', by: ['g-rear', 'g-stator'], need: ['g-cover2', 'g-adapt'], build: rotor, out: X, ex: [0.115, 0, 0], lay: [0, 0, 0], text: 'An electromagnet bolted to the crankshaft. Current reaches its windings through the two brass rings. Turning it is hard work: the more current the stator gives, the harder its field pushes back.', facts: [['Diameter', '93 mm']], bolts: [25, 13, 8, 196, 'socket', [0.2600, 0, 0, X]] },
  { id: 'g-adapt', name: 'Bell housing', kind: 'Alternator', on: 'g-case', by: ['g-rotor', 'g-stator', 'g-rear'], need: ['g-cover2'], build: adapter, out: X, ex: [0.11, 0, 0], lay: [0, 0, Z], text: 'Joins the alternator to the engine and keeps the two in line to a few hundredths of a millimetre.', facts: [], bolts: [18, 12, 8, 20, 'socket', ...ADAPTBOLTS.map(([z, y]) => [0.0712, y, z, X])] },
  { id: 'g-drain', name: 'Oil drain plug', kind: 'Lubrication', on: 'g-case', build: null, thread: [18, 12, 10, 12, 'socket', 0], at: { p: [0.004, -0.066, 0.0735], d: [0, 0, 1] }, out: N, ex: [0, 0, 0.05], small: true, text: 'Undo it to let the oil out. Small engines have no oil filter, so the oil itself has to be changed often.', facts: [['Thread', 'M10']] },
  { id: 'g-cover2', name: 'Crankcase side cover', kind: 'Cover', on: 'g-case', by: ['g-adapt', 'g-rotor'], need: ['g-crank', 'g-cam', 'g-rodcap', 'g-gov'], build: sideCover, out: X, ex: [0.065, 0, 0], lay: [0, 0, -Z], big: true, needsDry: true, text: 'Closes the crankcase and carries one of the two main bearings. Behind it are the crankshaft, camshaft and governor.', facts: [['Material', 'Cast aluminium']], bolts: [22, 12, 8, 30, 'socket', ...COVERBOLTS.map(([z, y]) => [0.0652, y, z, X])] },
  { id: 'g-bearR', name: 'Main bearing, alternator side', kind: 'Crank train', on: 'g-cover2', by: ['g-cover2'], build: bearing(0.0530), out: NX, ex: [-0.012, 0, 0], lay: [0, 0, Z], small: true, wear: 'bearings', text: 'Nine steel balls between two hardened rings. It needs only a splash of oil, which is all it gets.', facts: [['Size', '25 × 52 × 11 mm']] },
  { id: 'g-gov', name: 'Governor weights', kind: 'Governor', on: 'g-case', by: ['g-cover2'], build: governor, at: { p: [0.0390, GOV.y, GOV.z] }, out: X, ex: [0.040, -0.02, 0.05], small: true, text: 'Two weights on a gear driven by the crankshaft. The faster they spin the further they swing out, and that movement closes the throttle. No electronics, and it reacts within a tenth of a second.', facts: [['Droop', 'About 5%']] },
  { id: 'g-rodcap', name: 'Connecting-rod cap', kind: 'Crank train', on: 'g-rod', by: ['g-cover2'], build: rodCap, out: [0.6, -0.8, 0], ex: [0, -0.030, 0], lay: [0, 0, 0], small: true, text: 'The finger underneath is the dipper. It slaps through the oil on every turn and throws it over everything inside. There is no oil pump, so without this the engine runs dry.', facts: [['Bolts', '2 × M6']], bolts: [12, 10, 6, 24, 'socket', ...[-1, 1].map((s) => [0, -GEN.rod - 0.0113, s * 0.0225, [0, -1, 0]])] },
  { id: 'g-cam', name: 'Camshaft', kind: 'Valve gear', on: 'g-case', by: ['g-cover2'], need: ['g-crank', 'g-tapI', 'g-tapE'], build: camshaft, at: { p: [0, CAM.y, CAM.z] }, out: X, ex: [0.050, -0.025, -0.05], lay: [0, 0.5, 0], wear: 'cams', text: 'Two lobes, one for each valve, on a gear with twice the teeth of the crank gear. It turns once for every two turns of the crank. The white dots must meet when it goes in.', facts: [['Teeth', '20 crank, 40 cam'], ['Lift', '5.5 mm']] },
  ...[['I', -1], ['E', 1]].map(([k, s]) => ({ id: 'g-tap' + k, name: `${k === 'I' ? 'Intake' : 'Exhaust'} tappet`, kind: 'Valve gear', on: 'g-case', by: ['g-cam', 'g-push' + k], build: tappet, at: { p: [s * VX, 0, CAM.z] }, out: [0.7, -0.7, 0], ex: [s * 0.006, 0.030, -0.045], small: true, text: 'A hardened foot that rides on the cam and turns its rotation into a straight push.', facts: [] })),
  { id: 'g-piston', name: 'Piston', kind: 'Crank train', on: 'g-case', by: ['g-head', 'g-gasket', 'g-rodcap'], need: ['g-crank', 'g-rod', 'g-pin'], build: piston, out: U, ex: [0, 0.060, 0], lay: [Z, 0, 0], wear: 'piston', dirty: true, text: 'Stops and starts a hundred times a second at 3000 rpm. It comes out of the top with the connecting rod attached.', facts: [['Diameter', '67.4 mm']] },
  { id: 'g-ring1', name: 'Top compression ring', kind: 'Crank train', on: 'g-piston', by: ['g-piston'], build: ring(0.0179, 0.0013, 0.5, 'chrome'), out: U, ex: [0, 0.018, 0], small: true, wear: 'rings', text: 'Holds the burning gas above the piston.', facts: [['Thickness', '1.3 mm']] },
  { id: 'g-ring2', name: 'Second compression ring', kind: 'Crank train', on: 'g-piston', by: ['g-piston', 'g-ring1'], build: ring(0.0135, 0.0013, 2.6, 'steel'), out: U, ex: [0, 0.014, 0], small: true, wear: 'rings', text: 'Catches what leaks past the first and scrapes oil down.', facts: [['Thickness', '1.3 mm']] },
  { id: 'g-ring3', name: 'Oil control ring', kind: 'Crank train', on: 'g-piston', by: ['g-piston', 'g-ring1', 'g-ring2'], build: oilRing, out: U, ex: [0, 0.010, 0], small: true, wear: 'rings', text: 'Wipes surplus oil off the cylinder wall. When it wears, the exhaust turns blue.', facts: [['Type', 'Three-piece']] },
  { id: 'g-pin', name: 'Gudgeon pin', kind: 'Crank train', on: 'g-piston', by: ['g-piston'], need: ['g-rod'], build: pin, out: X, ex: [0.060, 0, 0], small: true, text: 'Joins the piston to the rod and lets it swing.', facts: [['Diameter', '15 mm']] },
  { id: 'g-rod', name: 'Connecting rod', kind: 'Crank train', on: 'g-piston', by: ['g-pin', 'g-piston'], build: rod, out: [0, -1, 0], ex: [0, -0.020, 0], lay: [0, Z, Z], text: 'Forged aluminium, running straight on the steel crankpin with no bearing shells. Cheap and light, but unforgiving if the oil runs low.', facts: [['Length', '84 mm between centres']] },
  { id: 'g-crank', name: 'Crankshaft', kind: 'Crank train', on: 'g-case', by: ['g-cover2', 'g-rodcap', 'g-piston', 'g-cam', 'g-gov', 'g-fly', 'g-rotor'], need: ['g-bearL', 'g-float'], build: crank, out: X, ex: [0, 0, 0], lay: [0, 0, 0], text: 'One end is tapered for the flywheel, the other for the rotor. Everything on this machine that turns is either on this shaft or driven by it.', facts: [['Throw', '27 mm'], ['Crankpin', '30 mm']] },
  { id: 'g-bearL', name: 'Main bearing, starter side', kind: 'Crank train', on: 'g-case', by: ['g-crank'], build: bearing(-0.0510), out: X, ex: [-0.012, 0, 0], lay: [0, 0, Z], small: true, wear: 'bearings', text: 'Carries the flywheel end of the crankshaft and takes the tug of the starter cord.', facts: [['Size', '25 × 52 × 11 mm']] },
  { id: 'g-float', name: 'Low-oil switch', kind: 'Sensor', on: 'g-case', by: ['g-crank'], build: float, at: { p: [-0.018, -0.0745, 0.0320] }, out: X, ex: [0, 0, 0], small: true, text: 'A magnet in a float. When the oil drops too far it closes a switch and shorts out the ignition, so the engine stops before it can hurt itself. Many people unplug it, and pay for it later.', facts: [['Trips below', '0.22 litres']] },
];
