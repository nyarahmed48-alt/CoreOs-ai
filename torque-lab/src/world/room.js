// The building: floor, walls, roof structure, services, lights and yard outside.
import * as THREE from 'three';
import { Builder, PI, box, rbox, cyl, turned, ext, poly, roundRect, pipe } from '../core/geo.js';
import { MAT } from '../core/materials.js';
import { canvasTexture, rng } from '../core/textures.js';

export const ROOM = { x0: -6, x1: 6, z0: -4, z1: 4.5, h: 4.3 };
// The diesel generator's mat. Floor markings stop at its edge, or they would show through it from low angles
export const PARTS_MAT = { x: -2.15, z: -1.36, w: 2.80, d: 1.92 };
export const DOOR = { z: 0.25, w: 3.3, h: 3.0 };

export function buildRoom(scene) {
  const { x0, x1, z0, z1, h } = ROOM, W = x1 - x0, D = z1 - z0, cz = (z0 + z1) / 2;
  const room = new THREE.Group(); room.name = 'room'; scene.add(room);
  const b = new Builder();

  b.add(box(W, 0.1, D), 'floor', 0, -0.05, cz);
  // Upper blockwork and painted lower band on three solid walls
  const band = 1.12, wall = (w, d, x, z) => {
    b.add(box(w, h - band, d), 'wall', x, band + (h - band) / 2, z);
    b.add(box(w, band, d), 'dado', x, band / 2, z);
  };
  wall(W + 0.4, 0.2, 0, z0 - 0.1);
  wall(W + 0.4, 0.2, 0, z1 + 0.1);
  wall(0.2, D, x0 - 0.1, cz);
  // Right wall is split around the door opening
  const dz0 = DOOR.z - DOOR.w / 2, dz1 = DOOR.z + DOOR.w / 2;
  wall(0.2, dz0 - z0, x1 + 0.1, (dz0 + z0) / 2);
  wall(0.2, z1 - dz1, x1 + 0.1, (z1 + dz1) / 2);
  b.add(box(0.2, h - DOOR.h, DOOR.w), 'wall', x1 + 0.1, (h + DOOR.h) / 2, DOOR.z);
  // Steel lining and bump guards round the opening
  for (const z of [dz0, dz1]) b.add(box(0.24, DOOR.h, 0.05), 'graphite', x1 + 0.1, DOOR.h / 2, z);
  b.add(box(0.24, 0.05, DOOR.w), 'graphite', x1 + 0.1, DOOR.h, DOOR.z);
  // Skirting and band line
  b.add(box(W, 0.1, 0.015), 'graphite', 0, 0.05, z0 + 0.0075);
  b.add(box(0.015, 0.1, D), 'graphite', x0 + 0.0075, 0.05, cz);
  b.add(box(W, 0.02, 0.012), 'graphite', 0, band, z0 + 0.006);
  b.add(box(0.012, 0.02, D), 'graphite', x0 + 0.006, band, cz);
  // Slab joints
  const split = (a, b, at, c, half, mid, h2) => (Math.abs(at - c) < half ? [[a, mid - h2], [mid + h2, b]] : [[a, b]]);
  for (const x of [-3, 0, 3]) for (const [a, e] of split(z0, z1, x, PARTS_MAT.x, PARTS_MAT.w / 2, PARTS_MAT.z, PARTS_MAT.d / 2)) b.add(box(0.008, 0.001, e - a), 'joint', x, 0.0006, (a + e) / 2);
  for (const z of [-1.4, 1.6]) for (const [a, e] of split(x0, x1, z, PARTS_MAT.z, PARTS_MAT.d / 2, PARTS_MAT.x, PARTS_MAT.w / 2)) b.add(box(e - a, 0.001, 0.008), 'joint', (a + e) / 2, 0.0006, z);
  // Painted bays: one round the engine stand, one for generators by the door
  const bay = (x, z, w, d, cx = 0, cz = 0) => { // cx, cz: how much of the back left corner lies under the diesel generator's mat
    const t = 0.05, y = 0.0014;
    b.add(box(w - cx, 0.001, t), 'linePaint', x + cx / 2, y, z - d / 2); b.add(box(w, 0.001, t), 'linePaint', x, y, z + d / 2);
    b.add(box(t, 0.001, d - cz), 'linePaint', x - w / 2, y, z + cz / 2); b.add(box(t, 0.001, d), 'linePaint', x + w / 2, y, z);
  };
  bay(0, 0.05, 2.7, 1.9, 0.62, 0.52); bay(3.3, 0.25, 2.2, 2.3);
  b.build(room);

  // Roof: profiled deck on steel purlins. It does not cast, so the ceiling lights can reach the floor.
  const roof = new Builder();
  roof.add(box(W + 0.4, 0.05, D + 0.4), 'ceiling', 0, h + 0.09, cz);
  for (let i = 0; i < 40; i++) roof.add(box(0.12, 0.04, D), 'ceiling', x0 + 0.15 + i * 0.30, h + 0.05, cz);
  for (const z of [-2.7, -0.9, 0.9, 2.7]) {
    roof.add(box(W, 0.012, 0.11), 'graphite', 0, h - 0.20, z);
    roof.add(box(W, 0.012, 0.11), 'graphite', 0, h + 0.02, z);
    roof.add(box(W, 0.22, 0.010), 'graphite', 0, h - 0.09, z);
  }
  // Spiral air duct with branch, cable tray and conduits
  const dz = -3.35, dy = 3.72;
  roof.add(cyl(0.17, W - 0.02, 36), 'galv', 0, dy, dz, 0, 0, PI / 2);
  for (let i = 0; i < 44; i++) roof.add(turned([[0.170, -0.006], [0.1755, -0.002], [0.1755, 0.002], [0.170, 0.006]], 36), 'galv', x0 + 0.16 + i * 0.27, dy, dz, 0, 0, PI / 2 + 0.05);
  for (const x of [-3.4, 0.2, 3.8]) {
    roof.add(rbox(0.42, 0.16, 0.20, 0.01), 'galv', x, dy - 0.19, dz);
    for (let i = 0; i < 6; i++) roof.add(box(0.38, 0.004, 0.022), 'graphite', x, dy - 0.272, dz - 0.075 + i * 0.03);
    for (const s of [-0.5, 0.5]) roof.add(cyl(0.003, 0.4, 6), 'steel', x + s, dy + 0.36, dz);
  }
  roof.add(box(W, 0.004, 0.22), 'galv', 0, 3.62, 3.4);
  for (const s of [-1, 1]) roof.add(box(W, 0.05, 0.004), 'galv', 0, 3.645, 3.4 + 0.11 * s);
  [['rubber', 0.012, -0.07], ['plasticGrey', 0.010, -0.03], ['rubber', 0.014, 0.01], ['plasticRed', 0.007, 0.045], ['plasticBlue', 0.009, 0.075]].forEach(([m, r, z]) => roof.add(cyl(r, W, 10), m, 0, 3.622 + r, 3.4 + z, 0, 0, PI / 2));
  const roofG = roof.build(new THREE.Group(), false); room.add(roofG);

  // Conduit, sockets and distribution board on the walls
  const s = new Builder();
  const cz2 = z0 + 0.03;
  s.rod([-3.2, 2.62, cz2], [5.6, 2.62, cz2], 0.0125, 'galv');
  for (const x of [1.75, 3.05]) {
    s.rod([x, 2.62, cz2], [x, 1.42, cz2], 0.0125, 'galv');
    s.add(rbox(0.15, 0.09, 0.05, 0.006), 'galv', x, 1.38, z0 + 0.025);
    for (const o of [-0.036, 0.036]) { s.add(rbox(0.05, 0.05, 0.004, 0.002), 'white', x + o, 1.375, z0 + 0.052); for (const q of [[0, 0.012], [-0.009, -0.009], [0.009, -0.009]]) s.add(box(0.005, 0.008, 0.001), 'rubber', x + o + q[0], 1.375 + q[1], z0 + 0.0545); }
  }
  s.add(rbox(0.42, 0.60, 0.13, 0.008), 'white', 5.25, 1.72, z0 + 0.065);
  s.add(rbox(0.36, 0.50, 0.01, 0.004), 'plasticGrey', 5.25, 1.72, z0 + 0.133);
  for (let r = 0; r < 2; r++) for (let i = 0; i < 9; i++) {
    s.add(rbox(0.027, 0.075, 0.018, 0.003), 'white', 5.13 + i * 0.0295, 1.83 - r * 0.19, z0 + 0.145);
    s.add(rbox(0.012, 0.024, 0.016, 0.003), i === 0 ? 'plasticRed' : 'plastic', 5.13 + i * 0.0295, 1.838 - r * 0.19, z0 + 0.158);
  }
  s.rod([5.25, 2.02, cz2], [5.25, 2.62, cz2], 0.016, 'galv');
  // Crane rail brackets are built with the crane; compressed-air drop with regulator
  s.rod([-5.93, 2.9, -3.2], [-5.93, 2.9, 3.4], 0.014, 'plasticBlue');
  s.rod([-5.93, 2.9, 1.1], [-5.93, 1.35, 1.1], 0.011, 'plasticBlue');
  s.add(cyl(0.028, 0.10, 20), 'graphite', -5.90, 1.32, 1.1); s.add(cyl(0.024, 0.07, 20), 'glass', -5.90, 1.235, 1.1);
  s.add(cyl(0.024, 0.018, 24), 'white', -5.865, 1.34, 1.1, 0, 0, PI / 2);
  // High-level windows on the left and front walls
  const win = (x, y, z, w, hh, ry) => {
    const M4 = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
    const put = (g, m, px, py, pz) => s.addM(g, m, M4.clone().multiply(new THREE.Matrix4().makeTranslation(px, py, pz)));
    put(box(w, hh, 0.01), 'daylight', 0, 0, 0.004);
    for (const q of [-1, 1]) { put(rbox(0.05, hh + 0.05, 0.06, 0.004), 'graphite', q * w / 2, 0, 0.02); put(rbox(w + 0.05, 0.05, 0.06, 0.004), 'graphite', 0, q * hh / 2, 0.02); }
    for (let i = 1; i < 4; i++) put(rbox(0.028, hh, 0.045, 0.003), 'graphite', -w / 2 + (w * i) / 4, 0, 0.02);
  };
  win(x0, 3.05, 0.4, 3.2, 0.72, PI / 2);
  win(-2.6, 2.95, z1, 3.4, 0.8, PI); win(2.6, 2.95, z1, 3.4, 0.8, PI);
  s.build(room);

  // Stencilled bay numbers and wall lettering
  const stencil = (txt, w, hh, x, y, z, rx, ry, color, size, op = 0.9) => {
    const t = canvasTexture(1024, Math.round(1024 * hh / w), (g, cw, ch) => {
      g.clearRect(0, 0, cw, ch); g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `700 ${size}px Bahnschrift, "DIN Alternate", "Roboto Condensed", "Arial Narrow", Arial, sans-serif`;
      const fit = Math.min(1, (cw * 0.96) / g.measureText(txt).width); // fonts differ between devices
      g.translate(cw / 2, ch / 2 + size * 0.04); g.scale(fit, fit); g.fillText(txt, 0, 0);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, hh), new THREE.MeshStandardMaterial({ map: t, transparent: true, opacity: op, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
    m.position.set(x, y, z); m.rotation.set(rx, ry, 0); m.receiveShadow = true; m.renderOrder = 2; room.add(m);
  };
  stencil('1', 0.4, 0.4, 1.10, 0.003, 0.76, -PI / 2, 0, '#d79f1c', 880, 0.85);
  stencil('2', 0.4, 0.4, 4.15, 0.003, 1.15, -PI / 2, 0, '#d79f1c', 880, 0.85);
  stencil('TORQUE LAB', 2.3, 0.42, 3.75, 3.18, z0 + 0.004, 0, 0, '#33433a', 176, 0.95);

  // Yard beyond the door
  const yard = new THREE.Group(); room.add(yard);
  const sky = canvasTexture(1024, 432, (g, w2, h2) => {
    const q = g.createLinearGradient(0, 0, 0, h2);
    q.addColorStop(0, '#5f93c4'); q.addColorStop(0.5, '#a9c9de'); q.addColorStop(0.74, '#dfe6e3');
    g.fillStyle = q; g.fillRect(0, 0, w2, h2);
    // Distant trees and rooflines
    const r = rng(5);
    for (const [base, amp, c] of [[0.67, 13, '#a3b5b2'], [0.695, 17, '#7f968c']]) {
      g.fillStyle = c;
      for (let i = 0; i < 900; i++) { const x = r() * w2, q2 = 3 + r() * 6, up = r() * r() * amp + 4 * Math.sin(x * 0.03 + base * 90); g.beginPath(); g.arc(x, h2 * base - up, q2, 0, 7); g.fill(); }
      g.fillRect(0, h2 * base, w2, h2);
    }
    g.fillStyle = '#8b979b'; g.beginPath(); g.moveTo(560, 312); g.lineTo(560, 262); g.lineTo(640, 238); g.lineTo(720, 262); g.lineTo(720, 312); g.fill();
  });
  const skyM = new THREE.Mesh(new THREE.PlaneGeometry(26, 11), new THREE.MeshBasicMaterial({ map: sky, color: 0xd8d8d8 }));
  skyM.position.set(15.5, 4.2, DOOR.z); skyM.rotation.y = -PI / 2; yard.add(skyM);
  const y = new Builder();
  y.add(box(9.4, 0.08, 26), 'floor', 10.85, -0.06, DOOR.z);
  y.add(box(0.12, 2.0, 26), 'galv', 15.2, 1.0, DOOR.z);
  for (let i = 0; i < 26; i++) y.add(box(0.05, 2.0, 0.12), 'greenDark', 15.12, 1.0, DOOR.z - 12.5 + i);
  // Shipping container: corrugated sides, corner castings, door gear
  const cx = 13.7, kz = DOOR.z - 3.0;
  y.add(rbox(2.36, 2.5, 6, 0.03), 'container', cx, 1.27, kz);
  for (let i = 0; i < 21; i++) y.add(rbox(0.10, 2.26, 0.14, 0.03), 'container', cx - 1.19, 1.27, kz - 2.78 + i * 0.278);
  for (const yy of [0.08, 2.46]) y.add(rbox(0.14, 0.16, 6.04, 0.01), 'container', cx - 1.17, yy, kz);
  for (const zz of [-3, 3]) for (const yy of [0.09, 2.45]) y.add(rbox(0.18, 0.18, 0.18, 0.02), 'graphite', cx - 1.16, yy, kz + zz);
  for (const xx of [-0.75, -0.3, 0.3, 0.75]) { y.add(cyl(0.02, 2.4, 12), 'galv', cx + xx, 1.27, kz + 3.05); y.add(rbox(0.26, 0.03, 0.03, 0.005), 'galv', cx + xx + 0.1, 1.05, kz + 3.07); }
  y.build(yard, false);
  return { room, yard };
}

export function buildFixtures(scene) {
  // Six linear luminaires on suspension wires
  const g = new THREE.Group(); scene.add(g);
  const b = new Builder(), y = 3.42;
  const spots = [];
  for (const x of [-3.7, 0, 3.7]) for (const z of [-1.75, 1.75]) {
    spots.push([x, z]);
    b.add(ext(poly([[-0.09, 0], [0.09, 0], [0.055, 0.06], [-0.055, 0.06]]), 1.75, 0.003), 'white', x, y, z, 0, PI / 2);
    b.add(ext(roundRect(0.12, 0.014, 0.006), 1.68), 'tube', x, y - 0.004, z, 0, PI / 2);
    for (const e of [-0.7, 0.7]) b.rod([x + e, y + 0.06, z], [x + e, ROOM.h, z], 0.0018, 'steel', 6);
    b.add(pipe([[x + 0.8, y + 0.06, z], [x + 0.82, y + 0.4, z], [x + 0.8, ROOM.h, z]], 0.004, 6), 'rubber');
  }
  b.build(g, false);
  return { group: g, spots };
}
