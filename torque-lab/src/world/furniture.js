// Benches, storage and shop equipment. Each builder returns a group with its origin on the floor.
import * as THREE from 'three';
import { Builder, PI, box, rbox, cyl, tubeWall, torus, turned, ext, poly, hole, roundRect, pipe, contactPatch } from '../core/geo.js';
import { rng, canvasTexture } from '../core/textures.js';

export function buildWorkbench(W = 4.2, D = 0.75, H = 0.92) {
  const b = new Builder(), leg = 0.06;
  b.add(rbox(W, 0.055, D, 0.006), 'wood', 0, H - 0.0275, 0);
  const xs = [-W / 2 + 0.08, -0.7, 0.7, W / 2 - 0.08];
  for (const x of xs) {
    for (const z of [-D / 2 + 0.07, D / 2 - 0.07]) {
      b.add(rbox(leg, H - 0.055, leg, 0.005), 'green', x, (H - 0.055) / 2, z);
      b.add(rbox(0.10, 0.008, 0.10, 0.002), 'green', x, 0.004, z);
      b.bolt('hex', x + 0.035, 0.008, z + 0.035, [0, 1, 0], 0.016, 'steel');
    }
    b.add(rbox(leg * 0.9, 0.05, D - 0.18, 0.004), 'green', x, H - 0.085, 0);
    b.add(rbox(leg * 0.9, 0.05, D - 0.18, 0.004), 'green', x, 0.2, 0);
  }
  for (const z of [-D / 2 + 0.07, D / 2 - 0.07]) b.add(rbox(W - 0.16, 0.06, 0.03, 0.004), 'green', 0, H - 0.09, z);
  b.add(rbox(W - 0.14, 0.03, D - 0.12, 0.004), 'galv', 0, 0.24, 0);
  b.add(rbox(W, 0.09, 0.02, 0.003), 'wood', 0, H + 0.045, -D / 2 + 0.01);
  // Drawer pedestal
  b.add(rbox(0.62, 0.40, D - 0.1, 0.006), 'green', 1.03, 0.66, 0);
  for (let i = 0; i < 3; i++) {
    b.add(rbox(0.57, 0.118, 0.014, 0.004), 'green', 1.03, 0.535 + i * 0.127, D / 2 - 0.046);
    b.add(rbox(0.20, 0.014, 0.022, 0.004), 'steel', 1.03, 0.57 + i * 0.127, D / 2 - 0.032);
  }
  // Stock on the lower shelf
  const r = rng(4);
  const crate = (x, w, h, d, m) => {
    b.add(rbox(w, 0.012, d, 0.003), m, x, 0.262, 0);
    for (const s of [-1, 1]) { b.add(rbox(w, h, 0.01, 0.003), m, x, 0.256 + h / 2, s * d / 2); b.add(rbox(0.01, h, d, 0.003), m, x + s * w / 2, 0.256 + h / 2, 0); }
  };
  crate(-1.62, 0.46, 0.20, 0.42, 'plastic'); crate(-1.08, 0.46, 0.20, 0.42, 'plastic');
  for (let i = 0; i < 7; i++) b.add(turned([[0.02, 0], [0.032 + r() * 0.012, 0], [0.034, 0.03], [0.018, 0.034], [0.016, 0.06], [0, 0.06]], 20), i % 2 ? 'steel' : 'castIron', -1.76 + (i % 4) * 0.09, 0.27, -0.1 + Math.floor(i / 4) * 0.13);
  for (let i = 0; i < 4; i++) b.add(torus(0.05 + r() * 0.02, 0.008, 28, 8), 'rubber', -1.2 + (i % 2) * 0.15, 0.285 + i * 0.012, -0.08 + (i >> 1) * 0.15, PI / 2);
  oilCan(b, -0.38, 0.255, 0.05, 'plasticRed'); oilCan(b, -0.12, 0.255, -0.04, 'graphite'); oilCan(b, 0.14, 0.255, 0.06, 'plasticAmber');
  const g = b.build();
  g.add(contactPatch(W + 0.35, D + 0.45));
  return g;
}
function oilCan(b, x, y, z, m) {
  b.add(rbox(0.19, 0.24, 0.12, 0.018), m, x, y + 0.12, z);
  b.add(cyl(0.022, 0.03, 20), 'plastic', x + 0.055, y + 0.253, z);
  b.add(pipe([[x - 0.075, y + 0.235, z], [x - 0.07, y + 0.272, z], [x + 0.0, y + 0.272, z], [x + 0.012, y + 0.235, z]], 0.009, 8), m);
  b.add(rbox(0.13, 0.12, 0.002, 0.001), 'white', x, y + 0.11, z + 0.0605);
}

export function buildToolPanel(W = 4.2, H = 1.12) {
  const b = new Builder();
  b.add(rbox(W, H, 0.012, 0.003), 'peg', 0, 0, 0.022);
  for (const s of [-1, 1]) { b.add(rbox(0.03, H + 0.03, 0.045, 0.004), 'steel', s * W / 2, 0, 0.018); b.add(rbox(W + 0.03, 0.03, 0.045, 0.004), 'steel', 0, s * H / 2, 0.018); }
  for (const x of [-W / 6, W / 6]) b.add(rbox(0.012, H, 0.004, 0.001), 'steel', x, 0, 0.029);
  for (const x of [-2, -0.75, 0.75, 2]) for (const y of [-0.5, 0.5]) b.bolt('cap', x, y, 0.028, [0, 0, 1], 0.010, 'blackOxide');
  return b.build();
}

export function buildBenchLight(W = 3.6) {
  const b = new Builder();
  b.add(ext(poly([[-0.05, 0], [0.05, 0], [0.035, 0.045], [-0.035, 0.045]]), W, 0.002), 'white', 0, 0, 0, 0, PI / 2);
  b.add(box(W - 0.06, 0.008, 0.065), 'benchTube', 0, -0.003, 0);
  for (const x of [-W / 2 + 0.3, W / 2 - 0.3]) { b.add(rbox(0.03, 0.02, 0.34, 0.003), 'graphite', x, 0.055, -0.15); b.add(rbox(0.05, 0.10, 0.012, 0.003), 'graphite', x, 0.03, -0.325); }
  return b.build(new THREE.Group(), false);
}

// Engineer's bench vice. Returns the sliding jaw and screw so the game can move them.
export function buildVice() {
  const root = new THREE.Group(), fixed = new Builder(), slide = new Builder(), screw = new Builder();
  const jw = 0.13;
  fixed.add(turned([[0, 0], [0.085, 0], [0.088, 0.004], [0.088, 0.014], [0.066, 0.024], [0.058, 0.045], [0, 0.045]], 40), 'greenDark');
  for (let i = 0; i < 3; i++) { const a = (i / 3) * PI * 2 + 0.5; fixed.bolt('hex', Math.cos(a) * 0.077, 0.014, Math.sin(a) * 0.077, [0, 1, 0], 0.014, 'steel'); }
  fixed.add(rbox(0.088, 0.066, 0.20, 0.012), 'greenDark', 0, 0.078, -0.015);
  fixed.add(rbox(jw, 0.062, 0.052, 0.008), 'greenDark', 0, 0.135, -0.034);
  fixed.add(rbox(0.105, 0.012, 0.075, 0.004), 'steel', 0, 0.150, -0.085);
  fixed.add(rbox(jw, 0.030, 0.009, 0.001), 'machined', 0, 0.150, -0.0035);
  slide.add(rbox(0.054, 0.044, 0.24, 0.005), 'machined', 0, 0.082, -0.03);
  slide.add(rbox(0.092, 0.075, 0.046, 0.010), 'greenDark', 0, 0.092, 0.036);
  slide.add(rbox(jw, 0.058, 0.038, 0.008), 'greenDark', 0, 0.137, 0.030);
  slide.add(rbox(jw, 0.030, 0.009, 0.001), 'machined', 0, 0.150, 0.0065);
  for (const s of [-1, 1]) { slide.bolt('cap', 0.042 * s, 0.150, 0.049, [0, 0, 1], 0.008, 'blackOxide'); }
  screw.add(turned([[0, 0], [0.019, 0], [0.021, 0.004], [0.021, 0.030], [0.016, 0.034], [0, 0.034]], 28), 'machined', 0, 0, 0.060, PI / 2);
  screw.add(cyl(0.0065, 0.23, 16), 'chrome', 0, 0, 0.079, 0, 0, PI / 2);
  for (const s of [-1, 1]) screw.add(cyl(0.0105, 0.016, 18), 'chrome', 0.112 * s, 0, 0.079, 0, 0, PI / 2);
  fixed.build(root);
  const jaw = slide.build(new THREE.Group()), sc = screw.build(new THREE.Group());
  sc.position.y = 0.084; jaw.add(sc); root.add(jaw);
  return { group: root, jaw, screw: sc };
}

export function buildToolChest() {
  const root = new THREE.Group(), b = new Builder(), W = 1.18, D = 0.50, y0 = 0.15;
  const heights = [0.085, 0.085, 0.105, 0.125, 0.165, 0.215], gap = 0.008;
  const H = heights.reduce((a, h) => a + h + gap, 0) + 0.03, top = y0 + H;
  b.add(rbox(W, 0.022, D, 0.003), 'graphite', 0, y0 + 0.011, 0);
  b.add(rbox(W, H, 0.016, 0.003), 'graphite', 0, y0 + H / 2, -D / 2 + 0.008);
  for (const s of [-1, 1]) b.add(rbox(0.024, H, D, 0.004), 'graphite', s * (W / 2 - 0.012), y0 + H / 2, 0);
  b.add(rbox(W, 0.016, D, 0.003), 'graphite', 0, top - 0.008, 0);
  b.add(rbox(W + 0.03, 0.032, D + 0.03, 0.006), 'wood', 0, top + 0.016, 0);
  b.add(pipe([[-W / 2 - 0.004, top - 0.10, 0.17], [-W / 2 - 0.07, top - 0.10, 0.17], [-W / 2 - 0.07, top - 0.10, -0.17], [-W / 2 - 0.004, top - 0.10, -0.17]], 0.011, 12, 40), 'chrome');
  for (const x of [-W / 2 + 0.11, W / 2 - 0.11]) for (const z of [-0.16, 0.16]) {
    b.add(cyl(0.062, 0.034, 28), 'rubber', x, 0.062, z, 0, 0, PI / 2);
    b.add(cyl(0.036, 0.036, 24), 'plasticGrey', x, 0.062, z, 0, 0, PI / 2);
    for (const s of [-1, 1]) b.add(rbox(0.004, 0.09, 0.05, 0.001), 'galv', x + 0.024 * s, 0.092, z);
    b.add(rbox(0.09, 0.008, 0.09, 0.002), 'galv', x, 0.143, z);
  }
  b.build(root);
  const drawers = [];
  let y = top - 0.016 - gap;
  heights.forEach((h, i) => {
    y -= h;
    const d = new Builder(), w = W - 0.062, dd = D - 0.04, th = h - 0.012;
    d.add(rbox(W - 0.054, h, 0.018, 0.004), 'red', 0, h / 2, D / 2 - 0.004);
    d.add(rbox(W - 0.054, 0.016, 0.020, 0.005), 'steel', 0, h - 0.010, D / 2 + 0.012);
    d.add(box(w, 0.003, dd), 'galv', 0, 0.006, -0.01);
    for (const s of [-1, 1]) d.add(box(0.003, th * 0.8, dd), 'galv', s * w / 2, th * 0.4, -0.01);
    d.add(box(w, th * 0.8, 0.003), 'galv', 0, th * 0.4, -dd / 2 - 0.01);
    d.add(rbox(w - 0.01, 0.022, dd - 0.01, 0.002), 'foam', 0, 0.018, -0.01);
    fillDrawer(d, i, w, dd);
    const g = d.build(); g.position.y = y; root.add(g); drawers.push(g);
    y -= gap;
  });
  root.add(contactPatch(W + 0.3, D + 0.35));
  return { group: root, drawers, top: top + 0.032 };
}
function fillDrawer(d, i, w, dd) {
  const y = 0.029, x0 = -w / 2 + 0.06;
  if (i === 0) for (let k = 0; k < 14; k++) { // hex keys and picks laid front to back
    const l = 0.12 + k * 0.012, x = x0 + k * 0.073;
    d.add(cyl(0.0022 + k * 0.0003, l, 6), k % 2 ? 'blackOxide' : 'chrome', x, y + 0.003, 0.14 - l / 2, PI / 2);
    d.add(turned([[0, 0], [0.007, 0.001], [0.009, 0.02], [0.007, 0.07], [0, 0.071]], 14), k % 2 ? 'plasticAmber' : 'plasticRed', x, y + 0.004, 0.135, PI / 2);
  }
  if (i === 1) for (let r = 0; r < 3; r++) for (let k = 0; k < 16; k++) {
    const s = 0.008 + k * 0.0011, rr = s * 0.72;
    d.add(turned([[rr * 0.7, 0], [rr, 0], [rr, 0.018 + r * 0.004], [rr * 0.85, 0.02 + r * 0.004], [rr * 0.72, 0.02 + r * 0.004], [rr * 0.7, 0.01], [0, 0.01]], 18), r === 2 ? 'blackOxide' : 'chrome', x0 + k * 0.065, y, 0.14 - r * 0.12);
  }
  if (i === 2) for (let k = 0; k < 9; k++) { // pliers
    const x = x0 + 0.03 + k * 0.115;
    for (const s of [-1, 1]) {
      d.add(pipe([[x, y + 0.008, -0.03], [x + 0.014 * s, y + 0.008, 0.02], [x + 0.020 * s, y + 0.008, 0.14]], 0.0072, 8), ['plasticRed', 'plasticBlue', 'plasticAmber'][k % 3]);
      d.add(rbox(0.008, 0.009, 0.055, 0.002), 'steel', x + 0.0045 * s, y + 0.007, -0.066, 0, 0.06 * s);
    }
    d.add(cyl(0.011, 0.013, 18), 'steel', x, y + 0.007, -0.032);
  }
  if (i === 3) for (let k = 0; k < 6; k++) { // bearings and seals in rows
    for (let r = 0; r < 2; r++) {
      const x = x0 + 0.05 + k * 0.17, z = 0.09 - r * 0.18, R = 0.036 + k * 0.004;
      d.add(turned([[R * 0.86, 0], [R, 0], [R, 0.018], [R * 0.86, 0.018]], 30), 'chrome', x, y, z);
      d.add(turned([[R * 0.5, 0], [R * 0.62, 0], [R * 0.62, 0.018], [R * 0.5, 0.018]], 30), 'chrome', x, y, z);
      d.add(turned([[R * 0.62, 0.015], [R * 0.86, 0.015]].reverse(), 30), r ? 'rubber' : 'brass', x, y, z);
    }
  }
  if (i >= 4) {
    const m = i === 4 ? 0.075 : 0.12;
    for (let k = 0; k < 5; k++) {
      const x = x0 + 0.08 + k * 0.205;
      d.add(rbox(0.17, m, 0.30, 0.004), ['ash', 'plasticGrey', 'plasticBlue', 'ash', 'graphite'][(k + i) % 5], x, y + m / 2, 0);
      d.add(rbox(0.10, 0.001, 0.06, 0.0004), 'white', x, y + m + 0.0005, 0.06);
    }
  }
}

export function buildShelving(W = 1.9, D = 0.5, H = 2.0) {
  const b = new Builder(), r = rng(21);
  for (const x of [-W / 2, W / 2]) for (const z of [-D / 2, D / 2]) b.add(rbox(0.045, H, 0.045, 0.003), 'greenDark', x, H / 2, z);
  const ys = [0.18, 0.72, 1.24, 1.76];
  for (const y of ys) { b.add(rbox(W + 0.03, 0.035, D + 0.03, 0.004), 'galv', 0, y, 0); }
  // Bins
  const bin = (x, y, z, m, w = 0.17, h = 0.13, d = 0.28) => {
    b.add(ext(poly([[-d / 2, 0], [d / 2, 0], [d / 2, h * 0.5], [d / 2 - 0.05, h], [-d / 2, h]]), w, 0.004), m, x, y, z, 0, -PI / 2);
    b.add(rbox(w - 0.02, 0.004, d - 0.09, 0.001), 'plastic', x, y + h + 0.0005, z - 0.03);
    b.add(rbox(w * 0.6, 0.028, 0.002, 0.0006), 'white', x, y + 0.035, z + d / 2 + 0.001);
  };
  for (let i = 0; i < 9; i++) bin(-W / 2 + 0.14 + i * 0.202, ys[2] + 0.018, 0.08, i % 3 === 2 ? 'plasticAmber' : 'plasticBlue');
  for (let i = 0; i < 9; i++) bin(-W / 2 + 0.14 + i * 0.202, ys[2] + 0.152, 0.06, i % 4 === 1 ? 'plasticRed' : 'plasticBlue');
  // Oil, belts, boxes
  for (let i = 0; i < 5; i++) oilCan(b, -W / 2 + 0.16 + i * 0.215, ys[1] + 0.018, 0.06, ['plasticRed', 'plasticRed', 'graphite', 'plasticAmber', 'graphite'][i]);
  for (let i = 0; i < 3; i++) b.add(torus(0.10 + i * 0.012, 0.009, 40, 8), 'rubber', 0.38, ys[1] + 0.03 + i * 0.020, 0, PI / 2);
  for (let i = 0; i < 2; i++) b.add(rbox(0.26, 0.16, 0.34, 0.004), 'ash', 0.70, ys[1] + 0.098 + i * 0.162, 0, 0, (r() - 0.5) * 0.14);
  // Heavy items at the bottom: brake discs and a copper wire drum
  for (let i = 0; i < 4; i++) {
    b.add(turned([[0.075, 0], [0.14, 0], [0.14, 0.022], [0.075, 0.022]], 44), 'machined', -0.68, ys[0] + 0.018 + i * 0.045, 0);
    b.add(turned([[0.03, 0.0], [0.08, 0.0], [0.08, 0.04], [0.03, 0.04]], 32), 'castIron', -0.68, ys[0] + 0.018 + i * 0.045, 0);
  }
  for (const s of [-1, 1]) b.add(cyl(0.15, 0.012, 40), 'ash', -0.2 + 0.09 * s, ys[0] + 0.168, 0, 0, 0, PI / 2);
  for (let i = 0; i < 12; i++) b.add(torus(0.118, 0.0075, 40, 8), 'copper', -0.2 - 0.077 + i * 0.014, ys[0] + 0.168, 0, 0, PI / 2);
  b.add(rbox(0.52, 0.30, 0.40, 0.012), 'plastic', 0.45, ys[0] + 0.168, 0); b.add(rbox(0.54, 0.03, 0.42, 0.008), 'plasticAmber', 0.45, ys[0] + 0.33, 0);
  // Top: cartons
  [[-0.62, 0.36, 0.22], [-0.2, 0.32, 0.28], [0.25, 0.42, 0.18], [0.68, 0.30, 0.24]].forEach(([x, w, h]) => b.add(rbox(w, h, 0.36, 0.004), 'ash', x, ys[3] + 0.018 + h / 2, 0, 0, (r() - 0.5) * 0.12));
  const g = b.build();
  g.add(contactPatch(W + 0.3, D + 0.4));
  return g;
}

export function buildCompressor() {
  const b = new Builder(), y = 0.42;
  const end = (s) => b.add(turned([[0.19, 0], [0.186, 0.03], [0.165, 0.062], [0.12, 0.088], [0.06, 0.099], [0, 0.101]], 40), 'green', 0.46 * s, y, 0, 0, 0, -PI / 2 * s);
  b.add(tubeWall(0.19, 0.92, 40), 'green', 0, y, 0, 0, 0, PI / 2); end(1); end(-1);
  for (const x of [-0.46, 0.46]) b.add(torus(0.19, 0.004, 40, 8), 'green', x, y, 0, 0, PI / 2);
  for (const s of [-1, 1]) { b.add(rbox(0.05, 0.24, 0.04, 0.004), 'graphite', 0.36, 0.13, 0.13 * s); b.add(cyl(0.03, 0.02, 20), 'rubber', 0.36, 0.01, 0.13 * s); }
  for (const s of [-1, 1]) { b.add(cyl(0.11, 0.05, 32), 'rubber', -0.36, 0.11, 0.2 * s, PI / 2); b.add(cyl(0.06, 0.055, 24), 'galv', -0.36, 0.11, 0.2 * s, PI / 2); }
  b.rod([-0.36, 0.11, -0.2], [-0.36, 0.11, 0.2], 0.012, 'steel');
  b.add(rbox(0.82, 0.012, 0.28, 0.003), 'graphite', 0, 0.625, 0);
  // Pump: crankcase, two finned cylinders in a V
  b.add(rbox(0.20, 0.17, 0.18, 0.02), 'castIron', -0.22, 0.715, 0);
  for (const s of [-1, 1]) {
    const tilt = 0.55 * s, m = new THREE.Matrix4().makeTranslation(-0.22, 0.76, 0).multiply(new THREE.Matrix4().makeRotationZ(-tilt));
    const at = (g, mat, yy) => b.addM(g, mat, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, yy, 0)));
    at(cyl(0.045, 0.16, 28), 'castIron', 0.10);
    for (let i = 0; i < 9; i++) at(rbox(0.13, 0.004, 0.13, 0.0015), 'castAlu', 0.05 + i * 0.013);
    at(rbox(0.12, 0.035, 0.12, 0.006), 'castAlu', 0.185);
    for (const px of [-1, 1]) for (const pz of [-1, 1]) at(cyl(0.007, 0.01, 6), 'steel', 0.206);
  }
  b.add(pipe([[-0.36, 0.93, 0.0], [-0.22, 1.0, 0.03], [-0.07, 0.93, 0.0], [0.02, 0.80, 0.05], [0.04, 0.62, 0.06]], 0.010, 10), 'copper');
  // Motor
  b.add(cyl(0.085, 0.24, 36), 'graphite', 0.24, 0.735, -0.02, PI / 2);
  for (let i = 0; i < 26; i++) { const a = (i / 26) * PI * 2; b.add(box(0.004, 0.014, 0.20), 'graphite', 0.24 + Math.cos(a) * 0.090, 0.735 + Math.sin(a) * 0.090, -0.02, 0, 0, a - PI / 2); }
  b.add(rbox(0.09, 0.05, 0.11, 0.006), 'graphite', 0.24, 0.84, -0.02);
  // Belt guard
  const guard = roundRect(0.72, 0.26, 0.125);
  b.add(ext(guard, 0.05, 0.004, 20), 'yellow', 0.01, 0.755, 0.145);
  for (let i = -6; i <= 6; i++) b.add(rbox(0.012, 0.15, 0.003, 0.001), 'rubber', 0.01 + i * 0.04, 0.755, 0.1705);
  // Gauge and outlet
  b.rod([0.40, 0.60, 0.09], [0.40, 0.73, 0.09], 0.008, 'brass');
  b.add(turned([[0, 0], [0.036, 0], [0.038, 0.004], [0.038, 0.018], [0.034, 0.018], [0.034, 0.014], [0, 0.014]], 30), 'chrome', 0.40, 0.76, 0.082, PI / 2);
  const g = b.build();
  const face = canvasTexture(256, 256, (c) => {
    c.fillStyle = '#f2f3ee'; c.fillRect(0, 0, 256, 256); c.translate(128, 128); c.strokeStyle = '#1c2226'; c.lineWidth = 5;
    for (let i = 0; i <= 12; i++) { const a = PI * 0.75 + (i / 12) * PI * 1.5; c.beginPath(); c.moveTo(Math.cos(a) * 112, Math.sin(a) * 112); c.lineTo(Math.cos(a) * (i % 2 ? 98 : 88), Math.sin(a) * (i % 2 ? 98 : 88)); c.stroke(); }
    c.fillStyle = '#1c2226'; c.font = '600 34px Arial'; c.textAlign = 'center'; c.fillText('bar', 0, 66);
    c.strokeStyle = '#b3372b'; c.lineWidth = 8; const a = PI * 0.75 + (8 / 12) * PI * 1.5; c.beginPath(); c.moveTo(Math.cos(a) * -22, Math.sin(a) * -22); c.lineTo(Math.cos(a) * 92, Math.sin(a) * 92); c.stroke();
    c.beginPath(); c.arc(0, 0, 12, 0, 7); c.fill();
  });
  const f = new THREE.Mesh(new THREE.CircleGeometry(0.034, 28), new THREE.MeshStandardMaterial({ map: face, roughness: 0.35 }));
  f.position.set(0.40, 0.76, 0.0962); g.add(f);
  g.add(contactPatch(1.5, 0.75));
  return g;
}

export function buildDrums() {
  const b = new Builder();
  const drum = (x, z, m) => {
    b.add(turned([[0, 0.012], [0.27, 0.012], [0.285, 0], [0.292, 0.006], [0.286, 0.02], [0.286, 0.28], [0.296, 0.292], [0.296, 0.308], [0.286, 0.32], [0.286, 0.57], [0.296, 0.582], [0.296, 0.598], [0.286, 0.61], [0.286, 0.865], [0.293, 0.875], [0.293, 0.886], [0.280, 0.886], [0.276, 0.870], [0, 0.870]], 48), m, x, 0, z);
    b.add(cyl(0.035, 0.012, 24), 'steel', x + 0.17, 0.876, z); b.add(cyl(0.018, 0.012, 20), 'steel', x - 0.17, 0.876, z);
  };
  drum(-0.31, 0, 'plasticBlue'); drum(0.31, 0.04, 'graphite');
  // Lever pump in the blue drum
  b.add(cyl(0.022, 0.30, 20), 'galv', -0.48, 1.02, 0); b.add(cyl(0.034, 0.07, 24), 'red', -0.48, 1.19, 0);
  b.add(pipe([[-0.48, 1.16, 0], [-0.44, 1.18, 0.08], [-0.43, 1.12, 0.17], [-0.43, 1.02, 0.18]], 0.012, 10), 'galv');
  b.rod([-0.48, 1.22, 0], [-0.64, 1.34, 0], 0.008, 'steel'); b.add(cyl(0.014, 0.09, 16), 'plastic', -0.665, 1.358, 0, 0, 0, 0.93);
  const g = b.build();
  g.add(contactPatch(0.85, 0.85, -0.31, 0)); g.add(contactPatch(0.85, 0.85, 0.31, 0.04));
  return g;
}

export function buildElectronicsBench(W = 2.3, D = 0.78, H = 0.90) {
  const b = new Builder();
  b.add(rbox(W, 0.035, D, 0.005), 'white', 0, H - 0.0175, 0);
  b.add(rbox(1.35, 0.004, 0.56, 0.0015), 'plasticBlue', -0.10, H + 0.002, 0.08);
  for (const x of [-W / 2 + 0.05, W / 2 - 0.05]) for (const z of [-D / 2 + 0.05, D / 2 - 0.08]) b.add(rbox(0.05, H - 0.035, 0.05, 0.004), 'plasticGrey', x, (H - 0.035) / 2, z);
  for (const x of [-W / 2 + 0.05, W / 2 - 0.05]) { b.add(rbox(0.04, 0.04, D - 0.16, 0.004), 'plasticGrey', x, H - 0.06, 0); b.add(rbox(0.04, 1.0, 0.04, 0.004), 'plasticGrey', x, H + 0.5, -D / 2 + 0.05); }
  b.add(rbox(W - 0.1, 0.04, 0.04, 0.004), 'plasticGrey', 0, 0.28, -D / 2 + 0.05);
  // Riser shelf, small-parts cabinet, power rail
  b.add(rbox(W, 0.025, 0.28, 0.004), 'white', 0, H + 0.62, -D / 2 + 0.16);
  b.add(rbox(1.5, 0.06, 0.045, 0.006), 'galv', 0, H + 0.13, -D / 2 + 0.05);
  for (let i = 0; i < 9; i++) { b.add(rbox(0.05, 0.05, 0.004, 0.002), 'white', -0.64 + i * 0.16, H + 0.13, -D / 2 + 0.075); for (const q of [[0, 0.012], [-0.009, -0.009], [0.009, -0.009]]) b.add(box(0.005, 0.008, 0.001), 'rubber', -0.64 + i * 0.16 + q[0], H + 0.13 + q[1], -D / 2 + 0.0775); }
  const cx = 0.62, cy = H + 0.635;
  b.add(rbox(0.92, 0.40, 0.17, 0.005), 'graphite', cx, cy + 0.20, -D / 2 + 0.13);
  for (let r = 0; r < 7; r++) for (let c = 0; c < 10; c++) {
    const x = cx - 0.405 + c * 0.09, y = cy + 0.035 + r * 0.055;
    b.add(rbox(0.082, 0.047, 0.010, 0.002), r > 4 ? 'plasticAmber' : (r + c) % 5 === 0 ? 'plasticRed' : 'plasticBlue', x, y, -D / 2 + 0.219);
    b.add(rbox(0.022, 0.008, 0.012, 0.002), 'white', x, y - 0.008, -D / 2 + 0.227);
  }
  // Wire reels on the shelf
  ['plasticRed', 'rubber', 'plasticBlue', 'plasticAmber', 'greenDark'].forEach((m, i) => {
    const x = -0.95 + i * 0.16;
    for (const s of [-1, 1]) b.add(cyl(0.062, 0.005, 30), 'plasticGrey', x + 0.028 * s, cy + 0.062, -D / 2 + 0.16, 0, 0, PI / 2);
    b.add(cyl(0.047, 0.052, 30), m, x, cy + 0.062, -D / 2 + 0.16, 0, 0, PI / 2);
  });
  // Drawer unit under the bench
  b.add(rbox(0.44, 0.58, 0.60, 0.006), 'plasticGrey', 0.80, 0.33, 0.02);
  for (let i = 0; i < 4; i++) { b.add(rbox(0.41, 0.125, 0.012, 0.004), 'white', 0.80, 0.115 + i * 0.136, 0.325); b.add(rbox(0.14, 0.010, 0.018, 0.003), 'steel', 0.80, 0.15 + i * 0.136, 0.337); }
  const g = b.build();
  g.add(contactPatch(W + 0.3, D + 0.4));
  return g;
}

export function buildStool() {
  const b = new Builder();
  b.add(turned([[0, 0.60], [0.16, 0.60], [0.175, 0.612], [0.175, 0.645], [0.16, 0.662], [0, 0.668]], 40), 'rubber');
  b.add(cyl(0.024, 0.30, 24), 'chrome', 0, 0.46, 0); b.add(cyl(0.034, 0.22, 24), 'blackOxide', 0, 0.25, 0);
  b.add(torus(0.17, 0.010, 48, 10), 'chrome', 0, 0.27, 0, PI / 2);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2, c = Math.cos(a), s = Math.sin(a);
    b.rod([0, 0.13, 0], [c * 0.27, 0.075, s * 0.27], 0.017, 'blackOxide');
    b.rod([c * 0.03, 0.27, s * 0.03], [c * 0.165, 0.27, s * 0.165], 0.006, 'chrome');
    b.add(cyl(0.028, 0.032, 20), 'rubber', c * 0.27, 0.028, s * 0.27, PI / 2, a);
    b.add(cyl(0.008, 0.05, 12), 'steel', c * 0.27, 0.058, s * 0.27);
  }
  const g = b.build(); g.add(contactPatch(0.75, 0.75)); return g;
}

export function buildExtinguisher() {
  const b = new Builder();
  b.add(turned([[0, 0], [0.074, 0], [0.080, 0.008], [0.080, 0.36], [0.072, 0.405], [0.045, 0.435], [0.022, 0.445], [0.022, 0.47], [0, 0.47]], 40), 'red');
  b.add(rbox(0.09, 0.13, 0.002, 0.001), 'white', 0, 0.22, 0.0805);
  b.add(cyl(0.018, 0.04, 20), 'brass', 0, 0.485, 0);
  for (const s of [0, 1]) b.add(rbox(0.022, 0.007, 0.12, 0.003), s ? 'blackOxide' : 'steel', 0, 0.505 + s * 0.026, 0.035, -0.1 - s * 0.16);
  b.add(cyl(0.017, 0.012, 22), 'chrome', 0.026, 0.485, 0, 0, 0, PI / 2);
  b.add(pipe([[-0.02, 0.485, 0], [-0.09, 0.47, 0.03], [-0.112, 0.32, 0.05], [-0.10, 0.17, 0.04]], 0.0095, 10), 'rubber');
  b.add(turned([[0.009, 0], [0.019, -0.10], [0.017, -0.10], [0.008, 0]].reverse(), 22), 'plastic', -0.10, 0.17, 0.04);
  b.add(rbox(0.05, 0.30, 0.012, 0.003), 'galv', 0, 0.26, -0.088); b.add(torus(0.082, 0.004, 36, 8), 'galv', 0, 0.30, 0, PI / 2);
  return b.build();
}

export function buildClock() {
  const g = new THREE.Group(), b = new Builder();
  b.add(turned([[0, 0], [0.165, 0], [0.170, 0.006], [0.170, 0.036], [0.158, 0.040], [0.156, 0.028]], 56), 'blackOxide', 0, 0, 0, PI / 2);
  b.build(g);
  const t = canvasTexture(512, 512, (c) => {
    c.fillStyle = '#f4f5f1'; c.fillRect(0, 0, 512, 512); c.translate(256, 256); c.fillStyle = '#18212a'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let i = 0; i < 60; i++) { c.save(); c.rotate((i / 60) * PI * 2); c.fillRect(i % 5 ? -2 : -5, -238, i % 5 ? 4 : 10, i % 5 ? 14 : 30); c.restore(); }
    c.font = '700 54px Bahnschrift, "DIN Alternate", Arial, sans-serif';
    for (let i = 1; i <= 12; i++) { const a = (i / 12) * PI * 2; c.fillText(String(i), Math.sin(a) * 172, -Math.cos(a) * 172); }
  });
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.157, 48), new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }));
  face.position.z = 0.029; g.add(face);
  const hand = (w, l, z, m) => { const h = new THREE.Group(), q = new Builder(); q.add(box(w, l, 0.002), m, 0, l / 2 - 0.02, 0); q.build(h, false); h.position.z = z; g.add(h); return h; };
  const hands = [hand(0.010, 0.10, 0.032, 'rubber'), hand(0.007, 0.145, 0.035, 'rubber'), hand(0.003, 0.155, 0.038, 'plasticRed')];
  return { group: g, hands };
}

export function buildEngineStand() {
  const root = new THREE.Group(), b = new Builder(), Y = 1.0, px = -0.55;
  // T-base on castors
  b.add(rbox(1.24, 0.075, 0.075, 0.006), 'red', -0.02, 0.135, 0);
  b.add(rbox(0.085, 0.075, 0.84, 0.006), 'red', px - 0.05, 0.135, 0);
  b.add(rbox(0.075, 0.07, 0.46, 0.006), 'red', 0.56, 0.135, 0);
  for (const [x, z] of [[px - 0.05, 0.37], [px - 0.05, -0.37], [0.56, 0.19], [0.56, -0.19]]) {
    b.add(cyl(0.048, 0.03, 30), 'rubber', x, 0.048, z, PI / 2); b.add(cyl(0.026, 0.034, 24), 'steel', x, 0.048, z, PI / 2);
    for (const s of [-1, 1]) b.add(rbox(0.045, 0.062, 0.004, 0.001), 'steel', x, 0.068, z + 0.021 * s);
    b.add(rbox(0.07, 0.006, 0.07, 0.001), 'steel', x, 0.0975, z);
    for (const s of [-1, 1]) b.bolt('hex', x + 0.025 * s, 0.1725, z, [0, 1, 0], 0.012, 'steel');
  }
  // Post, gusset, bearing housing
  b.add(rbox(0.085, Y - 0.10, 0.085, 0.006), 'red', px - 0.05, 0.17 + (Y - 0.24) / 2, 0);
  b.add(ext(poly([[0, 0], [0.24, 0], [0, 0.30]]), 0.010, 0.002), 'red', px - 0.01, 0.172, 0);
  b.add(cyl(0.052, 0.20, 36), 'red', px - 0.02, Y, 0, 0, 0, PI / 2);
  for (const s of [-1, 1]) b.add(torus(0.052, 0.005, 36, 8), 'red', px - 0.02 + s * 0.098, Y, 0, 0, PI / 2);
  // Worm gearbox with crank handle
  b.add(rbox(0.09, 0.13, 0.13, 0.012), 'graphite', px - 0.16, Y, 0.0);
  b.add(cyl(0.040, 0.012, 28), 'machined', px - 0.21, Y, 0, 0, 0, PI / 2);
  for (const [y, z] of [[0.045, 0.045], [-0.045, 0.045], [0.045, -0.045], [-0.045, -0.045]]) b.bolt('cap', px - 0.205, Y + y, z, [-1, 0, 0], 0.010, 'steel');
  b.add(cyl(0.012, 0.06, 18), 'steel', px - 0.16, Y + 0.045, 0.09, PI / 2);
  // Drip tray with a film of old oil
  b.add(rbox(0.62, 0.006, 0.46, 0.002), 'galv', 0.02, 0.012, 0.0);
  for (const s of [-1, 1]) { b.add(rbox(0.62, 0.035, 0.006, 0.002), 'galv', 0.02, 0.026, 0.23 * s); b.add(rbox(0.006, 0.035, 0.46, 0.002), 'galv', 0.02 + 0.31 * s, 0.026, 0); }
  b.build(root);
  const h = new Builder(); // hand crank, turns with the gearbox input
  h.add(rbox(0.018, 0.13, 0.010, 0.003), 'steel', 0, 0.055, 0); h.add(cyl(0.013, 0.02, 18), 'steel', 0, 0, 0, PI / 2);
  h.add(turned([[0, 0], [0.012, 0.002], [0.015, 0.03], [0.012, 0.075], [0, 0.077]], 20), 'plastic', 0, 0.11, 0.006, PI / 2);
  const handle = h.build(); handle.position.set(px - 0.16, Y + 0.045, 0.122); root.add(handle);
  // Rotating head: faceplate and four adjustable arms
  const head = new THREE.Group(); head.position.set(0, Y, 0); root.add(head);
  const r = new Builder();
  r.add(cyl(0.040, 0.10, 32), 'machined', px + 0.05, 0, 0, 0, 0, PI / 2);
  const plate = roundRect(0.26, 0.26, 0.03); plate.holes.push(hole(0, 0, 0.02));
  for (const a of [0.785, 2.356, 3.927, 5.498]) plate.holes.push(hole(Math.cos(a) * 0.075, Math.sin(a) * 0.075, 0.012));
  r.add(ext(plate, 0.018, 0.002, 20), 'red', px + 0.105, 0, 0, 0, PI / 2);
  for (const [y, z] of [[0.115, 0.075], [0.115, -0.075], [-0.085, 0.125], [-0.085, -0.125]]) {
    const y0 = y * 0.75, z0 = z * 0.75;
    r.rod([px + 0.112, y0, z0], [-0.336, y, z], 0.016, 'steel', 20);
    r.bolt('hex', px + 0.114, y0, z0 * 1.0, [-1, 0, 0], 0.024, 'steel');
    r.add(cyl(0.021, 0.022, 24), 'steel', -0.336, y, z, 0, 0, PI / 2);
    r.bolt('hex', -0.312, y, z, [1, 0, 0], 0.014, 'steel', y);
  }
  r.build(head);
  root.add(contactPatch(1.0, 0.62, 0.02, 0)); root.add(contactPatch(1.5, 0.3, 0, 0)); root.add(contactPatch(0.3, 1.0, px - 0.05, 0));
  return { group: root, head, handle, mount: { x: -0.096, y: -0.07 } };
}

export function buildCrane(y = 3.55) {
  const root = new THREE.Group(), b = new Builder(), L = 11.9;
  // I-beam runway with wall brackets
  for (const s of [-1, 1]) b.add(rbox(L, 0.012, 0.12, 0.003), 'yellow', 0, y + 0.094 * s, 0);
  b.add(box(L, 0.18, 0.008), 'yellow', 0, y, 0);
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) b.add(box(0.008, 0.176, 0.052), 'yellow', -5.6 + i * 1.4, y, 0.030 * s);
  for (const s of [-1, 1]) {
    b.add(rbox(0.02, 0.36, 0.26, 0.004), 'graphite', 5.985 * s, y - 0.05, 0);
    for (const yy of [-0.17, 0.08]) for (const z of [-0.1, 0.1]) b.bolt('hex', 5.973 * s, y + yy, z, [-s, 0, 0], 0.024, 'steel');
    b.add(rbox(0.05, 0.14, 0.10, 0.006), 'rubber', (s > 0 ? 2.45 : -4.15), y - 0.03, 0);
  }
  b.build(root);
  const plate = canvasTexture(512, 96, (g, w, h) => { g.fillStyle = '#e2a713'; g.fillRect(0, 0, w, h); g.fillStyle = '#17212b'; g.font = '700 70px Bahnschrift, "DIN Alternate", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('SWL 1000 kg', w / 2, h / 2 + 4); });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.115), new THREE.MeshStandardMaterial({ map: plate, roughness: 0.45 }));
  sign.position.set(0.75, y, 0.0585); root.add(sign);
  // Trolley and electric chain hoist
  const trolley = new THREE.Group(); trolley.position.y = y; root.add(trolley);
  const t = new Builder();
  for (const s of [-1, 1]) {
    t.add(rbox(0.26, 0.19, 0.012, 0.004), 'graphite', 0, -0.075, 0.078 * s);
    for (const x of [-0.08, 0.08]) { t.add(cyl(0.034, 0.022, 28), 'machined', x, -0.052, 0.050 * s, PI / 2); t.bolt('hex', x, -0.052, 0.084 * s, [0, 0, s], 0.018, 'steel'); }
  }
  t.rod([0, -0.145, -0.085], [0, -0.145, 0.085], 0.012, 'steel');
  t.add(rbox(0.05, 0.07, 0.05, 0.006), 'steel', 0, -0.165, 0);
  t.add(rbox(0.20, 0.17, 0.17, 0.02), 'yellow', 0, -0.275, 0);
  t.add(cyl(0.078, 0.17, 32), 'graphite', 0.175, -0.275, 0, 0, 0, PI / 2);
  for (let i = 0; i < 18; i++) { const a = (i / 18) * PI * 2; t.add(box(0.15, 0.012, 0.004), 'graphite', 0.175, -0.275 + Math.sin(a) * 0.082, Math.cos(a) * 0.082, -a + PI / 2); }
  t.add(rbox(0.09, 0.14, 0.14, 0.012), 'graphite', -0.14, -0.275, 0);
  t.add(turned([[0, 0], [0.05, 0], [0.062, 0.10], [0.055, 0.10]], 26), 'plastic', 0.05, -0.47, -0.02);
  // Pendant control
  t.add(pipe([[-0.14, -0.34, 0.04], [-0.15, -0.8, 0.05], [-0.14, -1.35, 0.05]], 0.007, 8, 30), 'rubber');
  t.add(rbox(0.055, 0.17, 0.045, 0.012), 'plasticAmber', -0.14, -1.43, 0.05);
  for (let i = 0; i < 4; i++) t.add(cyl(0.011, 0.012, 18), i === 0 ? 'plasticRed' : 'plastic', -0.14, -1.375 - i * 0.033, 0.075, PI / 2);
  t.build(trolley);
  // Load chain: every link is instanced and hangs from the swinging pivot
  const swing = new THREE.Group(); swing.position.y = -0.36; trolley.add(swing);
  return { group: root, trolley, swing };
}
export function buildHook() {
  const b = new Builder();
  b.add(rbox(0.066, 0.085, 0.046, 0.010), 'yellow', 0, 0.0, 0);
  for (const s of [-1, 1]) b.bolt('cap', 0, 0, 0.0225 * s, [0, 0, s], 0.022, 'steel');
  b.add(cyl(0.014, 0.04, 20), 'steel', 0, -0.058, 0);
  const pts = [[0, -0.072, 0], [0.004, -0.092, 0]];
  for (let i = 0; i <= 10; i++) { const a = 1.15 - (i / 10) * 4.35; pts.push([Math.cos(a) * 0.036 - 0.002, -0.138 + Math.sin(a) * 0.036, 0]); }
  b.add(pipe(pts, 0.0105, 14, 60), 'steel');
  b.add(rbox(0.006, 0.055, 0.014, 0.002), 'steel', -0.022, -0.108, 0, 0, 0, -0.42);
  return b.build();
}
