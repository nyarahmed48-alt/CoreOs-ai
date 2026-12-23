// Hand tools and instruments, modelled standing against the tool panel (facing +z).
import * as THREE from 'three';
import { Builder, PI, box, rbox, cyl, torus, turned, ext, poly, hole, pipe } from '../core/geo.js';

// Combination spanner, s = jaw size in metres. Hangs from its ring end, centred on x.
function spanner(b, s, x, top, z) {
  const L = s * 9.2 + 0.055, t = s * 0.36, y0 = top - s * 0.85;
  const ring = new THREE.Shape(); ring.absarc(0, 0, s * 0.84, 0, PI * 2, false);
  const p = new THREE.Path();
  for (let i = 0; i <= 24; i++) { const a = -(i / 24) * PI * 2, r = s * (i % 2 ? 0.53 : 0.585); p[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  ring.holes.push(p);
  b.add(ext(ring, t * 1.35, t * 0.18, 20), 'chrome', x, y0, z);
  const y1 = y0 - L + s, w = s * 0.62;
  b.add(ext(poly([[-w / 2, y0 - s * 0.78], [-w * 0.62, y1 + s * 0.8], [w * 0.62, y1 + s * 0.8], [w / 2, y0 - s * 0.78]]), t * 0.8, t * 0.22), 'chrome', x, 0, z);
  const R = s * 1.06, a0 = Math.asin(s / 2 / R), jaw = new THREE.Shape();
  jaw.absarc(0, 0, R, a0, PI * 2 - a0, false).lineTo(-s * 0.12, -s / 2).lineTo(-s * 0.42, 0).lineTo(-s * 0.12, s / 2).closePath();
  b.add(ext(jaw, t * 1.1, t * 0.18, 18), 'chrome', x, y1, z, 0, 0, -PI / 2 + 0.26);
  b.add(cyl(0.0028, 0.03, 10), 'blackOxide', x, y0 + s * 0.42, z - 0.006, PI / 2);
}
export function buildSpanners() {
  const b = new Builder();
  [8, 10, 11, 12, 13, 14, 16, 17, 19, 22, 24].forEach((mm, i) => spanner(b, mm / 1000, -0.30 + i * 0.054 + i * i * 0.0009, 0, 0));
  return b.build();
}

export function buildSockets() {
  const b = new Builder();
  b.add(rbox(0.52, 0.022, 0.012, 0.002), 'plasticRed', 0, 0, -0.004);
  [8, 10, 11, 12, 13, 14, 15, 16, 17, 19, 21, 24].forEach((mm, i) => {
    const s = mm / 1000, r = Math.max(0.0095, s * 0.70), x = -0.235 + i * 0.0405 + i * i * 0.0003;
    b.add(turned([[0.009, 0], [r, 0], [r, 0.016], [r * 0.95, 0.018], [r, 0.020], [r, 0.036], [r * 0.93, 0.038], [s * 0.56, 0.038], [s * 0.54, 0.024], [0, 0.024]], 26), 'chrome', x, 0, 0.002, PI / 2);
    b.add(cyl(s * 0.56, 0.0006, 6), 'blackOxide', x, 0, 0.0270, PI / 2);
  });
  // 1/2 inch ratchet below the rail
  const y = -0.085;
  b.add(ext(new THREE.Shape().absarc(0, 0, 0.0215, 0, PI * 2, false), 0.022, 0.003, 24), 'chrome', -0.13, y, 0.004);
  b.add(cyl(0.012, 0.004, 24), 'blackOxide', -0.13, y, 0.016, PI / 2);
  b.add(rbox(0.0127, 0.0127, 0.014, 0.0015), 'machined', -0.13, y, 0.021);
  b.add(rbox(0.09, 0.013, 0.011, 0.003), 'chrome', -0.07, y, 0.004);
  b.add(turned([[0, 0], [0.011, 0.001], [0.0145, 0.012], [0.0125, 0.05], [0.0145, 0.10], [0.010, 0.113], [0, 0.114]], 24), 'rubber', -0.028, y, 0.004, 0, 0, -PI / 2);
  // Extension bars
  for (const [x, l] of [[0.13, 0.07], [0.205, 0.045]]) {
    b.add(cyl(0.0065, l, 18), 'chrome', x, y, 0.004, 0, 0, PI / 2);
    b.add(cyl(0.0105, 0.022, 20), 'chrome', x - l / 2 - 0.008, y, 0.004, 0, 0, PI / 2);
    b.add(box(0.011, 0.0125, 0.0125), 'machined', x + l / 2 + 0.004, y, 0.004);
  }
  return b.build();
}

export function buildTorqueWrench() {
  const b = new Builder(), h = (a) => [0, 0, 0, 0, 0, -PI / 2].map((v, i) => v + (a[i] || 0));
  b.add(turned([[0, 0], [0.0095, 0], [0.0095, 0.30], [0, 0.30]], 24), 'chrome', ...h([-0.17]));
  b.add(turned([[0, 0], [0.013, 0], [0.0155, 0.006], [0.0155, 0.118], [0.0135, 0.126], [0, 0.126]], 24), 'blackOxide', ...h([0.125]));
  for (let i = 0; i < 15; i++) b.add(torus(0.0155, 0.0011, 24, 6), 'rubber', 0.138 + i * 0.0072, 0, 0, 0, PI / 2);
  b.add(cyl(0.012, 0.014, 20), 'plasticRed', 0.259, 0, 0, 0, 0, PI / 2);
  // Micrometer scale window and collar
  b.add(rbox(0.052, 0.008, 0.004, 0.001), 'white', 0.082, 0, 0.0085);
  for (let i = 0; i < 9; i++) b.add(box(0.0007, i % 2 ? 0.003 : 0.0055, 0.0002), 'rubber', 0.060 + i * 0.0055, 0, 0.0107);
  b.add(cyl(0.0135, 0.016, 24), 'machined', 0.117, 0, 0, 0, 0, PI / 2);
  b.add(ext(new THREE.Shape().absarc(0, 0, 0.022, 0, PI * 2, false), 0.024, 0.003, 24), 'chrome', -0.198, 0, 0);
  b.add(rbox(0.032, 0.017, 0.016, 0.003), 'chrome', -0.170, 0, 0);
  b.add(cyl(0.013, 0.003, 24), 'blackOxide', -0.198, 0, 0.0125, PI / 2);
  b.add(rbox(0.0127, 0.0127, 0.016, 0.0015), 'machined', -0.198, 0, 0.020);
  for (const x of [-0.12, 0.17]) b.add(pipe([[x, 0.012, -0.012], [x, -0.014, -0.010], [x, -0.016, 0.012], [x, -0.004, 0.018]], 0.0025, 8), 'steel');
  return b.build();
}

export function buildScrewdrivers() {
  const b = new Builder();
  b.add(rbox(0.36, 0.014, 0.036, 0.003), 'steel', 0, 0, 0.012);
  [[0.0032, 0.09, 'r'], [0.004, 0.11, 'r'], [0.005, 0.13, 'r'], [0.0036, 0.10, 'a'], [0.0045, 0.12, 'a'], [0.0055, 0.15, 'a']].forEach(([r, l, k], i) => {
    const x = -0.145 + i * 0.058, z = 0.014, s = 0.8 + r * 60, mat = k === 'r' ? 'plasticRed' : 'plasticAmber';
    b.add(turned([[0, 0], [0.0085 * s, 0.002], [0.0125 * s, 0.018], [0.0108 * s, 0.034], [0.0142 * s, 0.062], [0.0142 * s, 0.092], [0.009 * s, 0.104], [0, 0.106]], 10), mat, x, 0.008, z);
    b.add(cyl(0.0085 * s, 0.008, 20), 'rubber', x, 0.012, z);
    b.add(cyl(r, l, 14), 'chrome', x, 0.004 - l / 2, z);
    if (k === 'r') b.add(rbox(r * 3.2, 0.014, r * 0.7, 0.0004), 'blackOxide', x, -l - 0.001, z);
    else b.add(cyl(r, 0.012, 4, r * 0.25), 'blackOxide', x, -l - 0.001, z);
  });
  return b.build();
}

export function buildHammers() {
  const b = new Builder();
  const shaft = (x, l, mat = 'ash') => b.add(turned([[0, 0], [0.0135, 0.003], [0.016, 0.05], [0.0125, l * 0.55], [0.010, l - 0.05], [0.011, l], [0, l]], 18), mat, x, -l, 0.004);
  // Ball-pein
  shaft(-0.13, 0.31);
  b.add(turned([[0, 0], [0.0145, 0], [0.0155, 0.002], [0.0155, 0.018], [0.0115, 0.026], [0.0125, 0.05], [0.0115, 0.062], [0.0142, 0.074], [0.0142, 0.082], [0.0118, 0.092], [0.006, 0.098], [0, 0.099]], 28), 'steel', -0.182, -0.004, 0.004, 0, 0, -PI / 2);
  // Copper-faced
  shaft(0.0, 0.29);
  b.add(cyl(0.0165, 0.05, 28), 'blackOxide', 0.0, -0.004, 0.004, 0, 0, PI / 2);
  for (const s of [-1, 1]) b.add(cyl(0.0185, 0.028, 28), 'copper', 0.037 * s, -0.004, 0.004, 0, 0, PI / 2);
  // Rubber mallet
  shaft(0.145, 0.30);
  b.add(turned([[0, 0], [0.027, 0], [0.030, 0.004], [0.026, 0.045], [0.030, 0.086], [0.027, 0.09], [0, 0.09]], 30), 'rubber', 0.10, -0.004, 0.004, 0, 0, -PI / 2);
  for (const x of [-0.13, 0, 0.145]) for (const s of [-1, 1]) b.add(cyl(0.003, 0.05, 10), 'steel', x + 0.02 * s, -0.036, -0.004, PI / 2);
  return b.build();
}

export function buildMultimeter(displayMat, faceMat) {
  const b = new Builder();
  b.add(rbox(0.088, 0.030, 0.180, 0.010), 'plasticAmber', 0, 0.017, 0);
  b.add(rbox(0.074, 0.008, 0.164, 0.004), 'plastic', 0, 0.031, 0);
  b.add(turned([[0.020, 0], [0.0195, 0.007], [0.017, 0.008], [0, 0.008]], 30), 'blackOxide', 0, 0.035, 0.018);
  b.add(rbox(0.004, 0.004, 0.026, 0.001), 'white', 0, 0.0435, 0.018);
  for (const [x, m] of [[-0.022, 'plasticRed'], [0, 'rubber'], [0.022, 'plasticRed']]) {
    b.add(torus(0.0052, 0.0014, 18, 8), m, x, 0.0355, 0.068, PI / 2);
    b.add(cyl(0.004, 0.001, 14), 'rubber', x, 0.0353, 0.068);
  }
  for (let i = 0; i < 4; i++) b.add(rbox(0.012, 0.003, 0.007, 0.0015), 'plasticGrey', -0.024 + i * 0.016, 0.036, -0.017);
  // Test leads
  for (const [x, m, d] of [[0, 'rubber', 1], [0.022, 'plasticRed', -1]]) {
    b.add(cyl(0.006, 0.026, 14), m, x, 0.047, 0.068);
    b.add(pipe([[x, 0.060, 0.068], [x + 0.01, 0.070, 0.085], [x + 0.06, 0.012, 0.115], [0.12, 0.005, 0.05 * d], [0.15, 0.005, -0.06], [0.115, 0.007, -0.10 - 0.03 * d]], 0.0021, 8, 60), m);
    b.add(cyl(0.0045, 0.085, 12), m, 0.100, 0.007, -0.125 - 0.03 * d, 0, 0, PI / 2);
    b.add(cyl(0.0012, 0.018, 8), 'chrome', 0.048, 0.007, -0.125 - 0.03 * d, 0, 0, PI / 2);
  }
  const g = b.build();
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.072, 0.105), faceMat);
  face.rotation.x = -PI / 2; face.position.set(0, 0.03535, 0.018); g.add(face);
  const lcd = new THREE.Mesh(new THREE.PlaneGeometry(0.058, 0.032), displayMat);
  lcd.rotation.x = -PI / 2; lcd.position.set(0, 0.0357, -0.052); g.add(lcd);
  return g;
}

export function buildSoldering(displayMat) {
  const b = new Builder();
  b.add(rbox(0.13, 0.10, 0.15, 0.008), 'graphite', 0, 0.056, 0);
  b.add(rbox(0.118, 0.086, 0.004, 0.003), 'plastic', 0, 0.056, 0.0755);
  b.add(turned([[0.011, 0], [0.0105, 0.012], [0.009, 0.013], [0, 0.013]], 24), 'blackOxide', -0.03, 0.030, 0.0775, PI / 2);
  b.add(rbox(0.018, 0.012, 0.006, 0.002), 'plasticRed', 0.036, 0.030, 0.079);
  for (const x of [-0.05, 0.05]) for (const z of [-0.06, 0.06]) b.add(cyl(0.008, 0.008, 12), 'rubber', x, 0.004, z);
  // Stand, coil holder, sponge
  b.add(rbox(0.10, 0.014, 0.13, 0.004), 'blackOxide', 0.145, 0.007, 0.01);
  b.add(rbox(0.07, 0.010, 0.045, 0.004), 'plasticAmber', 0.145, 0.017, 0.045);
  const coil = [];
  for (let i = 0; i <= 90; i++) { const a = (i / 90) * PI * 2 * 9, r = 0.011 + 0.005 * (i / 90); coil.push([Math.cos(a) * r, i / 90 * 0.085, Math.sin(a) * r]); }
  b.add(pipe(coil, 0.0011, 6, 260), 'chrome', 0.145, 0.035, -0.035, 0.95, 0, 0);
  b.add(rbox(0.012, 0.04, 0.012, 0.002), 'steel', 0.145, 0.03, -0.045);
  // The iron resting in the coil
  const ax = Math.sin(0.95), ay = Math.cos(0.95), at = (d) => [0.145, 0.035 + ay * d, -0.035 + ax * d];
  b.rod(at(0.0), at(0.075), 0.0032, 'chrome');
  b.rod(at(-0.018), at(0.0), 0.0016, 'copper');
  b.rod(at(0.075), at(0.115), 0.0085, 'rubber', 20);
  b.rod(at(0.115), at(0.20), 0.0105, 'plasticBlue', 20);
  const e = at(0.20);
  b.add(pipe([e, [0.145, e[1] + 0.012, e[2] + 0.02], [0.11, 0.02, e[2] + 0.02], [0.03, 0.005, 0.13], [-0.03, 0.02, 0.095], [-0.045, 0.030, 0.078]], 0.0032, 8, 60), 'rubber');
  const g = b.build();
  const lcd = new THREE.Mesh(new THREE.PlaneGeometry(0.082, 0.034), displayMat);
  lcd.position.set(0, 0.074, 0.0778); g.add(lcd);
  return g;
}

export function buildPliers() {
  const b = new Builder();
  [['plasticRed', 0.050, 0.010], ['plasticBlue', 0.075, 0.006], ['plasticAmber', 0.036, 0.013]].forEach(([m, nose, w], i) => {
    const x = -0.10 + i * 0.10;
    for (const s of [-1, 1]) {
      b.add(ext(poly([[0, 0], [w * 1.5, 0.002], [w * 0.55, nose], [0.0004, nose]].map(([a, c]) => [a * s, c])), 0.010, 0.0012), 'steel', x + 0.0004 * s, 0.008, 0);
      b.add(pipe([[x + 0.003 * s, 0.0, 0], [x + 0.013 * s, -0.022, 0], [x + 0.024 * s, -0.060, 0], [x + 0.021 * s, -0.115, 0], [x + 0.025 * s, -0.140, 0]], 0.0068, 10, 40), m);
    }
    b.add(cyl(0.0135, 0.013, 26), 'steel', x, 0.0, 0, PI / 2); b.add(cyl(0.005, 0.015, 18), 'machined', x, 0.0, 0, PI / 2);
  });
  return b.build();
}

export function buildAdjustables() {
  const b = new Builder();
  [0.8, 1, 1.25].forEach((k, i) => {
    const x = -0.10 + i * 0.105, S = (p) => p.map(([a, c]) => [a * k, c * k]);
    b.add(ext(poly(S([[-0.010, -0.030], [-0.0125, -0.165], [0.0125, -0.165], [0.010, -0.030]])), 0.007 * k, 0.0015), 'chrome', x, 0, 0);
    b.add(cyl(0.0125 * k, 0.009 * k, 26), 'chrome', x, -0.165 * k, 0, PI / 2); b.add(cyl(0.005 * k, 0.0094 * k, 18), 'blackOxide', x, -0.165 * k, 0, PI / 2);
    b.add(ext(poly(S([[-0.012, -0.034], [0.012, -0.034], [0.027, -0.012], [0.027, -0.002], [-0.004, -0.002], [-0.004, 0.030], [-0.012, 0.030], [-0.021, 0.010], [-0.021, -0.012]])), 0.013 * k, 0.0015), 'chrome', x, 0, 0);
    b.add(ext(poly(S([[0.013, 0.0], [0.024, 0.0], [0.022, 0.026], [0.013, 0.028]])), 0.011 * k, 0.001), 'steel', x, 0, 0);
    for (let j = 0; j < 5; j++) b.add(cyl(0.0052 * k, 0.0014 * k, 16), 'steel', x + (0.006 + j * 0.0026) * k, -0.013 * k, 0.0035 * k, 0, 0, PI / 2);
  });
  return b.build();
}

export function buildHacksaw() {
  const b = new Builder();
  b.add(pipe([[-0.165, -0.060, 0], [-0.165, 0.028, 0], [-0.150, 0.045, 0], [0.110, 0.045, 0], [0.135, 0.030, 0], [0.150, -0.030, 0]], 0.0065, 12, 90), 'chrome');
  b.add(rbox(0.318, 0.0125, 0.0010, 0.0003), 'blackOxide', -0.008, -0.062, 0.004);
  b.add(rbox(0.318, 0.002, 0.0016, 0.0003), 'steel', -0.008, -0.0685, 0.004);
  for (const x of [-0.163, 0.147]) { b.add(rbox(0.018, 0.022, 0.012, 0.003), 'steel', x, -0.060, 0); b.add(cyl(0.003, 0.012, 10), 'chrome', x, -0.062, 0.006, PI / 2); }
  const s = new THREE.Shape();
  s.moveTo(0.142, 0.030).lineTo(0.172, 0.024).bezierCurveTo(0.205, 0.0, 0.215, -0.07, 0.200, -0.105).lineTo(0.168, -0.098).lineTo(0.150, -0.040).closePath();
  s.holes.push(hole(0.180, -0.03, 0.012));
  b.add(ext(s, 0.026, 0.005, 16), 'plasticRed', 0, 0, 0);
  return b.build();
}

export function buildClamps() {
  const b = new Builder();
  [0.75, 1, 1.3].forEach((k, i) => {
    const x = -0.19 + i * 0.155 + i * i * 0.012, c = new THREE.Shape();
    c.moveTo(-0.030 * k, 0).lineTo(0.040 * k, 0).lineTo(0.040 * k, -0.012 * k).lineTo(-0.014 * k, -0.017 * k).lineTo(-0.014 * k, -0.088 * k).lineTo(0.018 * k, -0.090 * k).lineTo(0.040 * k, -0.088 * k).lineTo(0.040 * k, -0.106 * k).lineTo(-0.024 * k, -0.106 * k).lineTo(-0.032 * k, -0.096 * k).closePath();
    b.add(ext(c, 0.012 * k, 0.0025), 'plasticBlue', x, 0, 0);
    b.add(cyl(0.0048 * k, 0.090 * k, 16), 'steel', x + 0.030 * k, -0.098 * k, 0);
    for (let j = 0; j < 14; j++) b.add(torus(0.0048 * k, 0.0007 * k, 16, 6), 'steel', x + 0.030 * k, (-0.112 - j * 0.0022) * k, 0, PI / 2);
    b.add(turned([[0, 0], [0.009 * k, 0], [0.010 * k, 0.006 * k], [0.005 * k, 0.010 * k], [0, 0.010 * k]].map((q) => q), 22), 'machined', x + 0.030 * k, -0.060 * k, 0);
    b.add(cyl(0.0026 * k, 0.048 * k, 12), 'steel', x + 0.030 * k, -0.138 * k, 0, 0, 0, PI / 2);
    for (const s of [-1, 1]) b.add(cyl(0.0042 * k, 0.005 * k, 14), 'steel', x + (0.030 + 0.024 * s) * k, -0.138 * k, 0, 0, 0, PI / 2);
  });
  return b.build();
}

export function buildCaliper() {
  const b = new Builder();
  b.add(rbox(0.235, 0.016, 0.0035, 0.0006), 'machined', 0.02, 0, 0);
  for (let i = 0; i <= 75; i++) b.add(box(0.00035, i % 5 ? 0.0032 : i % 10 ? 0.0046 : 0.006, 0.0002), 'rubber', -0.052 + i * 0.002, -0.005, 0.0019);
  b.add(ext(poly([[-0.098, 0.008], [-0.098, -0.008], [-0.092, -0.048], [-0.0875, -0.050], [-0.0875, 0.022], [-0.090, 0.024], [-0.094, 0.008]]), 0.0036, 0.0004), 'machined', 0, 0, 0);
  b.add(ext(poly([[-0.0675, 0.022], [-0.065, 0.024], [-0.060, 0.012], [-0.012, 0.012], [-0.012, -0.013], [-0.060, -0.013], [-0.063, -0.048], [-0.0675, -0.050]]), 0.0068, 0.0006), 'steel', 0, 0, 0);
  b.add(rbox(0.036, 0.0045, 0.0004, 0.0001), 'white', -0.036, -0.0092, 0.0036);
  for (let i = 0; i <= 10; i++) b.add(box(0.0003, i % 5 ? 0.0022 : 0.0036, 0.0002), 'rubber', -0.052 + i * 0.0032, -0.0085, 0.0039);
  b.add(cyl(0.0045, 0.006, 18), 'steel', -0.030, 0.0145, 0, 0, 0, 0); b.add(torus(0.0065, 0.002, 20, 8), 'steel', -0.018, -0.0155, 0.001);
  return b.build();
}
