// Engine components modelled to real proportions. Units are metres, crank axis along x.
import * as THREE from 'three';
import { Builder, PI, V, box, rbox, cyl, tubeWall, torus, turned, ext, poly, hole, roundRect } from '../core/geo.js';

const M = (x, y, z, rx = 0, ry = 0, rz = 0) =>
  new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1));
// Lays a shape drawn in (z, y) across the crank axis.
const across = (x, y = 0, z = 0, roll = 0) => M(x, y, z).multiply(new THREE.Matrix4().makeRotationX(roll)).multiply(new THREE.Matrix4().makeRotationY(PI / 2));

// Inside wall of a bore: a tube turned inside out.
export function bore(r, h, seg = 40) {
  const g = tubeWall(r, h, seg), n = g.attributes.normal, i = g.index;
  for (let k = 0; k < n.count; k++) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k));
  for (let k = 0; k < i.count; k += 3) { const t = i.getX(k); i.setX(k, i.getX(k + 1)); i.setX(k + 1, t); }
  return g;
}

export const I4 = { bore: 0.086, stroke: 0.086, pitch: 0.096, rod: 0.145, deck: 0.215 };

export function buildBlock() {
  const b = new Builder(), L = 0.44, xs = [-1.5, -0.5, 0.5, 1.5].map((k) => k * I4.pitch), R = I4.bore / 2;
  const bores = () => xs.map((x) => hole(x, 0, R + 0.003)); // clears the faceted liner
  // Cylinder bank
  const bank = roundRect(L, 0.172, 0.018); bank.holes.push(...bores());
  b.add(ext(bank, 0.155, 0.002, 20), 'castIron', 0, 0.1355, 0, PI / 2);
  // Machined deck with head-bolt and coolant holes
  const deck = roundRect(L - 0.004, 0.168, 0.016);
  deck.holes.push(...xs.map((x) => hole(x, 0, R + 0.0012)));
  const studs = [-2, -1, 0, 1, 2].flatMap((k) => [[k * I4.pitch, 0.069], [k * I4.pitch, -0.069]]).map(([x, z]) => [x * 0.985, z]);
  const water = xs.flatMap((x) => [[x - 0.022, 0.058], [x + 0.022, 0.058], [x - 0.022, -0.058], [x + 0.022, -0.058]]);
  for (const [x, z] of studs) deck.holes.push(hole(x, z, 0.0056));
  for (const [x, z] of water) deck.holes.push(hole(x, z, 0.0042));
  b.add(ext(deck, 0.003, 0, 24), 'ground', 0, 0.2135, 0, PI / 2);
  for (const [x, z] of [...studs, ...water]) b.add(cyl(0.007, 0.0006, 12), 'rubber', x, 0.2128, z);
  for (const x of xs) {
    b.add(bore(R, 0.158, 48), 'honed', x, 0.1355, 0);
    b.add(torus(R + 0.0009, 0.0007, 48, 6), 'chrome', x, 0.2151, 0, PI / 2);
  }
  // Crankcase skirt
  // The roof of the skirt is open where the bores pass through, so build it as two side walls.
  const wall = (s) => poly([[0.074 * s, 0.075], [0.086 * s, 0.075], [0.088 * s, 0.05], [0.116 * s, 0.01], [0.118 * s, -0.055], [0.106 * s, -0.055], [0.105 * s, 0.006], [0.076 * s, 0.046]]);
  for (const s of [-1, 1]) b.addM(ext(wall(s), L, 0.001), 'castIron', across(0));
  // Sump rails
  for (const s of [-1, 1]) {
    b.add(rbox(L, 0.010, 0.024, 0.002), 'castIron', 0, -0.050, 0.117 * s);
    b.add(box(L - 0.003, 0.0008, 0.022), 'machined', 0, -0.0556, 0.117 * s);
    for (let k = -4; k <= 4; k++) b.bolt('hex', k * 0.05, -0.045, 0.1225 * s, [0, 1, 0], 0.008, 'blackOxide', k);
  }
  // Main-bearing bulkheads, caps and cap bolts
  const halfTop = new THREE.Shape();
  halfTop.moveTo(-0.106, 0).lineTo(-0.031, 0).absarc(0, 0, 0.031, PI, 0, true).lineTo(0.106, 0).lineTo(0.104, 0.008).lineTo(0.076, 0.048).lineTo(0.076, 0.062).lineTo(-0.076, 0.062).lineTo(-0.076, 0.048).lineTo(-0.104, 0.008).closePath();
  const cap = new THREE.Shape();
  cap.moveTo(-0.055, -0.001).lineTo(-0.055, -0.028).lineTo(-0.036, -0.046).lineTo(0.036, -0.046).lineTo(0.055, -0.028).lineTo(0.055, -0.001).lineTo(0.031, -0.001).absarc(0, 0, 0.031, 0, -PI, true).closePath();
  for (let k = -2; k <= 2; k++) {
    const x = k * I4.pitch * 0.995;
    b.addM(ext(halfTop, 0.022, 0.001, 16), 'castIron', across(x));
    b.addM(ext(cap, 0.021, 0.002, 16), 'castIron', across(x));
    b.add(bore(0.0305, 0.02, 32), 'machined', x, 0, 0, 0, 0, PI / 2);
    for (const s of [-1, 1]) b.bolt('hex', x, -0.029, 0.045 * s, [0, -1, 0], 0.014, 'blackOxide', 0.3);
  }
  // Core plugs, ribs, bosses
  for (const s of [-1, 1]) {
    for (const x of [-0.096, 0, 0.096]) {
      b.add(turned([[0.0245, 0], [0.0245, 0.004], [0.0215, 0.0045], [0.0205, 0.0015], [0, 0.0008]], 30), 'steel', x, 0.128, 0.0858 * s, (PI / 2) * s);
      b.add(torus(0.026, 0.0022, 30, 8), 'castIron', x, 0.128, 0.0862 * s);
    }
    for (const x of [-0.19, -0.144, -0.048, 0.048, 0.144, 0.19]) b.add(rbox(0.007, 0.12, 0.012, 0.003), 'castIron', x, 0.135, 0.087 * s);
    b.add(rbox(L - 0.02, 0.009, 0.012, 0.003), 'castIron', 0, 0.19, 0.087 * s);
    b.add(rbox(L - 0.02, 0.009, 0.012, 0.003), 'castIron', 0, 0.078, 0.088 * s);
    for (const [x, y] of [[-0.03, 0.03], [0.03, 0.03], [0, 0.055]]) {
      b.add(cyl(0.012, 0.03, 18), 'castIron', x + 0.07, y, 0.103 * s, PI / 2);
      b.add(cyl(0.0095, 0.031, 18), 'machined', x + 0.07, y, 0.1032 * s, PI / 2);
      b.add(cyl(0.0045, 0.0316, 12), 'rubber', x + 0.07, y, 0.1032 * s, PI / 2);
    }
  }
  // Oil-filter mounting pad on the near side
  b.add(cyl(0.038, 0.028, 32), 'castIron', -0.12, 0.035, 0.108, PI / 2);
  b.add(cyl(0.035, 0.002, 32), 'machined', -0.12, 0.035, 0.1225, PI / 2);
  b.add(cyl(0.010, 0.024, 18), 'steel', -0.12, 0.035, 0.132, PI / 2);
  // Front face: timing-cover bolts, cam bore
  const front = poly([[-0.086, 0.21], [-0.086, 0.06], [-0.116, 0.01], [-0.116, -0.05], [-0.05, -0.05], [0.05, -0.05], [0.116, -0.05], [0.116, 0.01], [0.086, 0.06], [0.086, 0.21]], [hole(0, 0, 0.033), hole(-0.05, 0.10, 0.017)]);
  b.addM(ext(front, 0.010, 0.001, 20), 'castIron', across(L / 2 + 0.004));
  b.addM(ext(poly([[-0.082, 0.206], [-0.082, 0.06], [-0.11, 0.008], [-0.11, -0.045], [0.11, -0.045], [0.11, 0.008], [0.082, 0.06], [0.082, 0.206]], [hole(0, 0, 0.035), hole(-0.05, 0.10, 0.019), hole(0, 0.13, 0.03)]), 0.0015, 0, 20), 'ground', across(L / 2 + 0.0098));
  for (const [z, y] of [[-0.072, 0.19], [0.072, 0.19], [-0.072, 0.10], [0.072, 0.10], [-0.1, -0.03], [0.1, -0.03], [-0.095, 0.02], [0.095, 0.02]]) b.bolt('hex', L / 2 + 0.0105, y, z, [1, 0, 0], 0.010, 'steel', y * 40);
  // Bellhousing flange at the back
  const bell = new THREE.Shape();
  bell.moveTo(-0.15, -0.055).lineTo(0.15, -0.055).lineTo(0.158, 0.03).lineTo(0.125, 0.15).lineTo(0.082, 0.206).lineTo(-0.082, 0.206).lineTo(-0.125, 0.15).lineTo(-0.158, 0.03).closePath();
  bell.holes.push(hole(0, 0, 0.05));
  b.addM(ext(bell, 0.014, 0.002, 24), 'castIron', across(-L / 2 - 0.006));
  return b.build();
}

export const crankWeb = () => {
  const s = new THREE.Shape(), p = 0.030, off = I4.stroke / 2;
  s.moveTo(p, off).absarc(0, off, p, 0, PI, false).lineTo(-0.036, 0.004);
  s.absarc(0, 0, 0.073, PI * 1.10, PI * 1.90, false).lineTo(0.036, 0.004).closePath();
  return s;
};

export function buildCrank() {
  const b = new Builder(), throws = [0, PI, PI, 0];
  const main = (x, len) => b.add(turned([[0, -len / 2], [0.0275, -len / 2], [0.0285, -len / 2 + 0.001], [0.0285, len / 2 - 0.001], [0.0275, len / 2], [0, len / 2]], 36), 'machined', x, 0, 0, 0, 0, PI / 2);
  for (let k = -2; k <= 2; k++) main(k * I4.pitch, 0.034);
  throws.forEach((a, i) => {
    const x = (i - 1.5) * I4.pitch, r = I4.stroke / 2;
    b.add(cyl(0.0235, 0.030, 36), 'machined', x, r * Math.cos(a), r * Math.sin(a), 0, 0, PI / 2);
    for (const s of [-1, 1]) {
      b.addM(ext(crankWeb(), 0.017, 0.002, 20), 'blackOxide', across(x + s * 0.0225, 0, 0, a));
      // Oil drilling in each web shoulder
      b.add(cyl(0.0025, 0.0004, 10), 'rubber', x, (r + 0.0236) * Math.cos(a), (r + 0.0236) * Math.sin(a), a);
    }
  });
  // Nose with keyway, rear flange with flywheel bolts
  b.add(turned([[0, 0], [0.024, 0], [0.024, 0.02], [0.019, 0.022], [0.019, 0.072], [0.0175, 0.074], [0, 0.074]], 32), 'machined', 0.208, 0, 0, 0, 0, -PI / 2);
  b.add(box(0.03, 0.005, 0.006), 'blackOxide', 0.255, 0.0185, 0);
  b.add(cyl(0.040, 0.014, 40), 'machined', -0.215, 0, 0, 0, 0, PI / 2);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2; b.add(cyl(0.0045, 0.0006, 12), 'rubber', -0.2224, 0.030 * Math.cos(a), 0.030 * Math.sin(a), 0, 0, PI / 2); }
  return b.build();
}

// Origin at the gudgeon pin centre; rod hangs down to the big end at y = -rod.
export function addPistonRod(b, x, y, z, yaw, tilt = 0) {
  const at = M(x, y, z, 0, yaw, 0), T = (g, m, ...a) => b.addM(g, m, at.clone().multiply(M(...a)));
  const R = 0.0426, g = 0.0392;
  T(turned([[0.036, -0.030], [0.0418, -0.030], [R, -0.022], [R, 0.005], [g, 0.005], [g, 0.0085], [R, 0.0085], [R, 0.0125], [g, 0.0125], [g, 0.0145], [R, 0.0145], [R, 0.0190], [g, 0.0190], [g, 0.0210], [R, 0.0210], [0.0423, 0.0290], [0.0415, 0.030], [0.033, 0.030], [0.030, 0.0275], [0, 0.0275]], 48), 'castAlu', 0, 0, 0);
  T(bore(0.036, 0.028, 32), 'castAlu', 0, -0.016, 0);
  for (const [yy, h] of [[0.0197, 0.0013], [0.0135, 0.0014], [0.00675, 0.0026]]) T(turned([[0.0385, -h / 2], [0.0430, -h / 2], [0.0430, h / 2], [0.0385, h / 2]], 48), 'chrome', 0, yy, 0);
  T(cyl(0.0105, 0.0848, 24), 'machined', 0, -0.004, 0, PI / 2);
  for (const s of [-1, 1]) T(torus(0.0112, 0.0009, 24, 6), 'blackOxide', 0, -0.004, 0.0419 * s);
  // Connecting rod
  const rod = at.clone().multiply(M(0, -0.004, 0, 0, 0, tilt)), RT = (g2, m, ...a) => b.addM(g2, m, rod.clone().multiply(M(...a)));
  const L = I4.rod, ring = (r1, r2) => { const s = new THREE.Shape(); s.absarc(0, 0, r1, 0, PI * 2, false); s.holes.push(hole(0, 0, r2)); return s; };
  RT(ext(ring(0.0172, 0.0106), 0.024, 0.0015, 18), 'steel', 0, 0, 0);
  RT(ext(ring(0.036, 0.0252), 0.024, 0.0015, 24), 'steel', 0, -L, 0);
  RT(ext(poly([[-0.0085, -0.012], [-0.0135, -L + 0.03], [0.0135, -L + 0.03], [0.0085, -0.012]]), 0.007, 0), 'steel', 0, 0, 0);
  for (const s of [-1, 1]) {
    RT(ext(poly([[0.0065 * s, -0.012], [0.0105 * s, -0.012], [0.0165 * s, -L + 0.028], [0.0125 * s, -L + 0.028]]), 0.016, 0.001), 'steel', 0, 0, 0);
    RT(rbox(0.016, 0.040, 0.022, 0.003), 'steel', 0.0365 * s, -L, 0);
    RT(cyl(0.0052, 0.05, 14), 'blackOxide', 0.0375 * s, -L - 0.001, 0);
    RT(cyl(0.0078, 0.007, 6), 'blackOxide', 0.0375 * s, -L - 0.0245, 0);
  }
  RT(box(0.092, 0.0006, 0.0228), 'rubber', 0, -L, 0);
  RT(bore(0.0246, 0.0225, 32), 'copper', 0, -L, 0, PI / 2);
  return b;
}

export function buildFlywheel() {
  const b = new Builder(), N = 116, pts = [];
  for (let i = 0; i < N; i++) for (const [f, r] of [[0, 0.1395], [0.22, 0.1395], [0.36, 0.1455], [0.64, 0.1455], [0.78, 0.1395]]) {
    const a = ((i + f) / N) * PI * 2; pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  b.add(ext(poly(pts, [hole(0, 0, 0.128)]), 0.011, 0), 'steel', 0, 0.0085, 0, PI / 2);
  b.add(turned([[0.045, 0], [0.128, 0], [0.130, 0.002], [0.130, 0.018], [0.1285, 0.020], [0.116, 0.020]], 64), 'castIron');
  b.add(turned([[0.118, 0.020], [0.117, 0.0235], [0.070, 0.0235], [0.069, 0.017]], 64), 'machined');
  b.add(turned([[0.070, 0.017], [0.046, 0.017], [0.045, 0.015], [0.018, 0.015]], 48), 'castIron');
  b.add(bore(0.018, 0.015, 28), 'machined', 0, 0.0075, 0);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2; b.add(cyl(0.0058, 0.0008, 14), 'rubber', 0.030 * Math.cos(a), 0.0152, 0.030 * Math.sin(a)); }
  for (let i = 0; i < 9; i++) { const a = (i / 9) * PI * 2; b.add(cyl(0.0042, 0.0008, 12), 'rubber', 0.1235 * Math.cos(a), 0.0202, 0.1235 * Math.sin(a)); }
  return b.build();
}
