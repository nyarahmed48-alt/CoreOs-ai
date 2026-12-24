// The single-cylinder teaching engine, part by part. Units are metres, origin on the crankshaft centre,
// crank axis along z with the timing drive at the front (+z), cylinder upwards. Dimensions come from the
// same SPEC the physics uses, so what you see is what is simulated.
import * as THREE from 'three';
import { Builder, PI, V, box, rbox, cyl, torus, turned, ext, poly, hole, pipe, ball, roundRect } from '../core/geo.js';
import { SPEC, camLift, camSlope } from './physics.js';
import { skin } from './skin.js';
import { M4, inward, drilledBox, patchSurface, sleeve, duct, inset, gear, loopPath } from './shapes.js';
import { canvasTexture } from '../core/textures.js';

export const CROWN = 0.032, DECK = SPEC.stroke / 2 + SPEC.rod + CROWN + SPEC.squish, D = DECK + SPEC.gasket;
export const RDOMEY = () => YC;
const RB = SPEC.bore / 2, T = SPEC.valve.tilt, VX = SPEC.valve.x, S = Math.sin(T), C = Math.cos(T);
const RDOME = SPEC.dome, YC = D - Math.sqrt(RDOME * RDOME - RB * RB); // centre of the chamber roof
export const VY = YC + Math.sqrt(RDOME * RDOME - VX * VX);
const CAMD = 0.098 + SPEC.cam.base;
export const CAM = { x: VX + S * CAMD, y: VY + C * CAMD };
export const CHAINZ = 0.088, PITCH = 0.007, R19 = PITCH / 2 / Math.sin(PI / 19), R38 = PITCH / 2 / Math.sin(PI / 38);
export const PUMP = { x: -0.125, y: 0.10, r: 0.030 }, PULLEY = 0.040, BELTZ = 0.122;
export const PLUG = { p: [0, D + 0.0125, -0.022], d: [0, 0.5, -0.866] };
export const chainLoop = loopPath([[0, 0, R19], [-CAM.x, CAM.y, R38], [CAM.x, CAM.y, R38]]);
export const beltLoop = loopPath([[0, 0, PULLEY], [PUMP.x, PUMP.y, PUMP.r]]);

export const sh = (n) => skin('shell', n), fx = (n) => skin('fixed', n), mv = (n) => skin('move', n), ht = (n) => skin('hot', n);
const Z = PI / 2;
export const mirrorY = (pts) => [...pts, ...pts.slice().reverse().map(([x, y]) => [-x, y])];
export const arcPts = (r, a0, a1, n, cx = 0, cy = 0) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
export const B = (fn) => { const b = new Builder(), g = new THREE.Group(); fn(b, g); b.build(g); return g; };
export const tilt = (s) => M4(s * VX, VY, 0, 0, 0, -s * T);                           // valve frame, y along the stem
export const onTilt = (s, m) => tilt(s).multiply(m);

// ---- fixed castings ----
const block = () => B((b) => {
  const I = sh('castIron');
  drilledBox(b, I, [-0.068, 0.068], [0.092, DECK], [-0.070, 0.070], {
    py: [[0, 0, 0.0474], ...[-1, 1].flatMap((x) => [-1, 1].map((z) => [x * 0.056, z * 0.056, 0.0054])), [0, 0.0615, 0.004], [0, -0.0615, 0.004]], ny: [[0, 0, 0.0474]],
  });
  b.add(turned([[0.0475, DECK], [0.0475, 0.209], [0.0585, 0.205], [0.0585, 0.123], [0.0475, 0.118], [0.0475, 0.092]], 48), I); // cylinder hole and water jacket
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.add(inward(sleeve(0, 0.0054, DECK - 0.055, DECK, 12)), I, x * 0.056, 0, z * 0.056);
  // Crankcase upper half: two side walls and two bearing bulkheads
  const wall = [[0.084, 0], [0.095, 0], [0.095, 0.055], [0.068, 0.0921], [0.0475, 0.0921], ...arcPts(0.084, 0.969, 0, 14)];
  for (const s of [-1, 1]) b.add(ext(poly(wall.map(([x, y]) => [x * s, y])), 0.088, 0), I);
  const head = [...[[0.095, 0], [0.095, 0.055], [0.068, 0.0921], [-0.068, 0.0921], [-0.095, 0.055], [-0.095, 0]], ...arcPts(0.0286, PI, 0, 18)];
  for (const s of [-1, 1]) b.add(ext(poly(head), 0.026, 0), I, 0, 0, s * 0.057);
  // Ribs, core plugs, name boss
  for (const s of [-1, 1]) {
    for (const z of [-0.045, 0, 0.045]) b.add(rbox(0.010, 0.10, 0.009, 0.003), I, s * 0.071, 0.165, z);
    b.add(rbox(0.010, 0.010, 0.13, 0.003), I, s * 0.071, 0.212, 0);
    b.add(turned([[0, 0], [0.016, 0], [0.016, 0.003], [0.013, 0.0035], [0.012, 0.001], [0, 0.0008]], 26), sh('steel'), s * 0.0682, 0.165, 0.0225, 0, 0, -s * Z);
    b.add(rbox(0.030, 0.022, 0.034, 0.004), I, s * 0.107, 0.022, 0.045); b.add(rbox(0.030, 0.022, 0.034, 0.004), I, s * 0.107, 0.022, -0.045); // engine mounts
  }
  // Bracket that carries the water pump, and its passage into the jacket
  b.add(ext(poly([[-0.064, 0.13], [-0.064, 0.062], [-0.11, 0.048], [-0.150, 0.052], [-0.176, 0.092], [-0.170, 0.115], [-0.142, 0.152], [-0.108, 0.150]]), 0.014, 0.0015), I, 0, 0, 0.062);
  b.add(cyl(0.011, 0.05, 18), I, -0.090, 0.14, 0.045, 0, 0, Z);
  // Rear plate for the starter motor
  b.add(ext(poly([[0.05, 0.088], [0.05, 0.04], [0.06, 0.0], [0.088, -0.050], [0.086, -0.115], [0.120, -0.132], [0.154, -0.110], [0.156, -0.060], [0.12, 0.01], [0.092, 0.055]], [hole(0.120, -0.084, 0.0165)]), 0.007, 0.001), I, 0, 0, -0.0735);
});
const bedplate = () => B((b) => {
  const I = sh('castIron');
  for (const s of [-1, 1]) {
    b.add(ext(poly([...[[-0.095, 0], [-0.095, -0.045], [0.095, -0.045], [0.095, 0]], ...arcPts(0.0286, 0, -PI, 18)]), 0.026, 0), I, 0, 0, s * 0.057);
    b.add(box(0.011, 0.045, 0.088), I, s * 0.0895, -0.0225, 0); b.add(box(0.014, 0.010, 0.136), I, s * 0.102, -0.040, 0);
  }
  b.add(pipe([[0.035, -0.03, 0.044], [0.034, -0.05, 0.036], [0.022, -0.085, 0.018], [0.018, -0.108, 0.010]], 0.005, 12), fx('steel')); // oil pickup
  b.add(turned([[0, -0.006], [0.017, -0.006], [0.019, 0], [0.012, 0.006], [0, 0.008]], 24), fx('brass'), 0.018, -0.114, 0.010);
});
const liner = () => B((b) => {
  b.add(turned([[RB, 0.094], [RB + 0.0012, 0.092], [0.0472, 0.092], [0.0472, DECK], [RB + 0.0005, DECK]], 56), sh('castIron'));
  b.add(turned([[RB, DECK - 0.0006], [RB, 0.094]], 56), sh('honed'));
  for (const y of [0.114, 0.1165]) b.add(torus(0.0472, 0.0011, 48, 8), fx('rubber'), 0, y, 0, Z);
});
const gasket = () => B((b) => {
  const s = roundRect(0.136, 0.140, 0.006); s.holes.push(hole(0, 0, RB + 0.0008)); for (const x of [-1, 1]) for (const z of [-1, 1]) s.holes.push(hole(x * 0.056, z * 0.056, 0.006));
  b.add(ext(s, 0.0012, 0, 40), fx('copper'), 0, DECK + 0.0006, 0, Z);
  b.add(torus(RB + 0.0012, 0.0007, 56, 8), fx('steel'), 0, DECK + 0.0006, 0, Z);
});
const headPart = () => B((b) => {
  const A = sh('castAlu'), floor = D + 0.058, py = D + 0.034;
  drilledBox(b, A, [-0.068, 0.068], [D, floor], [-0.070, 0.070], { ny: [[0, 0, RB], ...[-1, 1].flatMap((x) => [-1, 1].map((z) => [x * 0.056, z * 0.056, 0.0054]))], nx: [[0, py, 0.0145]], px: [[0, py, 0.0125]], nz: [[0, D + 0.040, 0.0115]] });
  // Chamber roof, open at the two valve seats
  const vI = V(-VX, VY, 0), vE = V(VX, VY, 0), pl = V(...PLUG.p);
  b.add(patchSurface((u, v, p) => { const r = RB * v, a = u * PI * 2; p.set(r * Math.cos(a), YC + Math.sqrt(RDOME * RDOME - r * r), r * Math.sin(a)); }, 110, 40, (p) => p.distanceTo(vI) < 0.0158 || p.distanceTo(vE) < 0.0134 || p.distanceTo(pl) < 0.007), A);
  for (const [s, rv, rp] of [[-1, SPEC.valve.rI, 0.0145], [1, SPEC.valve.rE, 0.0125]]) {
    b.addM(turned([[rp, 0.0052], [rp, 0.0032], [rv - 0.0006, 0.0004], [rv + 0.0012, -0.0004], [rv + 0.0016, 0.0052], [rp, 0.0052]], 40), sh('steel'), tilt(s)); // seat insert
    const at = (d) => [s * (VX + S * d), VY + C * d, 0], c = new THREE.CatmullRomCurve3([at(0.003), at(0.010), at(0.019), [s * 0.040, py - 0.0005, 0], [s * 0.054, py, 0], [s * 0.0681, py, 0]].map((p) => V(...p)), false, 'centripetal');
    b.add(inward(new THREE.TubeGeometry(c, 44, rp, 28)), A);
    b.addM(turned([[0.0031, 0.024], [0.0050, 0.026], [0.0056, 0.034], [0.0056, 0.057], [0.0031, 0.057], [0.0031, 0.024]], 18), fx('brass'), tilt(s));  // valve guide
    b.addM(sleeve(0.0032, 0.0115, 0.0485, 0.0515, 24), fx('steel'), tilt(s));                                                                          // spring seat
    b.addM(sleeve(0.0172, 0.0208, 0.080, 0.096, 32), A, tilt(s));                                                                                       // bucket guide
    for (const z of [-1, 1]) b.addM(rbox(0.012, 0.030, 0.016, 0.002), A, onTilt(s, M4(0, 0.076, z * 0.026)));
  }
  // Spark plug hole
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), V(...PLUG.d)), pm = new THREE.Matrix4().compose(V(...PLUG.p), q, V(1, 1, 1));
  b.addM(turned([[0.0112, 0.060], [0.0112, 0.019], [0.0070, 0.019], [0.0070, -0.004]], 22), A, pm);
  // Coolant passages
  for (const [x, y, w, h] of [[0, D + 0.036, 0.018, 0.026], [-0.054, D + 0.0105, 0.012, 0.011], [0.054, D + 0.0105, 0.012, 0.011]]) b.add(inward(rbox(w, h, 0.056, 0.003)), A, x, y, 0.024);
  // Cam box: floor flange, walls, bearing towers
  for (const s of [-1, 1]) {
    b.add(rbox(0.018, 0.007, 0.140, 0.002), A, s * 0.077, D + 0.058, 0); b.add(rbox(0.006, 0.026, 0.140, 0.002), A, s * 0.083, D + 0.071, 0);
    b.add(rbox(0.160, 0.026, 0.005, 0.002), A, 0, D + 0.071, s * 0.0673);
    for (const z of [-0.045, 0.045]) b.add(rbox(0.018, 0.008, 0.018, 0.003), A, s * 0.092, D + 0.080, z);
    const y0 = D + 0.057, t = [[-0.079, y0], [0.079, y0], [0.079, CAM.y], ...arcPts(0.0131, 0, -PI, 14, CAM.x, CAM.y), [0.030, CAM.y], [0.018, CAM.y - 0.03], [-0.018, CAM.y - 0.03], [-0.030, CAM.y], ...arcPts(0.0131, 0, -PI, 14, -CAM.x, CAM.y), [-0.079, CAM.y]];
    b.add(ext(poly(t), 0.013, 0), A, 0, 0, s * 0.040);
    for (const x of [-1, 1]) { b.add(rbox(0.010, 0.05, 0.007, 0.002), A, s * 0.0705, D + 0.028, x * 0.052); }
    b.add(rbox(0.140, 0.006, 0.004, 0.0015), A, 0, D + 0.020, s * 0.071);
  }
  for (const [s, w] of [[-1, 0.0195], [1, 0.0175]]) { const f = roundRect(0.078, 0.042, 0.012); f.holes.push(hole(0, 0, s < 0 ? 0.0145 : 0.0125)); b.add(ext(f, 0.005, 0, 24), A, s * 0.0705, py, 0, 0, Z); }
  b.add(sleeve(0.0085, 0.0125, 0, 0.018, 24), A, -0.068, D + 0.024, -0.050, 0, 0, Z); // water outlet
});
const rockerCover = () => B((b) => {
  const G = sh('graphite'), y = D + 0.0842, o = [[0.086, 0], [0.086, 0.050], [0.080, 0.066], [0.066, 0.075], [-0.066, 0.075], [-0.080, 0.066], [-0.086, 0.050], [-0.086, 0]], n = [[-0.082, 0], [-0.082, 0.049], [-0.077, 0.063], [-0.065, 0.071], [0.065, 0.071], [0.077, 0.063], [0.082, 0.049], [0.082, 0]];
  b.add(ext(poly([...o, ...n]), 0.139, 0), G, 0, y, 0);
  const end = (holes) => poly(o, holes);
  b.add(ext(end([-1, 1].map((s) => hole(s * CAM.x, CAM.y - y, 0.0150))), 0.004, 0, 24), G, 0, y, 0.0675); b.add(ext(end([]), 0.004, 0), G, 0, y, -0.0675);
  for (const s of [-1, 1]) { for (const z of [-0.045, 0.045]) b.add(rbox(0.018, 0.007, 0.018, 0.003), G, s * 0.092, y + 0.0035, z); for (let k = -3; k <= 3; k++) b.add(rbox(0.004, 0.005, 0.10, 0.0015), sh('machined'), k * 0.011 + s * 0.0, y + 0.0765, -0.004); }
  b.add(cyl(0.019, 0.010, 28), sh('graphite'), 0.054, y + 0.078, 0.036); b.add(turned([[0, 0.012], [0.017, 0.012], [0.018, 0.010], [0.018, 0], [0, 0]], 28), sh('plasticAmber'), 0.054, y + 0.083, 0.036); // oil filler
  b.add(rbox(0.022, 0.006, 0.006, 0.002), sh('plasticAmber'), 0.054, y + 0.097, 0.036);
});
export const COVER = [[-0.068, -0.055], [0.068, -0.055], [0.069, 0.06], [0.082, 0.16], [0.108, 0.29], [0.108, D + 0.150], [0.088, D + 0.176], [-0.088, D + 0.176], [-0.108, D + 0.150], [-0.108, 0.29], [-0.082, 0.16], [-0.069, 0.06]];
export const COVERBOLTS = [[-0.058, -0.045], [0.058, -0.045], [-0.066, 0.13], [0.066, 0.13], [-0.094, 0.34], [0.094, 0.34]];
const timingCover = () => B((b) => {
  const A = sh('castAlu'), rim = poly(COVER); rim.holes.push(new THREE.Path(inset(COVER, 0.006).reverse().map(([x, y]) => new THREE.Vector2(x, y))));
  b.add(ext(rim, 0.035, 0), A, 0, 0, 0.0876);
  b.add(ext(poly(COVER, [hole(0, 0, 0.017)]), 0.005, 0.001), A, 0, 0, 0.1066);
  b.add(sleeve(0.0155, 0.021, 0, 0.004, 32), sh('rubber'), 0, 0, 0.1085, Z);
  for (const [x, y] of COVERBOLTS) b.add(cyl(0.0085, 0.037, 18), A, x, y, 0.0896, Z);
  for (const s of [-1, 1]) { b.add(torus(R38 + 0.005, 0.0022, 44, 6), A, s * CAM.x, CAM.y, 0.1088); b.beam([s * 0.018, 0.03, 0.1085], [s * 0.046, 0.27, 0.1085], 0.005, 0.005, A); }
  b.add(rbox(0.030, 0.012, 0.003, 0.001), sh('machined'), 0, 0.20, 0.1093);
});
const sump = () => B((b) => {
  const G = sh('graphite'), o = roundRect(0.190, 0.140, 0.012), fl = roundRect(0.218, 0.140, 0.006); o.holes.push(new THREE.Path(roundRect(0.180, 0.130, 0.009).getPoints(8).reverse())); fl.holes.push(new THREE.Path(roundRect(0.180, 0.130, 0.009).getPoints(8).reverse()));
  b.add(ext(o, 0.082, 0), G, 0, -0.090, 0, Z); b.add(ext(roundRect(0.190, 0.140, 0.012), 0.005, 0.001), G, 0, -0.1325, 0, Z); b.add(ext(fl, 0.005, 0), G, 0, -0.0478, 0, Z);
  for (let k = -2; k <= 2; k++) b.add(rbox(0.004, 0.006, 0.12, 0.0015), G, k * 0.032, -0.137, 0);
  for (const s of [-1, 1]) for (const z of [-0.04, 0, 0.04]) b.add(rbox(0.004, 0.070, 0.006, 0.0015), G, s * 0.0965, -0.092, z);
  b.add(cyl(0.013, 0.010, 20), G, 0.098, -0.118, 0.022, 0, 0, Z);
});
// ---- valve gear (built in the valve frame, y along the stem) ----
export const valve = (r, mat) => () => B((b) => b.add(turned([[0, -0.0004], [r - 0.001, -0.0004], [r, 0.0002], [r, 0.0012], [r - 0.0026, 0.0036], [r * 0.52, 0.0065], [0.0052, 0.0120], [0.0032, 0.0200], [0.0030, 0.0250], [0.0030, 0.0840], [0.0026, 0.0850], [0.0026, 0.0865], [0.0030, 0.0875], [0.0030, 0.0945], [0.0024, 0.0950], [0, 0.0950]], 36), mv(mat)));
export const SPRING = { y0: 0.0516, y1: 0.0862 };
export const spring = () => {
  const g = new THREE.Group(), H = SPRING.y1 - SPRING.y0, pts = [], n = 6.2;
  for (let i = 0; i <= 150; i++) { const t = i / 150, a = t * n * PI * 2, y = 0.0014 + (H - 0.0028) * THREE.MathUtils.clamp((t - 0.09) / 0.82, 0, 1); pts.push(V(Math.cos(a) * 0.0096, y, Math.sin(a) * 0.0096)); }
  const coil = B((b) => b.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 190, 0.0014, 7), mv('blackOxide'))); coil.position.y = SPRING.y0;
  const top = B((b) => { b.add(turned([[0.0036, 0.0862], [0.0118, 0.0862], [0.0118, 0.0880], [0.0075, 0.0900], [0.0042, 0.0905], [0.0036, 0.0862]], 28), mv('steel')); b.add(sleeve(0.0029, 0.0040, 0.0864, 0.0915, 18), mv('brass')); });
  g.add(coil, top); g.userData.coil = coil; g.userData.top = top; return g;
};
export const bucket = () => B((b) => b.add(turned([[0.0155, 0.0795], [0.0168, 0.0795], [0.0168, 0.0972], [0.0162, 0.0980], [0, 0.0980], [0, 0.0952], [0.0155, 0.0945], [0.0155, 0.0795]].map(([r, y]) => [r, y]), 36), mv('machined')));
export function camProfile() { // envelope of a flat follower, so the drawn lobe really does push the bucket by the simulated lift
  const p = []; for (let i = 0; i < 180; i++) { const a = (i / 180) * PI * 2, u = a > PI ? a - PI * 2 : a, h = SPEC.cam.base + camLift(u), k = camSlope(u); p.push([h * Math.sin(a) + k * Math.cos(a), h * Math.cos(a) - k * Math.sin(a)]); }
  return p.reverse();
}
const cam = () => B((b) => { // nose points along +y
  const M = mv('machined');
  b.add(ext(poly(camProfile()), 0.015, 0), M); b.add(cyl(0.0100, 0.112, 26), mv('steel'), 0, 0, 0, Z);
  for (const z of [-0.040, 0.040]) b.add(cyl(0.0126, 0.017, 32), M, 0, 0, z, Z);
  b.add(cyl(0.0105, 0.030, 26), M, 0, 0, 0.0665, Z); b.add(cyl(0.0165, 0.003, 28), M, 0, 0, 0.0520, Z);
  b.add(box(0.003, 0.003, 0.012), mv('blackOxide'), 0, 0.0105, 0.078);
});
const camLadder = () => B((b) => {
  const A = sh('castAlu');
  for (const z of [-0.040, 0.040]) { const t = [[0.079, CAM.y], [0.076, CAM.y + 0.014], [-0.076, CAM.y + 0.014], [-0.079, CAM.y], ...arcPts(0.0131, PI, 0, 14, -CAM.x, CAM.y), ...arcPts(0.0131, PI, 0, 14, CAM.x, CAM.y)]; b.add(ext(poly(t), 0.013, 0), A, 0, 0, z); }
  b.add(rbox(0.030, 0.008, 0.080, 0.002), A, 0, CAM.y + 0.009, 0);
});
export const mark = (b, x, y, z) => b.add(cyl(0.0021, 0.0004, 12), mv('white'), x, y, z, Z);
export const camSprocket = () => B((b) => {
  const holes = Array.from({ length: 6 }, (_, i) => hole(Math.sin((i / 6) * PI * 2) * 0.025, Math.cos((i / 6) * PI * 2) * 0.025, 0.0068));
  b.add(gear(38, R38 + 0.0018, R38 - 0.0022, 0.0052, 0.0038, holes), mv('steel'), 0, 0, CHAINZ); b.add(sleeve(0.0052, 0.015, -0.0035, 0.0035, 28), mv('machined'), 0, 0, CHAINZ, Z); mark(b, 0, 0.036, CHAINZ + 0.0021);
});
// ---- crank train ----
const crank = () => B((b) => {
  const M = mv('machined'), F = mv('blackOxide'), r = SPEC.stroke / 2;
  const web = new THREE.Shape(); web.moveTo(0.029, r).absarc(0, r, 0.029, 0, PI, false).lineTo(-0.036, 0.004).absarc(0, 0, 0.072, PI * 1.12, PI * 1.88, false).lineTo(0.036, 0.004).closePath();
  for (const s of [-1, 1]) { b.add(ext(web, 0.0185, 0.002, 24), F, 0, 0, s * 0.0250); b.add(cyl(0.0246, 0.036, 40), M, 0, 0, s * 0.0525, Z); }
  b.add(cyl(0.0222, 0.034, 40), M, 0, r, 0, Z); b.add(cyl(0.0024, 0.0004, 12), F, 0, r + 0.0222, 0);
  b.add(cyl(0.0145, 0.044, 32), M, 0, 0, 0.0905, Z); b.add(box(0.004, 0.004, 0.02), F, 0, 0.0145, 0.108);
  b.add(gear(22, 0.0232, 0.0205, 0.013, 0.0045), mv('steel'), 0, 0, 0.0800); b.add(gear(19, R19 + 0.0018, R19 - 0.0022, 0.013, 0.0038), mv('steel'), 0, 0, CHAINZ); mark(b, 0, 0.0165, CHAINZ + 0.0021);
  b.add(cyl(0.036, 0.012, 40), M, 0, 0, -0.0765, Z);
});
const mains = () => B((b) => { for (const s of [-1, 1]) { b.add(sleeve(0.0248, 0.0285, -0.011, 0.011, 40), fx('copper'), 0, 0, s * 0.057, Z); b.add(box(0.0580, 0.0004, 0.0222), fx('blackOxide'), 0, 0, s * 0.057).add(cyl(0.0002, 0.0002, 6), fx('copper'), 0, 0, 0); } });
export const ringSector = (r0, r1, a0, a1) => { const s = new THREE.Shape(); s.absarc(0, 0, r1, a0, a1, false); s.absarc(0, 0, r0, a1, a0, true); s.closePath(); return s; };
export const rod = () => B((b) => { // origin at the small end
  const F = mv('steel'), L = SPEC.rod;
  b.add(sleeve(0.0112, 0.0172, -0.0125, 0.0125, 32), F, 0, 0, 0, Z); b.add(sleeve(0.0106, 0.0113, -0.0125, 0.0125, 28), mv('brass'), 0, 0, 0, Z);
  b.add(ext(poly([[-0.0085, -0.014], [-0.0120, -L + 0.031], [0.0120, -L + 0.031], [0.0085, -0.014]]), 0.006, 0), F);
  for (const s of [-1, 1]) b.add(ext(poly([[0.0065, -0.013], [0.0045 + 0.0035, -L + 0.030], [0.0145, -L + 0.028], [0.0105, -0.013]].map(([x, y]) => [x * s, y]).slice()[s < 0 ? 'reverse' : 'slice']()), 0.017, 0.001), F);
  b.add(ext(ringSector(0.0248, 0.0325, 0, PI), 0.024, 0, 24), F, 0, -L, 0);
  for (const s of [-1, 1]) b.add(rbox(0.012, 0.020, 0.0235, 0.002), F, s * 0.0318, -L + 0.0101, 0);
});
export const rodCap = () => B((b) => { const F = mv('steel'), L = SPEC.rod; b.add(ext(ringSector(0.0248, 0.0325, PI, PI * 2), 0.024, 0, 24), F, 0, -L, 0); for (const s of [-1, 1]) b.add(rbox(0.012, 0.018, 0.0235, 0.002), F, s * 0.0318, -L - 0.0091, 0); });
export const shells = () => B((b) => b.add(sleeve(0.0224, 0.0247, -0.0115, 0.0115, 40), mv('copper'), 0, -SPEC.rod, 0, Z));
export const piston = () => B((b) => {
  const A = mv('castAlu'), P = mv('machined'), R = 0.0417, g = 0.0384, pin = V(0, 0, 0), side = (p) => Math.hypot(p.x, p.y) < 0.0113;
  b.add(turned([[R, 0.0090], [R, 0.0122], [g, 0.0122], [g, 0.0150], [R, 0.0150], [R, 0.0186], [g, 0.0186], [g, 0.0204], [R, 0.0204], [R, 0.0242], [g, 0.0242], [g, 0.0260], [R, 0.0260], [R - 0.0003, 0.0312], [R - 0.0011, CROWN]], 56), P);
  b.add(turned([[R - 0.0011, CROWN], [0.030, CROWN], [0.028, CROWN - 0.0016], [0, CROWN - 0.0016]], 56), A);
  b.add(patchSurface((u, v, p) => { const a = u * PI * 2; p.set(R * Math.sin(a), -0.030 + v * 0.039, R * Math.cos(a)); }, 120, 24, side), P);
  b.add(inward(patchSurface((u, v, p) => { const a = u * PI * 2; p.set(0.0365 * Math.sin(a), -0.030 + v * 0.046, 0.0365 * Math.cos(a)); }, 120, 28, side)), A);
  b.add(turned([[0.0365, -0.030], [R, -0.030]], 56), P); b.add(turned([[0, 0.016], [0.0365, 0.016]].map(([r, y]) => [r, y]), 48), A);
  for (const s of [-1, 1]) b.add(sleeve(0.0106, 0.0158, -0.0118, 0.0118, 28), A, 0, 0, s * 0.0268, Z);
});
export const pin = () => B((b) => b.add(sleeve(0.0062, 0.0105, -0.0395, 0.0395, 28), mv('chrome'), 0, 0, 0, Z));
export const ring = (y, h, gapAt, mat) => () => B((b) => b.add(ext(ringSector(0.0386, 0.0420, gapAt + 0.02, gapAt + PI * 2 - 0.02), h, 0, 56), mv(mat), 0, y, 0, Z));
export const oilRing = () => B((b) => { for (const y of [0.0127, 0.0145]) b.add(ext(ringSector(0.0386, 0.0420, 0.02, PI * 2 - 0.02), 0.0006, 0, 56), mv('chrome'), 0, y, 0, Z); b.add(new THREE.TorusGeometry(0.0398, 0.0006, 6, 60, PI * 2 - 0.06), mv('steel'), 0, 0.0136, 0, Z); });
export const flywheel = () => B((b) => {
  const I = mv('castIron'), M = mv('machined'), holes = Array.from({ length: 5 }, (_, i) => hole(Math.sin((i / 5) * PI * 2) * 0.024, Math.cos((i / 5) * PI * 2) * 0.024, 0.0046));
  const p = []; const N = 104; for (let i = 0; i < N; i++) for (const [f, r] of [[0, 0.1305], [0.24, 0.1305], [0.4, 0.1352], [0.6, 0.1352], [0.76, 0.1305]]) { const a = ((i + f) / N) * PI * 2; p.push([Math.cos(a) * r, Math.sin(a) * r]); }
  b.add(ext(poly(p, [hole(0, 0, 0.1260)]), 0.010, 0), mv('steel'), 0, 0, -0.0895);
  b.add(turned([[0.036, -0.036], [0.040, -0.030], [0.098, -0.030], [0.102, -0.036], [0.124, -0.036], [0.126, -0.034], [0.126, -0.002], [0.124, 0], [0.102, 0], [0.098, -0.006], [0.040, -0.006], [0.036, 0]].reverse().map(([r, z]) => [r, -z - 0.036]), 72), I, 0, 0, -0.0835 - 0.036 + 0.0, -Z, 0, 0);
  b.add(ext((() => { const s = new THREE.Shape(); s.absarc(0, 0, 0.0365, 0, PI * 2, false); s.holes.push(hole(0, 0, 0.009), ...holes); return s; })(), 0.016, 0, 32), M, 0, 0, -0.0915);
  b.add(sleeve(0.103, 0.1235, -0.0004, 0.0004, 72), M, 0, 0, -0.1197, Z);
  b.add(box(0.0022, 0.016, 0.0006), mv('white'), 0, 0.114, -0.1203); b.add(box(0.0022, 0.0006, 0.018), mv('white'), 0, 0.1262, -0.108);
});
// ---- front drive ----
const LINK = () => { const b = new Builder(), F = mv('steel'), s = ext(roundRect(PITCH * 0.98 + 0.0050, 0.0050, 0.00249), 0.0008, 0, 4); for (const z of [-1, 1]) b.add(s.clone(), F, 0, 0, z * 0.0027); b.add(cyl(0.0020, 0.0052, 8), mv('blackOxide'), PITCH / 2, 0, 0, Z); return b.build(); };
export const LINKS = Math.round(chainLoop.length / PITCH);
export const chain = () => { const g = new THREE.Group(), proto = LINK(); g.userData.links = proto.children.map((m) => { const i = new THREE.InstancedMesh(m.geometry, m.material, LINKS); i.castShadow = true; i.receiveShadow = true; i.frustumCulled = false; g.add(i); return i; }); return g; };
export const strip = (a, b0, bow, mat) => { const [ax, ay] = a, [bx, by] = b0, n = 16, L = Math.hypot(bx - ax, by - ay), nx = -(by - ay) / L, ny = (bx - ax) / L, up = [], lo = []; for (let i = 0; i <= n; i++) { const t = i / n, h = bow * 4 * t * (1 - t); up.push([ax + (bx - ax) * t + nx * h, ay + (by - ay) * t + ny * h]); lo.push([up[i][0] + nx * 0.007, up[i][1] + ny * 0.007]); } const p = [...up, ...lo.reverse()]; return [ext(poly(THREE.ShapeUtils.area(p.map(([x, y]) => new THREE.Vector2(x, y))) > 0 ? p : p.reverse()), 0.010, 0.001), mat]; };
const side = (s, t) => { const x0 = s * (R19 + 0.0065), x1 = s * (CAM.x + R38 + 0.004), y0 = -0.004, y1 = CAM.y - 0.01; return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]; };
export const GUIDEBOLTS = [side(1, 0.42), side(1, 0.66)].map(([x, y]) => [Math.min(x, 0.060) - 0.024, y]), TENSBOLTS = [[-0.046, 0.150], [-0.030, 0.185]];
export const guide = () => B((b) => { b.add(...strip(side(1, 0.72), side(1, 0.22), 0.0, fx('plastic')), 0.002, 0, CHAINZ); for (const [x, y] of GUIDEBOLTS) { b.beam([x, y, 0.078], [x + 0.030, y, 0.084], 0.012, 0.006, fx('steel')); b.add(cyl(0.008, 0.012, 18), fx('steel'), x, y, 0.076, Z); } });
export const tensioner = () => B((b) => {
  b.add(...strip(side(-1, 0.22), side(-1, 0.74), 0.0, fx('plasticAmber')), -0.002, 0, CHAINZ);
  b.add(rbox(0.040, 0.054, 0.012, 0.003), fx('castAlu'), -0.038, 0.1675, 0.0762); b.rod([-0.046, 0.1675, 0.083], [-0.069, 0.171, 0.087], 0.0055, fx('machined')); b.add(cyl(0.009, 0.014, 20), fx('castAlu'), -0.045, 0.1675, 0.084, 0, 0, Z);
});
export const pulley = () => B((b) => {
  b.add(turned([[0.0147, -0.010], [0.038, -0.010], [0.0415, -0.009], [0.0415, -0.0075], [0.0392, -0.0065], [0.0392, 0.0065], [0.0415, 0.0075], [0.0415, 0.009], [0.038, 0.010], [0.034, 0.010], [0.032, 0.004], [0.020, 0.004], [0.018, 0.011], [0.0065, 0.011]], 48), mv('blackOxide'), 0, 0, BELTZ, Z);
  b.add(cyl(0.0145, 0.004, 28), mv('blackOxide'), 0, 0, BELTZ - 0.008, Z); b.add(box(0.0018, 0.0006, 0.016), mv('white'), 0, 0.0416, BELTZ);
});
let beltMap = null;
export const belt = (beltLoop0 = beltLoop) => {
  const n = 160, w = 0.0125, t = 0.0034, pos = [], nor = [], uv = [], idx = [], ring4 = [[0, -w / 2], [0, w / 2], [t, w / 2], [t, -w / 2]];
  for (let i = 0; i <= n; i++) { const [x, y, a] = beltLoop0.at((i / n) * beltLoop0.length * 0.999999), nx = Math.cos(a), ny = Math.sin(a); for (let f = 0; f < 4; f++) for (const k of [f, (f + 1) % 4]) { const [r, z] = ring4[k], N = [[-1, 0], [0, 1], [1, 0], [0, -1]][f]; pos.push(x + nx * (r - 0.0006), y + ny * (r - 0.0006), BELTZ + z); nor.push(nx * N[0], ny * N[0], N[1]); uv.push((i / n) * 24, k / 3); } }
  for (let i = 0; i < n; i++) for (let f = 0; f < 4; f++) { const a = i * 8 + f * 2, c = a + 8; idx.push(a, a + 1, c, a + 1, c + 1, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  beltMap = canvasTexture(128, 16, (c, W, H) => { c.fillStyle = '#5a5c5d'; c.fillRect(0, 0, W, H); c.fillStyle = '#2b2c2d'; for (let i = 0; i < 4; i++) c.fillRect(i * 32, 0, 14, H); c.fillStyle = '#d8d6c8'; c.fillRect(0, 4, 5, 8); }); beltMap.wrapS = THREE.RepeatWrapping;
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: beltMap, roughness: 0.8, side: THREE.DoubleSide, name: 'belt' })); m.castShadow = m.receiveShadow = true;
  const o = new THREE.Group(); o.add(m); o.userData.map = beltMap; return o;
};
export const waterPump = (PUMP0 = PUMP) => {
  const g = B((b) => {
    const A = sh('castAlu'), { x, y } = PUMP0;
    b.add(turned([[0, 0.070], [0.032, 0.070], [0.032, 0.084], [0.026, 0.094], [0.013, 0.100], [0.013, 0.108], [0, 0.108]], 36), A, x, y, 0, Z);
    for (const [dx, dy] of PUMPBOLTS) { b.add(cyl(0.009, 0.010, 18), A, x + dx, y + dy, 0.0752, Z); b.beam([x + dx * 0.6, y + dy * 0.6, 0.075], [x + dx, y + dy, 0.075], 0.013, 0.009, A); }
    b.add(sleeve(0.0085, 0.0118, 0, 0.034, 24), A, x - 0.026, y - 0.004, 0.082, 0, 0, Z); b.add(torus(0.0118, 0.0014, 24, 8), A, x - 0.057, y - 0.004, 0.082, 0, Z);
  });
  const spin = B((b) => { b.add(turned([[0.004, -0.009], [0.028, -0.009], [0.0315, -0.008], [0.0315, -0.007], [0.0292, -0.006], [0.0292, 0.006], [0.0315, 0.007], [0.0315, 0.008], [0.028, 0.009], [0.025, 0.009], [0.024, 0.002], [0.010, 0.002], [0.009, 0.006], [0, 0.006]], 40), mv('blackOxide'), 0, 0, 0, Z); b.add(box(0.0018, 0.012, 0.0006), mv('white'), 0, 0.018, 0.0024); });
  spin.position.set(PUMP0.x, PUMP0.y, BELTZ); g.add(spin); g.userData.spin = spin; return g;
};
export const PUMPBOLTS = [[0, 0.041], [-0.0385, 0.016], [-0.008, -0.041]];
export const OILPUMP = { x: 0.040, y: -0.0240 }; export const OILBOLTS = [[0.022, 0.012], [0.018, -0.0145], [-0.012, -0.0185]].map(([x, y]) => [OILPUMP.x + x, OILPUMP.y + y]);
export const oilPump = () => {
  const { x, y } = OILPUMP, g = B((b) => { b.add(cyl(0.0205, 0.0070, 32), fx('castAlu'), x, y, 0.0737, Z); for (const [u, v] of OILBOLTS) { b.add(cyl(0.0068, 0.0070, 16), fx('castAlu'), u, v, 0.0737, Z); } });
  const spin = B((b) => { b.add(gear(25, 0.0258, 0.0231, 0.004, 0.0045, Array.from({ length: 5 }, (_, i) => hole(Math.sin(i * 1.2566) * 0.0145, Math.cos(i * 1.2566) * 0.0145, 0.004))), mv('steel')); b.add(cyl(0.005, 0.010, 16), mv('machined'), 0, 0, 0, Z); }); spin.position.set(x, y, 0.0800); g.add(spin); g.userData.spin = spin; return g;
};
// ---- outside ----
export const INJ = { p: [-0.100, D + 0.046, 0], a: 0.55 };
const intake = () => {
  const y = D + 0.034, g = B((b) => {
    const A = sh('castAlu'), f = roundRect(0.078, 0.042, 0.012); f.holes.push(hole(0, 0, 0.0145));
    b.add(ext(f, 0.007, 0, 24), A, -0.0768, y, 0, 0, Z);
    for (const q of duct([[-0.0733, y, 0], [-0.095, y + 0.001, 0], [-0.130, y + 0.008, 0], [-0.150, y + 0.011, 0], [-0.166, y + 0.012, 0]], 0.0185, 0.0145, 26)) b.add(q, A);
    b.add(cyl(0.0095, 0.020, 20), A, -0.100, y + 0.020, 0, 0, 0, INJ.a);
    b.add(turned([[0.0145, 0], [0.026, 0], [0.026, 0.006], [0.0225, 0.008], [0.0225, 0.036], [0.0245, 0.038], [0.0245, 0.050], [0.0185, 0.050], [0.0180, 0], [0.0145, 0]], 36), A, -0.164, y + 0.012, 0, 0, 0, Z);
    b.add(cyl(0.006, 0.056, 16), sh('steel'), -0.186, y + 0.012, 0, Z); b.add(cyl(0.016, 0.004, 24), sh('blackOxide'), -0.186, y + 0.012, 0.029, Z); b.add(rbox(0.030, 0.026, 0.014, 0.004), sh('plastic'), -0.186, y + 0.012, -0.032);
  });
  const flap = B((b) => b.add(cyl(0.0177, 0.0014, 32), mv('brass'), 0, 0, 0)); flap.position.set(-0.186, y + 0.012, 0); g.add(flap); g.userData.flap = flap; return g;
};
export const filter = () => B((b) => {
  const y = D + 0.046, x = -0.213;
  b.add(sleeve(0.0250, 0.0285, -0.004, 0.022, 32), fx('rubber'), x + 0.002, y, 0, 0, 0, Z); b.add(sleeve(0.0285, 0.0302, 0.002, 0.010, 32), fx('steel'), x + 0.002, y, 0, 0, 0, Z);
  const p = []; for (let i = 0; i < 48; i++) { const a = (i / 48) * PI * 2, r = i % 2 ? 0.050 : 0.044; p.push([Math.cos(a) * r, Math.sin(a) * r]); }
  b.add(ext(poly(p, [hole(0, 0, 0.034)]), 0.066, 0), fx('ash'), x - 0.056, y, 0, 0, Z); b.add(torus(0.0500, 0.0018, 40, 6), fx('galv'), x - 0.056, y, 0, 0, Z);
  b.add(turned([[0.0250, 0.020], [0.053, 0.020], [0.053, 0.026], [0.0250, 0.026]].concat([[0.0250, 0.020]]), 40), fx('rubber'), x, y, 0, 0, 0, Z); b.add(turned([[0, 0.088], [0.053, 0.088], [0.053, 0.096], [0.048, 0.100], [0, 0.100]], 40), fx('rubber'), x, y, 0, 0, 0, Z);
});
export const TAIL = [0.205, D + 0.46, -0.165];
const exhaust = () => B((b) => {
  const y = D + 0.034, H = ht('steel'), f = roundRect(0.074, 0.038, 0.012); f.holes.push(hole(0, 0, 0.0125));
  b.add(ext(f, 0.008, 0, 24), H, 0.0772, y, 0, 0, Z);
  for (const q of duct([[0.0733, y, 0], [0.095, y, 0], [0.130, y + 0.002, -0.010], [0.170, y + 0.008, -0.045], [0.198, y + 0.022, -0.110], [0.205, y + 0.060, -0.155], [0.205, y + 0.10, -0.165], [0.205, y + 0.15, -0.165]], 0.0160, 0.0125, 24, 60)) b.add(q, H);
  b.add(turned([[0.0125, 0.14], [0.030, 0.145], [0.036, 0.155], [0.036, 0.325], [0.030, 0.335], [0.0155, 0.34], [0.0155, 0.425], [0.0125, 0.425], [0.0125, 0.14]], 36), fx('steel'), 0.205, y, -0.165);
  b.add(rbox(0.050, 0.010, 0.010, 0.002), fx('blackOxide'), 0.205, y + 0.235, -0.165 - 0.038);
});
export const injector = () => B((b) => { const m = M4(...INJ.p, 0, 0, INJ.a), A = (g, k, y) => b.addM(g, fx(k), m.clone().multiply(M4(0, y, 0))); A(cyl(0.0032, 0.020, 14), 'steel', 0.002); A(cyl(0.0060, 0.010, 18), 'brass', 0.017); A(rbox(0.015, 0.026, 0.015, 0.003), 'plasticBlue', 0.034); A(cyl(0.0055, 0.014, 18), 'steel', 0.053); A(torus(0.0055, 0.0015, 18, 8).rotateX(Z), 'rubber', 0.056); b.addM(rbox(0.012, 0.010, 0.016, 0.002), fx('plastic'), m.clone().multiply(M4(-0.011, 0.038, 0, 0, 0, 0.6))); });
const plugM = () => new THREE.Matrix4().compose(V(...PLUG.p), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), V(...PLUG.d)), V(1, 1, 1));
const coil = () => B((b) => { const m = plugM(), A = (g, k, x, y, z) => b.addM(g, fx(k), m.clone().multiply(M4(x, y, z))); A(turned([[0.0062, 0.040], [0.0100, 0.040], [0.0105, 0.090], [0.0062, 0.090], [0.0062, 0.040]], 22), 'rubber', 0, 0, 0); A(rbox(0.036, 0.030, 0.030, 0.004), 'plastic', 0, 0.104, 0); A(rbox(0.018, 0.012, 0.016, 0.002), 'plasticGrey', 0, 0.112, 0.020); A(rbox(0.044, 0.005, 0.018, 0.002), 'plastic', 0.030, 0.092, 0); A(cyl(0.007, 0.040, 16), 'blackOxide', 0.042, 0.073, 0); });
export const plugPart = () => B((b) => { const A = (g, k) => b.add(g, fx(k)); // y along the plug, seat at y = 0.019
  A(turned([[0.0028, -0.001], [0.0055, -0.001], ...Array.from({ length: 16 }, (_, i) => [i % 2 ? 0.0061 : 0.0068, i * 0.0012]), [0.0068, 0.019], [0.0098, 0.019], [0.0098, 0.0225], [0.0088, 0.0235]], 22), 'steel'); b.add(cyl(0.0098, 0.010, 6), fx('steel'), 0, 0.0282, 0); A(turned([[0.0078, 0.033], [0.0070, 0.036], [0.0052, 0.037], [0.0054, 0.041], [0.0046, 0.042], [0.0048, 0.046], [0.0040, 0.047], [0.0040, 0.056], [0, 0.056]], 22), 'white'); b.add(cyl(0.0026, 0.007, 14), fx('brass'), 0, 0.0592, 0);
  b.add(cyl(0.0022, 0.004, 12), fx('white'), 0, -0.001, 0); b.add(cyl(0.0011, 0.004, 10), fx('chrome'), 0, -0.0035, 0); b.add(box(0.0022, 0.0055, 0.0012), fx('steel'), 0, -0.0040, 0.0058); b.add(box(0.0022, 0.0011, 0.0070), fx('steel'), 0, -0.0071, 0.0028); });
export const hosePath = { T: [[-0.080, D + 0.024, -0.050], [-0.105, D + 0.024, -0.052], [-0.150, D + 0.020, -0.095], [-0.200, D + 0.005, -0.200], [-0.215, 0.214, -0.280], [-0.215, 0.205, -0.300]], B: [[-0.178, 0.096, 0.082], [-0.205, 0.094, 0.080], [-0.260, 0.060, 0.045], [-0.330, -0.020, -0.080], [-0.385, -0.060, -0.200], [-0.390, -0.065, -0.300]] };
const hose = (p) => () => B((b) => { for (const g of duct(p, 0.0160, 0.0122, 18, 48)) b.add(g, fx('rubber')); const c = new THREE.CatmullRomCurve3(p.map((q) => V(...q)), false, 'centripetal'); for (const t of [0.035, 0.965]) { const m = new THREE.Matrix4().compose(c.getPointAt(t), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), c.getTangentAt(t)), V(1, 1, 1)); b.addM(sleeve(0.0158, 0.0170, -0.0045, 0.0045, 28), fx('steel'), m); } });
export const clampAt = (p, t) => { const c = new THREE.CatmullRomCurve3(p.map((q) => V(...q)), false, 'centripetal'), a = c.getPointAt(t); return [a.x, a.y + 0.0170, a.z]; };
export const starter = () => {
  const x = 0.120, y = -0.084, g = B((b) => { b.add(turned([[0, 0.040], [0.018, 0.040], [0.0245, 0.034], [0.0245, -0.062], [0.021, -0.0695], [0, -0.0695]].reverse(), 32), fx('graphite'), x, y, 0, Z); b.add(torus(0.0246, 0.0014, 32, 8), fx('steel'), x, y, 0.028); b.add(torus(0.0246, 0.0014, 32, 8), fx('steel'), x, y, -0.050);
    b.add(ext(poly([[x - 0.013, y - 0.042], [x + 0.013, y - 0.042], [x + 0.027, y], [x + 0.013, y + 0.040], [x - 0.013, y + 0.040], [x - 0.027, y]]), 0.006, 0.001), fx('castAlu'), 0, 0, -0.0668); b.add(cyl(0.011, 0.070, 22), fx('blackOxide'), x + 0.024, y - 0.026, -0.020, Z); b.add(cyl(0.003, 0.012, 10), fx('copper'), x + 0.024, y - 0.026, 0.018, Z); });
  const pinion = B((b) => { b.add(gear(11, 0.0150, 0.0112, 0.004, 0.011), mv('steel')); b.add(cyl(0.006, 0.030, 18), mv('machined'), 0, 0, 0.012, Z); }); pinion.position.set(x, y, -0.074); g.add(pinion); g.userData.pinion = pinion; return g;
};

// ---- the fixed test rig round the engine ----
export function buildRig(bench) {
  const g = new THREE.Group(), b = new Builder(), y0 = bench;
  b.add(rbox(0.66, 0.012, 0.70, 0.003), 'galv', -0.10, y0 + 0.006, -0.10);
  for (const s of [-1, 1]) for (const z of [-0.045, 0.045]) { b.add(cyl(0.017, 0.014, 24), 'rubber', s * 0.108, 0.004, z); b.add(cyl(0.020, 0.004, 24), 'steel', s * 0.108, -0.005, z); }
  for (const s of [-1, 1]) { b.add(rbox(0.030, 0.012, 0.150, 0.003), 'yellow', s * (s < 0 ? 0.140 : 0.170) , -0.014, 0); for (const z of [-0.060, 0.060]) { const x = s * (s < 0 ? 0.148 : 0.176); b.add(rbox(0.024, -y0 - 0.014, 0.024, 0.003), 'yellow', x, (y0 - 0.014) / 2, z); b.add(rbox(0.070, 0.012, 0.024, 0.003), 'yellow', s * 0.128, -0.014, z * 0.75); b.bolt('hex', x, y0 + 0.012, z * 1.5, [0, 1, 0], 0.012); } b.add(rbox(0.05, 0.010, 0.22, 0.003), 'yellow', s * (s < 0 ? 0.148 : 0.176), y0 + 0.012, 0); }
  b.add(rbox(0.20, 0.004, 0.16, 0.002), 'steel', 0, y0 + 0.014, 0.01);
  // Radiator with electric fan and header tank
  const rx = -0.300, rz = -0.345;
  b.add(rbox(0.260, 0.036, 0.050, 0.006), 'blackOxide', rx, 0.185, rz); b.add(rbox(0.260, 0.032, 0.050, 0.006), 'blackOxide', rx, -0.075, rz); for (const s of [-1, 1]) b.add(rbox(0.008, 0.25, 0.046, 0.002), 'blackOxide', rx + s * 0.126, 0.055, rz);
  b.add(box(0.244, 0.226, 0.020), 'rubber', rx, 0.055, rz); for (let k = 0; k < 13; k++) b.add(box(0.244, 0.0022, 0.036), 'castAlu', rx, -0.050 + k * 0.0175, rz); for (let k = 0; k < 28; k++) b.add(box(0.0012, 0.224, 0.032), 'castAlu', rx - 0.117 + k * 0.00867, 0.055, rz);
  b.add(sleeve(0.0085, 0.0118, 0, 0.040, 22), 'blackOxide', -0.215, 0.200, rz + 0.012, Z); b.add(sleeve(0.0085, 0.0118, 0, 0.040, 22), 'blackOxide', -0.390, -0.065, rz + 0.012, Z); b.add(cyl(0.016, 0.014, 24), 'steel', rx - 0.06, 0.209, rz);
  for (const s of [-1, 1]) b.add(rbox(0.020, -0.090 - y0, 0.040, 0.003), 'yellow', rx + s * 0.100, (y0 - 0.090) / 2, rz);
  // Brake caliper gripping the flywheel
  b.add(rbox(0.052, 0.064, 0.062, 0.008), 'yellow', 0.142, 0.050, -0.102); b.add(rbox(0.024, 0.052, 0.012, 0.002), 'blackOxide', 0.114, 0.050, -0.128); b.add(cyl(0.013, 0.030, 24), 'steel', 0.150, 0.050, -0.066, Z); b.beam([0.185, y0 + 0.01, -0.102], [0.168, 0.030, -0.102], 0.026, 0.030, 'yellow');
  // Fuel tank and line
  b.add(cyl(0.050, 0.150, 36), 'red', -0.04, 0.475, -0.330, 0, 0, Z); for (const s of [-1, 1]) { b.add(torus(0.0500, 0.0025, 36, 8), 'red', -0.04 + s * 0.073, 0.475, -0.330, 0, Z); b.rod([-0.04 + s * 0.055, y0, -0.36], [-0.04 + s * 0.055, 0.43, -0.345], 0.008, 'steel'); } b.add(cyl(0.015, 0.018, 24), 'blackOxide', -0.01, 0.530, -0.330);
  b.add(pipe([[-0.09, 0.428, -0.330], [-0.10, 0.395, -0.300], [-0.150, 0.372, -0.150], ...[0.100, 0.076, 0.058].map((l, i) => [INJ.p[0] - Math.sin(INJ.a) * l, INJ.p[1] + Math.cos(INJ.a) * l, i ? 0 : -0.022])], 0.0038, 10), 'rubber');
  b.build(g);
  const fan = new Builder(); fan.add(cyl(0.022, 0.018, 24), 'plastic', 0, 0, 0, Z); for (let i = 0; i < 7; i++) { const a = (i / 7) * PI * 2; fan.addM(rbox(0.030, 0.080, 0.002, 0.0009), 'plastic', new THREE.Matrix4().makeRotationZ(a).multiply(M4(0, 0.056, 0, 0, 0.55, 0))); }
  const f = fan.build(); f.position.set(rx, 0.055, rz + 0.036); g.add(f);
  const cage = new Builder(); cage.add(torus(0.100, 0.003, 40, 6), 'steel', rx, 0.055, rz + 0.050); cage.add(torus(0.062, 0.0016, 36, 6), 'steel', rx, 0.055, rz + 0.050); for (let i = 0; i < 4; i++) { const a = i * Z + 0.4; cage.rod([rx, 0.055, rz + 0.050], [rx + Math.cos(a) * 0.100, 0.055 + Math.sin(a) * 0.100, rz + 0.050], 0.002, 'steel', 8); } cage.build(g);
  g.userData.fan = f; return g;
}
export const SUMPBOX = { w: 0.179, d: 0.129, y: -0.1298 };

const star = [[-0.056, -0.056], [0.056, 0.056], [0.056, -0.056], [-0.056, 0.056]];
const hosesT = [0.035, 0.965];
// Every part: geometry, where it hangs, what blocks it, how it comes out and how it lies on the bench.
//  on: what carries it.  by: what has to come off first.  out: which way it lifts away.  ex: exploded offset.
//  bolts: [spec Nm, spanner mm, thread mm, length mm, tool, [x, y, z, direction]...]
const N = [0, 0, 1], U = [0, 1, 0], DN = [0, -1, 0];
export const PARTS = [
  { id: 'e-block', name: 'Engine block', kind: 'Casting', build: block, fixed: true, big: true, wear: null, text: 'One iron casting holds the cylinder on top and the crankshaft underneath. The hollow around the cylinder is the water jacket, where coolant carries heat away. Everything else in the engine bolts to this.', facts: [['Material', 'Grey cast iron'], ['Displacement', '499 cc']], ex: [0, 0, 0] },
  { id: 'e-filter', name: 'Air filter', kind: 'Intake', on: 'e-intake', build: filter, tool: 'screwdriver', out: [-1, 0, 0], ex: [-0.10, 0, 0], lay: [0, 0, PI / 2], wear: 'filter', dirty: true, text: 'Pleated paper traps dust before it reaches the cylinder. A clogged filter starves the engine of air, so it runs rich, smoky and weak. No filter at all lets grit in, which grinds the rings away.', facts: [['Element', 'Pleated paper']], bolts: [3, 7, 4, 10, 'screwdriver', [-0.217, D + 0.046 + 0.0302, 0, U]] },
  { id: 'e-injector', name: 'Fuel injector', kind: 'Fuel system', on: 'e-intake', build: injector, out: [-0.5, 0.85, 0], ex: [-0.04, 0.07, 0], lay: [PI / 2, 0, 0], wear: 'injector', dirty: true, text: 'An electric valve that sprays a metered pulse of petrol at the back of the intake valve on every intake stroke. Varnish in the nozzle cuts the flow and leans out the mixture.', facts: [['Mixture', '14.2 parts air to 1 of fuel'], ['Pressure', '3 bar']] },
  { id: 'e-intake', name: 'Intake manifold and throttle', kind: 'Intake', on: 'e-head', build: intake, out: [-1, 0, 0], ex: [-0.11, 0, 0], lay: [0, 0, 0], text: 'Carries air from the filter to the head. The brass butterfly plate is the throttle: opening it lets more air in, and the fuel is matched to the air. A leak at the flange lets in air the injector does not know about.', facts: [['Throttle bore', '36 mm']], bolts: [10, 10, 6, 18, 'socket', [-0.0803, D + 0.034, 0.030, [-1, 0, 0]], [-0.0803, D + 0.034, -0.030, [-1, 0, 0]]] },
  { id: 'e-exhaust', name: 'Exhaust pipe and silencer', kind: 'Exhaust', on: 'e-head', build: exhaust, out: [1, 0, 0], ex: [0.12, 0, 0], lay: [0, 0, PI / 2], text: 'Takes burnt gas away at up to 900 °C. After hard running the first bend glows dull red. The silencer breaks up the pressure pulses that you would hear as a bang on every firing.', facts: [['Pipe', '32 mm steel']], bolts: [20, 12, 8, 20, 'socket', [0.0812, D + 0.034, 0.0285, [1, 0, 0]], [0.0812, D + 0.034, -0.0285, [1, 0, 0]]] },
  { id: 'e-coil', name: 'Ignition coil', kind: 'Ignition', on: 'e-head', build: coil, out: PLUG.d, ex: [0, 0.08, -0.14], lay: [-1.05, 0, 0], text: 'Steps 12 V up to about 25,000 V. It charges for a few milliseconds, then the current is cut and the collapsing magnetic field throws a spark across the plug gap.', facts: [['Output', '25 kV'], ['Spark timing', '9 to 28° before top dead centre']], bolts: [8, 8, 5, 22, 'socket', [0.042, PLUG.p[1] + 0.0945 * 0.5, PLUG.p[2] - 0.0945 * 0.866, PLUG.d]] },
  { id: 'e-plug', name: 'Spark plug', kind: 'Ignition', on: 'e-head', by: ['e-coil'], build: plugPart, at: PLUG, thread: [25, 16, 12, 19, 'socket', 0.019], out: PLUG.d, ex: [0, 0.035, -0.06], lay: [0, 0, PI / 2], wear: 'plug', dirty: true, small: true, text: 'The spark jumps the 0.8 mm gap at its tip and lights the mixture. A worn or sooty tip lets some sparks miss, which you feel as a stumble. Take it out and the cylinder cannot hold pressure at all.', facts: [['Gap', '0.8 mm'], ['Thread', 'M12']] },
  { id: 'e-rocker', name: 'Cam cover', kind: 'Cover', on: 'e-head', build: rockerCover, out: U, ex: [0, 0.23, 0], big: true, text: 'Keeps oil in and dirt out of the valve gear. Lift it to see both camshafts.', facts: [['Material', 'Painted aluminium']], bolts: [10, 10, 6, 20, 'socket', ...[[-1, -1], [1, 1], [1, -1], [-1, 1]].map(([x, z]) => [x * 0.092, D + 0.0912, z * 0.045, U])] },
  { id: 'e-belt', need: ['e-pulley', 'e-water'], name: 'Drive belt', kind: 'Cooling', on: 'e-block', build: () => belt(), out: N, ex: [0, 0, 0.42], text: 'Turns the water pump from the crankshaft pulley. If it is missing the pump stops, the coolant stands still, and the engine boils within minutes.', facts: [['Ratio', '1 to 1.33']] },
  { id: 'e-pulley', name: 'Crankshaft pulley', kind: 'Cooling', on: 'e-crank', by: ['e-belt'], build: pulley, out: N, ex: [0, 0, 0.30], text: 'Keyed to the front of the crankshaft. Its single large bolt carries the drive, so it is tightened harder than anything else on this engine.', facts: [['Diameter', '80 mm']], bolts: [90, 17, 10, 26, 'socket', [0, 0, BELTZ + 0.011, N]] },
  { id: 'e-hoseT', need: ['e-head'], name: 'Top hose', kind: 'Cooling', on: 'e-block', build: hose(hosePath.T), out: [-0.4, 1, 0], ex: [-0.05, 0.06, -0.03], lay: [0.3, 0, 0], text: 'Hot coolant leaves the head here and flows to the top of the radiator. Take it off and the coolant drains out.', facts: [['Bore', '24 mm']], bolts: [3, 7, 4, 10, 'screwdriver', ...hosesT.map((t) => [...clampAt(hosePath.T, t), U])] },
  { id: 'e-hoseB', need: ['e-water'], name: 'Bottom hose', kind: 'Cooling', on: 'e-block', build: hose(hosePath.B), out: [-0.8, 0.5, 0.2], ex: [-0.09, 0, 0.05], lay: [0.2, 0, 0], text: 'Cooled water returns from the bottom of the radiator to the pump inlet.', facts: [['Bore', '24 mm']], bolts: [3, 7, 4, 10, 'screwdriver', ...hosesT.map((t) => [...clampAt(hosePath.B, t), U])] },
  { id: 'e-water', name: 'Water pump', kind: 'Cooling', on: 'e-block', by: ['e-belt', 'e-hoseB'], build: () => waterPump(), out: N, ex: [-0.06, 0, 0.14], lay: [-PI / 2, 0, 0], wear: 'waterPump', text: 'A small impeller pushes coolant round the engine and radiator. Flow rises with engine speed, just as the heat does.', facts: [['Drive', 'Belt'], ['Coolant', '1.6 litres']], bolts: [10, 10, 6, 22, 'socket', ...PUMPBOLTS.map(([x, y]) => [PUMP.x + x, PUMP.y + y, 0.0802, N])] },
  { id: 'e-timing', name: 'Timing cover', kind: 'Cover', on: 'e-block', by: ['e-pulley', 'e-belt'], build: timingCover, out: N, ex: [0, 0, 0.30], lay: [-PI / 2, 0, PI / 2], big: true, text: 'Seals the chain drive at the front of the engine. The rubber lip around the crankshaft stops oil from following it out.', facts: [['Material', 'Cast aluminium']], bolts: [10, 10, 6, 34, 'socket', ...[0, 5, 1, 4, 2, 3].map((i) => [...COVERBOLTS[i], 0.1092, N])] },
  { id: 'e-tension', need: ['e-chain'], name: 'Chain tensioner', kind: 'Timing drive', on: 'e-block', by: ['e-timing'], build: tensioner, out: N, ex: [-0.05, 0, 0.14], lay: [-PI / 2, 0, 0], text: 'Oil pressure pushes the amber shoe against the slack side of the chain, taking up wear as the links stretch.', facts: [['Type', 'Hydraulic']], bolts: [10, 10, 6, 22, 'socket', ...TENSBOLTS.map(([x, y]) => [x, y, 0.0823, N])] },
  { id: 'e-guide', name: 'Chain guide', kind: 'Timing drive', on: 'e-block', by: ['e-timing'], build: guide, out: N, ex: [0.05, 0, 0.11], lay: [-PI / 2, 0, 0], text: 'Keeps the tight side of the chain running straight so it cannot whip.', facts: [['Material', 'Nylon on steel']], bolts: [10, 10, 6, 22, 'socket', ...GUIDEBOLTS.map(([x, y]) => [x, y, 0.0823, N])] },
  { id: 'e-chain', span: [[-0.1, -0.03, -0.004], [0.1, 0.4, 0.004]], need: ['e-sprocketI', 'e-sprocketE'], name: 'Timing chain', kind: 'Timing drive', on: 'e-block', by: ['e-timing', 'e-tension'], build: chain, out: N, ex: [0, 0, 0.19], text: 'Ties the camshafts to the crankshaft so the valves open at the right moment. The cam sprockets have twice the teeth, so each camshaft turns once for every two turns of the crank. Fit it with the marks out of line and a valve can meet the piston.', facts: [['Pitch', '7 mm'], ['Teeth', '19 crank, 38 cam']] },
  ...['I', 'E'].map((k) => ({ id: 'e-sprocket' + k, name: `${k === 'I' ? 'Intake' : 'Exhaust'} cam sprocket`, kind: 'Timing drive', on: 'e-cam' + k, by: ['e-timing', 'e-chain'], build: camSprocket, out: N, ex: [0, 0, 0.045], lay: [-PI / 2, 0, 0], text: 'Thirty-eight teeth against the crank’s nineteen: a two to one reduction. The white dot is the timing mark. It points straight up when the piston is at top dead centre on the power stroke.', facts: [['Teeth', '38']], bolts: [40, 14, 8, 24, 'socket', [0, 0, CHAINZ + 0.0035, N]] })),
  { id: 'e-ladder', name: 'Camshaft bearing caps', kind: 'Valve gear', on: 'e-head', by: ['e-rocker'], build: camLadder, out: U, ex: [0, 0.165, 0], text: 'Clamps both camshafts down in their bearings. The valve springs push up against it, so slacken the bolts evenly.', facts: [['Bearings', '4 × 25 mm']], bolts: [12, 10, 6, 34, 'socket', ...[[-1, -1], [1, 1], [1, -1], [-1, 1]].map(([x, z]) => [x * 0.022, CAM.y + 0.0140, z * 0.040, U])] },
  ...[['I', -1], ['E', 1]].flatMap(([k, s]) => { const n = k === 'I' ? 'Intake' : 'Exhaust', out = [s * S, C, 0], at = { p: [s * VX, VY, 0], tilt: -s * T }; return [
    { id: 'e-cam' + k, need: ['e-bucket' + k], name: `${n} camshaft`, kind: 'Valve gear', on: 'e-head', by: ['e-ladder', 'e-chain'], build: cam, at: { p: [s * CAM.x, CAM.y, 0] }, out: U, ex: [s * 0.012, 0.115, 0], lay: [0, 0, 0.6], wear: 'cams', text: `The egg-shaped lobe pushes the bucket down and opens the ${n.toLowerCase()} valve. Its shape sets how far, how fast and how long. ${k === 'I' ? 'It opens 17° before the piston reaches the top and closes 53° after the bottom.' : 'It opens 53° before the bottom, while there is still pressure to blow the gas out.'}`, facts: [['Lift', '9 mm'], ['Open for', '250° of crank rotation']] },
    { id: 'e-bucket' + k, need: ['e-spring' + k], name: `${n} bucket`, kind: 'Valve gear', on: 'e-head', by: ['e-cam' + k], build: bucket, at, out, ex: [s * 0.020, 0.072, 0], small: true, text: 'A hardened steel cup between the cam and the valve. It takes the sideways rub of the lobe so the thin valve stem does not have to.', facts: [['Diameter', '33.6 mm']] },
    { id: 'e-spring' + k, need: ['e-valve' + k], name: `${n} valve spring`, kind: 'Valve gear', on: 'e-head', by: ['e-bucket' + k, 'e-head'], build: spring, at, out, ex: [s * 0.012, 0.042, 0], small: true, text: 'Pulls the valve shut and keeps the bucket pressed to the cam. Two tapered brass collets lock its cap to the valve stem. Without it the valve just hangs open.', facts: [['Fitted length', '34.6 mm'], ['At full lift', '25.6 mm']] },
    { id: 'e-valve' + k, name: `${n} valve`, kind: 'Valve gear', on: 'e-head', by: ['e-spring' + k, 'e-head'], build: k === 'I' ? valve(SPEC.valve.rI, 'machined') : valve(SPEC.valve.rE, 'steel'), at, out: [-s * S, -C, 0], ex: [-s * 0.016, -0.055, 0], lay: [PI / 2, 0, 0], small: true, wear: 'seats', dirty: true, text: k === 'I' ? 'Lets fresh mixture in. It is the larger of the two because the piston can only draw air in with less than one bar of pressure behind it.' : 'Lets burnt gas out and runs red hot on full load. Its only cooling is through the seat while it is shut, so a poor seal soon burns it.', facts: [['Head', `${k === 'I' ? 35 : 30} mm`], ['Stem', '6 mm']] },
  ]; }),
  { id: 'e-head', name: 'Cylinder head', kind: 'Casting', on: 'e-block', by: ['e-rocker', 'e-ladder', 'e-camI', 'e-camE', 'e-chain', 'e-hoseT', 'e-exhaust', 'e-intake'], build: headPart, out: U, ex: [0, 0.46, 0], big: true, wear: 'head', dirty: true, text: 'Closes the top of the cylinder. Slice it open to see the domed combustion chamber, the two ports curving down to the valves and the coolant passages between them. Tighten its four bolts in a cross pattern so it pulls down flat.', facts: [['Compression', '10.4 to 1'], ['Material', 'Cast aluminium']], bolts: [55, 14, 10, 92, 'socket', ...star.map(([x, z]) => [x, D + 0.0615, z, U])] },
  { id: 'e-gasket', name: 'Head gasket', kind: 'Seal', on: 'e-block', by: ['e-head'], build: gasket, out: U, ex: [0, 0.37, 0], wear: 'gasket', text: 'A thin copper sheet with a steel fire ring. It has to hold back 70 bar of burning gas on one side and coolant on the other. Overheating is what usually kills it.', facts: [['Thickness', '1.2 mm']] },
  { id: 'e-drain', name: 'Oil drain plug', kind: 'Lubrication', on: 'e-sump', build: null, thread: [30, 17, 12, 12, 'socket', 0], at: { p: [0.103, -0.118, 0.022], d: [1, 0, 0] }, out: [1, 0, 0], ex: [0.05, 0, 0], small: true, text: 'Undo it to let the oil out into the tray. Forget to tighten it and the engine will slowly empty itself.', facts: [['Thread', 'M12']] },
  { id: 'e-sump', name: 'Sump', kind: 'Lubrication', on: 'e-block', build: sump, out: DN, ex: [0, -0.30, 0], lay: [0, 0, 0], big: true, needsDry: true, text: 'Holds the oil. The pump sucks it up through the strainer, pushes it through the bearings, and it drips back down here to cool.', facts: [['Capacity', '1.1 litres']], bolts: [10, 10, 6, 16, 'socket', ...[[-1, 0], [1, 0], [-1, 1], [1, -1], [-1, -1], [1, 1]].map(([x, z]) => [x * 0.102, -0.0505, z * 0.052, DN])] },
  { id: 'e-oilpump', name: 'Oil pump', kind: 'Lubrication', on: 'e-block', by: ['e-timing'], build: oilPump, out: N, ex: [0.05, -0.05, 0.07], lay: [-PI / 2, 0, 0], wear: 'oilPump', text: 'Driven by a gear on the crankshaft. It keeps a film of oil a few hundredths of a millimetre thick between the bearings and the crank, so metal never touches metal. Lose that film and the engine seizes.', facts: [['Relief valve', '4.4 bar']], bolts: [10, 8, 5, 18, 'socket', ...OILBOLTS.map(([x, y]) => [x, y, 0.0772, N])] },
  { id: 'e-rodcap', name: 'Connecting-rod cap', kind: 'Crank train', on: 'e-rod', by: ['e-sump'], build: rodCap, out: DN, ex: [0, -0.05, 0], text: 'The lower half of the big end. Its two bolts are stretched by the piston trying to fly off the top of every exhaust stroke, so their torque matters more than any other pair in the engine.', facts: [['Bolts', '2 × M7']], bolts: [32, 11, 7, 32, 'socket', [-0.0318, -SPEC.rod - 0.0181, 0, DN], [0.0318, -SPEC.rod - 0.0181, 0, DN]] },
  { id: 'e-piston', need: ['e-liner', 'e-crank', 'e-rod', 'e-pin'], name: 'Piston', kind: 'Crank train', on: 'e-block', by: ['e-head', 'e-rodcap', 'e-gasket'], build: piston, out: U, ex: [0, 0.29, 0], lay: [PI / 2, 0, 0], wear: 'piston', dirty: true, text: 'Burning gas pushes on its crown with up to four tonnes of force. At 6000 rpm it stops and reverses 200 times a second. It lifts out of the top with the connecting rod attached.', facts: [['Diameter', '83.4 mm'], ['Stroke', '90 mm']] },
  { id: 'e-ring1', name: 'Top compression ring', kind: 'Crank train', on: 'e-piston', by: ['e-piston'], build: ring(0.0251, 0.0016, 0.5, 'chrome'), out: U, ex: [0, 0.050, 0], small: true, wear: 'rings', text: 'Seals the burning gas above the piston. Pressure gets behind it and pushes it harder against the wall, so it seals best when it matters most.', facts: [['Thickness', '1.6 mm']] },
  { id: 'e-ring2', name: 'Second compression ring', kind: 'Crank train', on: 'e-piston', by: ['e-piston', 'e-ring1'], build: ring(0.0195, 0.0016, 2.6, 'steel'), out: U, ex: [0, 0.038, 0], small: true, wear: 'rings', text: 'Catches the gas that leaks past the top ring and scrapes oil down on the way back.', facts: [['Thickness', '1.6 mm']] },
  { id: 'e-ring3', name: 'Oil control ring', kind: 'Crank train', on: 'e-piston', by: ['e-piston', 'e-ring1', 'e-ring2'], build: oilRing, out: U, ex: [0, 0.026, 0], small: true, wear: 'rings', text: 'Two thin rails and a spring that wipe surplus oil off the cylinder wall. Without it the engine burns oil and trails blue smoke.', facts: [['Type', 'Three-piece']] },
  { id: 'e-pin', need: ['e-rod'], name: 'Gudgeon pin', kind: 'Crank train', on: 'e-piston', by: ['e-piston'], build: pin, out: N, ex: [0, 0, 0.09], small: true, text: 'A hollow, hardened pin that joins the piston to the connecting rod and lets the rod swing.', facts: [['Diameter', '21 mm']] },
  { id: 'e-rod', name: 'Connecting rod', kind: 'Crank train', on: 'e-piston', by: ['e-pin', 'e-piston'], build: rod, out: DN, ex: [0, -0.045, 0], lay: [PI / 2, 0, 0], text: 'Turns the straight push of the piston into rotation of the crank. The I-shaped section is stiff for its weight.', facts: [['Length', '150 mm between centres']] },
  { id: 'e-shells', name: 'Big-end bearing shells', kind: 'Crank train', on: 'e-rod', by: ['e-rodcap', 'e-piston'], build: shells, out: N, ex: [0, 0, 0.055], small: true, wear: 'bearings', text: 'Soft copper-lead lining that rides on a film of oil. It is meant to wear instead of the crankshaft, because it costs far less.', facts: [['Clearance', '0.035 mm']] },
  { id: 'e-liner', name: 'Cylinder liner', kind: 'Crank train', on: 'e-block', by: ['e-piston', 'e-gasket', 'e-head'], build: liner, out: U, ex: [0, 0.10, 0], wear: 'liner', text: 'A replaceable iron sleeve, with coolant directly against its outside. The fine cross-hatch honed into the bore holds the oil that the rings slide on.', facts: [['Bore', '84 mm'], ['Finish', 'Cross-hatch honed']] },
  { id: 'e-starter', name: 'Starter motor', kind: 'Starting', on: 'e-block', build: starter, out: N, ex: [0.10, -0.03, 0.09], text: 'Its small gear slides back into the flywheel teeth and turns the engine at about 300 rpm, fast enough to compress and light the first charge.', facts: [['Gear ratio', '9.5 to 1'], ['Torque at the crank', '190 Nm']], bolts: [25, 12, 8, 22, 'wrench', [0.120, -0.084 + 0.033, -0.0638, N], [0.120, -0.084 - 0.034, -0.0638, N]] },
  { id: 'e-fly', name: 'Flywheel', kind: 'Crank train', on: 'e-crank', by: ['e-starter'], build: flywheel, out: [0, 0, -1], ex: [0, 0, -0.14], lay: [PI / 2, 0, 0], text: 'One power stroke has to carry the crank through three strokes that make nothing. This heavy disc stores the energy to do that. Without it the engine would stop at the next compression.', facts: [['Mass', '14 kg'], ['Ring gear', '104 teeth']], bolts: [60, 13, 8, 20, 'socket', ...[0, 2, 4, 1, 3].map((i) => [Math.sin((i / 5) * PI * 2) * 0.024, Math.cos((i / 5) * PI * 2) * 0.024, -0.0996, [0, 0, -1]])] },
  { id: 'e-bed', need: ['e-crank'], name: 'Main bearing bedplate', kind: 'Casting', on: 'e-block', by: ['e-sump', 'e-oilpump', 'e-timing', 'e-rodcap'], build: bedplate, out: DN, ex: [0, -0.17, 0], text: 'The lower half of the crankcase. It clamps the crankshaft from below and ties both bearings into one stiff frame. The oil pickup hangs from it.', facts: [['Material', 'Cast iron']], bolts: [45, 13, 9, 60, 'socket', ...[[-1, -1], [1, 1], [1, -1], [-1, 1]].map(([x, z]) => [x * 0.045, -0.045, z * 0.057, DN])] },
  { id: 'e-crank', need: ['e-mains'], name: 'Crankshaft', kind: 'Crank train', on: 'e-block', by: ['e-bed', 'e-rodcap', 'e-piston', 'e-timing', 'e-chain', 'e-fly', 'e-pulley'], build: crank, out: DN, ex: [0, -0.085, 0], lay: [0, 0, PI / 2], text: 'The offset pin moves in a circle and drives the piston up and down by exactly twice its offset. The heavy webs opposite the pin balance the rod and part of the piston.', facts: [['Throw', '45 mm'], ['Main journals', '49 mm'], ['Crankpin', '44 mm']] },
  { id: 'e-mains', name: 'Main bearing shells', kind: 'Crank train', on: 'e-block', by: ['e-crank'], build: mains, out: DN, ex: [0, -0.035, 0], wear: 'bearings', text: 'Two pairs of plain bearings that carry the crankshaft. There are no balls or rollers: the shaft floats on pressurised oil.', facts: [['Diameter', '49 mm']] },
];
