// Road-network worlds: organic towns, sprawling cities and highways built from a node/edge graph
// (curved roads, junctions, multi-lane highways), dressed with the Blender city kit.
import * as THREE from 'three';
import { makeSea } from './water.js';

function rand(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const LANE = 3.5;
const Y = new THREE.Vector3(0, 1, 0);

export const MAPS = {
  city: { name: 'Meridian City', size: 'Medium', desc: 'Downtown grid with towers, traffic lights and the taxi depot.' },
  town: { name: 'Pinebrook', size: 'Small', desc: 'Quiet town of winding streets, houses, cul-de-sacs and pine forest.', seed: 11 },
  bay: { name: 'Harbor Bay', size: 'Large', desc: 'Sprawling irregular city wrapped by a two-lane ring highway.', seed: 23 },
  coast: { name: 'Coast Highway', size: 'Huge', desc: 'Long coastal highway loop through countryside linking two villages.', seed: 37 },
  track: { name: 'Ridgeline Circuit', size: 'Race track', desc: 'Twisting 4 km road course with curbs, grandstands, lap timer and track-day traffic.', seed: 51 },
  straight: { name: 'Endless Straight', size: 'Top speed', desc: '8 km dead-straight, three lanes each way, no traffic and no bumps. Floor it.', seed: 71 },
  oval: { name: 'Bayview Speedway', size: 'Race track', desc: 'Flat-out oval with a lap timer. Keep it pinned.', seed: 63 },
};

// ---------------------------------------------------------------- graph generation
function makeGraph(id, R) {
  const g = { nodes: [], edges: [] };
  const node = (x, z) => (g.nodes.push({ x, z, e: [] }), g.nodes.length - 1);
  const edge = (a, b, lanes = 1, hw = false, curv = 0.1) => {
    const A = g.nodes[a], B = g.nodes[b];
    const len = Math.hypot(B.x - A.x, B.z - A.z), px = -(B.z - A.z) / len, pz = (B.x - A.x) / len;
    const o = (R() - 0.5) * 2 * curv * len;
    const ctrl = [[A.x, A.z], [(A.x + B.x) / 2 + px * o, (A.z + B.z) / 2 + pz * o], [B.x, B.z]];
    g.edges.push({ a, b, lanes, hw, ctrl }); const k = g.edges.length - 1; A.e.push(k); B.e.push(k); return k;
  };
  const lattice = (ox, oz, nx, nz, sp, jit, rot, drop, curv) => {
    const idx = [], c = Math.cos(rot), s = Math.sin(rot);
    for (let i = 0; i < nx; i++) { idx[i] = []; for (let j = 0; j < nz; j++) {
      const lx = (i - (nx - 1) / 2) * sp + (R() - 0.5) * 2 * jit, lz = (j - (nz - 1) / 2) * sp + (R() - 0.5) * 2 * jit;
      idx[i][j] = node(ox + lx * c - lz * s, oz + lx * s + lz * c);
    } }
    const cand = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      if (i < nx - 1) cand.push([idx[i][j], idx[i + 1][j]]);
      if (j < nz - 1) cand.push([idx[i][j], idx[i][j + 1]]);
    }
    const deg = {}; cand.forEach(([a, b]) => { deg[a] = (deg[a] || 0) + 1; deg[b] = (deg[b] || 0) + 1; });
    for (const [a, b] of cand) {
      if (R() < drop && deg[a] > 2 && deg[b] > 2) { deg[a]--; deg[b]--; continue; }
      edge(a, b, 1, false, curv);
    }
    return idx;
  };
  const nearest = (x, z, list) => list.reduce((best, k) => { const n = g.nodes[k], d = Math.hypot(n.x - x, n.z - z); return d < best[1] ? [k, d] : best; }, [-1, 1e9])[0];
  const ring = (cx, cz, rx, rz, n, noise, lanes) => {
    const ids = [];
    for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2, f = 1 + (R() - 0.5) * noise; ids.push(node(cx + Math.cos(a) * rx * f, cz + Math.sin(a) * rz * f)); }
    for (let k = 0; k < n; k++) edge(ids[k], ids[(k + 1) % n], lanes, lanes > 1, 0.12);
    return ids;
  };
  if (id === 'town') {
    const L = lattice(0, 0, 6, 4, 95, 26, 0.25, 0.3, 0.16);
    const border = [...L[0], ...L[5], ...L.map(r => r[0]), ...L.map(r => r[3])];
    for (let k = 0; k < 5; k++) {           // cul-de-sacs and country lanes leaving town
      const b = border[Math.floor(R() * border.length)], n = g.nodes[b];
      const a = Math.atan2(n.z, n.x) + (R() - 0.5) * 0.8, d = 70 + R() * 60;
      edge(b, node(n.x + Math.cos(a) * d, n.z + Math.sin(a) * d), 1, false, 0.2);
    }
  } else if (id === 'bay') {
    const L = lattice(0, 0, 10, 9, 82, 17, 0.18, 0.15, 0.1);
    const flat = L.flat(), border = [...L[0], ...L[9], ...L.map(r => r[0]), ...L.map(r => r[8])];
    const H = ring(0, 0, 560, 520, 14, 0.12, 2);
    H.forEach((h, k) => { if (k % 2 === 0) { const n = g.nodes[h]; edge(h, nearest(n.x, n.z, border), 1, false, 0.15); } });
    void flat;
  } else if (id === 'track') {
    const n = 26, ids = [];
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2, r = 360 + 130 * Math.sin(a * 3 + 1) + 60 * Math.sin(a * 5 + 2) + (R() - 0.5) * 50;
      ids.push(node(Math.cos(a) * r * 1.35, Math.sin(a) * r));
    }
    for (let k = 0; k < n; k++) edge(ids[k], ids[(k + 1) % n], 2, true, 0.06);
    g.track = true;
  } else if (id === 'straight') {   // two 8 km straights joined by wide loops at each end
    const L = 4000, Rr = 110, A = node(-L, -Rr), B = node(L, -Rr), C = node(L, Rr), D = node(-L, Rr);
    edge(A, B, 3, true, 0);                       // edge 0: the main straight (start line in the middle)
    const loop = (from, to, cx, a0) => { let prev = from; for (let k = 1; k < 8; k++) { const a = a0 + k / 8 * Math.PI; const n = node(cx + Math.cos(a) * Rr, Math.sin(a) * Rr); edge(prev, n, 3, true, 0); prev = n; } edge(prev, to, 3, true, 0); };
    loop(B, C, L, -Math.PI / 2); edge(C, D, 3, true, 0); loop(D, A, -L, Math.PI / 2);
    g.track = true; g.straight = true;
  } else if (id === 'oval') {
    ring(0, 0, 560, 230, 24, 0, 2); g.track = true;
  } else {                                    // coast
    const H = ring(0, 0, 1350, 820, 18, 0.16, 2);
    const v1 = lattice(-650, -150, 3, 3, 72, 15, 0.4, 0.1, 0.15).flat();
    const v2 = lattice(700, 220, 4, 3, 70, 15, -0.3, 0.15, 0.15).flat();
    for (const [v, hs] of [[v1, [H[8], H[11]]], [v2, [H[0], H[2], H[16]]]]) for (const h of hs) { const n = g.nodes[h]; edge(h, nearest(n.x, n.z, v), 1, false, 0.2); }
    const mid = node(0, 0); edge(mid, nearest(-650, -150, v1), 1, false, 0.25); edge(mid, nearest(700, 220, v2), 1, false, 0.25);
    edge(mid, H[4], 1, false, 0.2); edge(mid, H[13], 1, false, 0.2);
  }
  return g;
}

// ---------------------------------------------------------------- world
export class RoadWorld {
  constructor(kit, scene, quality, id) {
    this.kit = kit; this.scene = scene; this.q = quality; this.id = id; this.grid = false;
    this.inst = new Map(); this.kitBox = new Map();
    this.boxes = []; this.circles = []; this.obbs = []; this.zones = {}; this.roadMats = [];
    this.state = { A: 'Green', B: 'Green' };
    const R = this.R = rand(MAPS[id].seed);
    this.g = makeGraph(id, R);
    this.prepare();
    this.buildRoads();
    this.hash = new Map(); this.taken = [];
    this.track = !!this.g.track; this.bumps = [];
    if (this.track) { this.placeTrack(); if (this.g.straight) { this.kmBoards(); this.serviceArea(); } } else { this.placeLots(); this.placeBumps(); }
    if (id === 'coast') this.water = this.bounds.maxZ - 90;
    this.dress(); this.instantiate(); this.buildGround();
  }
  // --- geometry helpers
  prepare() {
    const g = this.g;
    for (const e of g.edges) {
      const curve = new THREE.CatmullRomCurve3(e.ctrl.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
      const len = curve.getLength(), n = Math.max(4, Math.ceil(len / 3));
      e.hwid = e.lanes * LANE + (e.hw ? 1.2 : 0.6);
      e.raw = curve.getSpacedPoints(n);
    }
    for (const nd of g.nodes) nd.jr = Math.max(...nd.e.map(k => g.edges[k].hwid), 4) + (nd.e.length > 2 ? 3.5 : nd.e.length === 1 ? 0 : 1);
    for (const e of g.edges) {
      const A = g.nodes[e.a], B = g.nodes[e.b];
      let pts = e.raw.filter(p => Math.hypot(p.x - A.x, p.z - A.z) >= A.jr && Math.hypot(p.x - B.x, p.z - B.z) >= B.jr);
      if (pts.length < 2) pts = [e.raw[Math.floor(e.raw.length / 3)], e.raw[Math.floor(e.raw.length * 2 / 3)]];
      e.pts = pts; e.cum = [0];
      for (let k = 1; k < pts.length; k++) e.cum.push(e.cum[k - 1] + pts[k].distanceTo(pts[k - 1]));
      e.len = e.cum[e.cum.length - 1];
    }
    let minX = 1e9, minZ = 1e9, maxX = -1e9, maxZ = -1e9;
    for (const n of g.nodes) { minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x); minZ = Math.min(minZ, n.z); maxZ = Math.max(maxZ, n.z); }
    this.bounds = { minX: minX - 120, maxX: maxX + 120, minZ: minZ - 120, maxZ: maxZ + 120 };
  }
  // point + forward on edge at arc length s (edge direction a->b)
  at(e, s) {
    s = Math.max(0, Math.min(e.len, s));
    let k = 1; while (k < e.cum.length - 1 && e.cum[k] < s) k++;
    const p0 = e.pts[k - 1], p1 = e.pts[k], t = (s - e.cum[k - 1]) / Math.max(1e-6, e.cum[k] - e.cum[k - 1]);
    const fx = p1.x - p0.x, fz = p1.z - p0.z, fl = Math.hypot(fx, fz) || 1;
    return { x: p0.x + (p1.x - p0.x) * t, z: p0.z + (p1.z - p0.z) * t, fx: fx / fl, fz: fz / fl };
  }
  // lane position for travel direction dir (+1 a->b, -1 b->a), distance travelled s, right-offset off
  lanePos(e, dir, s, off) {
    const p = this.at(e, dir > 0 ? s : e.len - s);
    const fx = p.fx * dir, fz = p.fz * dir;
    return { x: p.x - fz * off, z: p.z + fx * off, fx, fz };
  }
  ribbon(list, pts, o0, o1, y, dash) {
    // strip between lateral offsets o0..o1 along pts; dash = [on, off] metres
    let run = 0;
    for (let k = 0; k < pts.length - 1; k++) {
      const p0 = pts[k], p1 = pts[k + 1], seg = p0.distanceTo(p1);
      const on = !dash || ((run % (dash[0] + dash[1])) < dash[0]); run += seg;
      if (!on) continue;
      const f = new THREE.Vector3().subVectors(p1, p0).normalize(), r = new THREE.Vector3(-f.z, 0, f.x);
      const pn = k + 2 < pts.length ? new THREE.Vector3().subVectors(pts[k + 2], p1).normalize() : f, rn = new THREE.Vector3(-pn.z, 0, pn.x).add(r).normalize();
      const a = p0.clone().addScaledVector(r, o0), b = p0.clone().addScaledVector(r, o1), c = p1.clone().addScaledVector(rn, o1), d = p1.clone().addScaledVector(rn, o0);
      list.push(a.x, y, a.z, b.x, y, b.z, c.x, y, c.z, a.x, y, a.z, c.x, y, c.z, d.x, y, d.z);
    }
  }
  buildRoads() {
    const asph = [], white = [], yellow = [], walk = [], curb = [], curbW = [], curbR = [];
    const N = this.g.nodes, E = this.g.edges;
    const maxW = n => Math.max(...n.e.map(k => E[k].hwid));
    const cut = (e, f) => { const A = N[e.a], B = N[e.b], da = f(A), db = f(B); const q = e.raw.filter(p => Math.hypot(p.x - A.x, p.z - A.z) >= da && Math.hypot(p.x - B.x, p.z - B.z) >= db); return q.length > 1 ? q : null; };
    for (const e of this.g.edges) {
      const h = e.hwid;
      this.ribbon(asph, e.raw, -h, h, 0.02);                                      // asphalt runs into the junction
      const P = cut(e, n => n.e.length > 2 ? maxW(n) + 1.0 : 0) || e.pts;          // markings stop at the junction box
      const W = cut(e, n => n.e.length > 2 ? maxW(n) + 3.5 : 0);                   // sidewalks meet the cross street's sidewalk
      this.ribbon(white, P, h - 0.45, h - 0.3, 0.04); this.ribbon(white, P, -h + 0.3, -h + 0.45, 0.04);
      if (this.g.track) {
        for (const sd of [-1, 1]) { this.ribbon(curbW, P, sd > 0 ? h : -h - 1.2, sd > 0 ? h + 1.2 : -h, 0.03); this.ribbon(curbR, P, sd > 0 ? h : -h - 1.2, sd > 0 ? h + 1.2 : -h, 0.035, [2.5, 2.5]); }
      } else if (e.lanes === 1) this.ribbon(yellow, P, -0.08, 0.08, 0.04, [3, 5]);
      else {
        this.ribbon(yellow, P, -0.3, -0.15, 0.04); this.ribbon(yellow, P, 0.15, 0.3, 0.04);
        for (const s of [-1, 1]) this.ribbon(white, P, s * LANE - 0.07, s * LANE + 0.07, 0.04, [4, 8]);
      }
      if (!e.hw && W) { this.ribbon(walk, W, h + 0.25, h + 3.4, 0.12); this.ribbon(walk, W, -h - 3.4, -h - 0.25, 0.12); this.ribbon(curb, W, h, h + 0.25, 0.1); this.ribbon(curb, W, -h - 0.25, -h, 0.1); }
    }
    const disc = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2).toNonIndexed();
    const junc = [];
    for (const n of this.g.nodes) {
      if (!n.e.length) continue;
      const rr = n.e.length < 2 ? this.g.edges[n.e[0]].hwid + 3.5 : n.e.length === 2 ? maxW(n) * 1.01 : maxW(n) + 1.5;
      const pa = disc.attributes.position.array;
      for (let k = 0; k < pa.length; k += 3) junc.push(n.x + pa[k] * rr, 0.015, n.z + pa[k + 2] * rr);
    }
    const tex = this.asphaltTex();
    const asphaltM = new THREE.MeshStandardMaterial({ color: 0x5a5d62, roughness: 0.92, map: tex, name: 'M_Asphalt' });
    const mk = (arr, mat, shadow = true) => {
      if (!arr.length) return;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      g.computeVertexNormals();
      const uv = new Float32Array(arr.length / 3 * 2); for (let k = 0, i = 0; k < arr.length; k += 3, i += 2) { uv[i] = arr[k] / 8; uv[i + 1] = arr[k + 2] / 8; }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      const m = new THREE.Mesh(g, mat); m.receiveShadow = shadow && this.q > 0; this.scene.add(m); return m;
    };
    mk(asph, asphaltM); mk(junc, asphaltM);
    mk(white, new THREE.MeshStandardMaterial({ color: 0xe8e8e0, roughness: 0.6 }));
    mk(yellow, new THREE.MeshStandardMaterial({ color: 0xe0b020, roughness: 0.6 }));
    mk(walk, new THREE.MeshStandardMaterial({ color: 0xa8a49a, roughness: 0.95, map: tex }));
    mk(curb, new THREE.MeshStandardMaterial({ color: 0xc8c4ba, roughness: 0.9 }));
    mk(curbW, new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.7 })); mk(curbR, new THREE.MeshStandardMaterial({ color: 0xc8201a, roughness: 0.7 }));
    this.roadMats.push(asphaltM);
    // spatial hash of road samples for placement clearance
    this.roadHash = new Map();
    for (const e of this.g.edges) for (const p of e.raw) {
      const k = Math.floor(p.x / 25) + ',' + Math.floor(p.z / 25);
      (this.roadHash.get(k) || this.roadHash.set(k, []).get(k)).push([p.x, p.z, e.hwid + (e.hw ? 4 : 3.6), e]);
    }
  }
  asphaltTex() {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    x.fillStyle = '#7a7a7a'; x.fillRect(0, 0, 128, 128);
    const R = rand(3); for (let k = 0; k < 2500; k++) { const v = 90 + R() * 80; x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(R() * 128, R() * 128, 1.5, 1.5); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  roadClear(x, z, r) {
    const cx = Math.floor(x / 25), cz = Math.floor(z / 25);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      const l = this.roadHash.get((cx + i) + ',' + (cz + j)); if (!l) continue;
      for (const [px, pz, h] of l) if (Math.hypot(px - x, pz - z) < h + r) return false;
    }
    return true;
  }
  // nearest road sample: distance from the centre line, half width, highway flag (surfaces, speed limits)
  roadInfo(x, z) {
    const cx = Math.floor(x / 25), cz = Math.floor(z / 25); let best = null, bd = 1e9;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = this.roadHash.get((cx + i) + ',' + (cz + j)); if (!l) continue;
      for (const q of l) { const d = Math.hypot(q[0] - x, q[1] - z); if (d < bd) { bd = d; best = q[3]; } }
    }
    return best ? { d: bd, hwid: best.hwid, hw: best.hw } : null;
  }
  free(x, z, r) {
    const cx = Math.floor(x / 40), cz = Math.floor(z / 40);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [px, pz, pr] of (this.hash.get((cx + i) + ',' + (cz + j)) || []))
      if (Math.hypot(px - x, pz - z) < pr + r) return false;
    return true;
  }
  take(x, z, r) { const k = Math.floor(x / 40) + ',' + Math.floor(z / 40); (this.hash.get(k) || this.hash.set(k, []).get(k)).push([x, z, r]); }
  boxOf(name) {
    if (!this.kitBox.has(name)) this.kitBox.set(name, new THREE.Box3().setFromObject(this.kit.getObjectByName(name)));
    return this.kitBox.get(name);
  }
  add(name, x, z, rotY = 0, scale = 1, collide = false) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(Y, rotY), new THREE.Vector3(scale, scale, scale));
    (this.inst.get(name) || this.inst.set(name, []).get(name)).push(m);
    if (collide) {
      const b = this.boxOf(name);
      const c = new THREE.Vector3((b.min.x + b.max.x) / 2, 0, (b.min.z + b.max.z) / 2).applyAxisAngle(Y, rotY);
      this.obbs.push({ x: x + c.x * scale, z: z + c.z * scale, hx: (b.max.x - b.min.x) / 2 * scale, hz: (b.max.z - b.min.z) / 2 * scale, rot: rotY });
    }
    return m;
  }
  obb(x, z, hx, hz, rot) { this.obbs.push({ x, z, hx, hz, rot }); }
  // place a building of footprint w x d beside edge e at s on side (+1 right of a->b), front facing the road
  frontage(e, s, side, d, extra = 0) {
    const p = this.at(e, s);
    const rx = -p.fz * side, rz = p.fx * side;           // outward from road
    const off = e.hwid + 3.6 + extra + d / 2;
    const x = p.x + rx * off, z = p.z + rz * off;
    return { x, z, rot: Math.atan2(-rx, -rz), rx, rz, p };  // local +Z faces road
  }
  placeLots() {
    const R = this.R, g = this.g;
    const FP = { LOT_GasStation: [[0, 13, 14, 9]], LOT_TaxiDepot: [[0, 12, 26, 14]], LOT_Dealership: [[0, 9, 30.4, 18]], LOT_Garage: [[0, 11, 28, 16]], LOT_Park: [[0, 0, 11, 11]], LOT_Parking: [] };
    const want = [['taxi', 'LOT_TaxiDepot', 'Taxi depot'], ['garage', 'LOT_Garage', 'Torque & Tint garage'], ['dealer', 'LOT_Dealership', 'Veyra Motors dealership'],
      ['gas1', 'LOT_GasStation', 'Petrona fuel'], ['gas2', 'LOT_GasStation', 'Petrona fuel'], ['park1', 'LOT_Park', 'Park'], ['parking', 'LOT_Parking', 'Car park']];
    const streets = g.edges.filter(e => !e.hw && e.len > 60).sort((a, b) => {
      const ca = a.pts[a.pts.length >> 1], cb = b.pts[b.pts.length >> 1]; return Math.hypot(ca.x, ca.z) - Math.hypot(cb.x, cb.z);
    });
    for (const [key, kitName, label] of want) {
      for (let tries = 0; tries < 200; tries++) {
        const e = streets[Math.floor(R() * Math.min(streets.length, 8 + tries))];
        const s = e.len / 2 + (R() - 0.5) * (e.len - 54), side = R() < 0.5 ? 1 : -1;
        if (s < 26 || s > e.len - 26) continue;
        const f = this.frontage(e, s, side, 50, 0);
        if (!this.free(f.x, f.z, 27) || !this.roadClear(f.x, f.z, 22)) continue;
        this.take(f.x, f.z, 27); this.putLot(key, kitName, label, e, s, side, f);
        break;
      }
    }
    const t = this.zones.taxi || Object.values(this.zones)[0];
    const lp = this.lanePos(t.e, t.side, t.side > 0 ? t.s : t.e.len - t.s, 1.75);
    this.spawn = { x: lp.x, z: lp.z, h: Math.atan2(-lp.fz, lp.fx) };
  }
  placeBumps() {
    const R = this.R;
    for (const e of this.g.edges) {
      if (e.hw || e.len < 60 || R() > 0.8) continue;
      // long streets get two or three humps, kept clear of the junctions at each end
      const n = e.len > 220 ? 3 : e.len > 130 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const s = e.len * ((k + 0.5) / n + (R() - 0.5) * 0.12), p = this.at(e, Math.min(e.len - 25, Math.max(25, s)));
        this.bumps.push({ x: p.x, z: p.z, fx: p.fx, fz: p.fz, hw: e.hwid });
      }
    }
  }
  putLot(key, kitName, label, e, s, side, f) {
    const R = this.R, Y = new THREE.Vector3(0, 1, 0);
    const FP = { LOT_GasStation: [[0, 13, 14, 9]], LOT_TaxiDepot: [[0, 12, 26, 14]], LOT_Dealership: [[0, 9, 30.4, 18]], LOT_Garage: [[0, 11, 28, 16]], LOT_Park: [[0, 0, 11, 11]], LOT_Parking: [] };
        this.add(kitName, f.x, f.z, f.rot);
    for (const [lx, by, w, d] of FP[kitName]) { const c = new THREE.Vector3(lx, 0, -by).applyAxisAngle(Y, f.rot); this.obb(f.x + c.x, f.z + c.z, w / 2, d / 2, f.rot); }
    if (kitName === 'LOT_GasStation') for (const lx of [-7, 7]) for (const y of [-10, -2]) { const c = new THREE.Vector3(lx, 0, -y).applyAxisAngle(Y, f.rot); this.circles.push({ x: f.x + c.x, z: f.z + c.z, r: 0.35 }); }
    const zx = f.x - f.rx * 8, zz = f.z - f.rz * 8;
    this.zones[key] = { x: zx, z: zz, r: 15, kit: kitName, label, road: f.p, e, s, side };
    if (kitName === 'LOT_Park') for (let k = 0; k < 10; k++) { const a = R() * 6.28, rr = 8 + R() * 14; this.tree(f.x + Math.cos(a) * rr, f.z + Math.sin(a) * rr, 0.5); }
  }
  // pit-side services on the top-speed strip: workshop (repair / tune / paint) and a fuel station, inside the loop before the start line
  serviceArea() {
    const e = this.g.edges[0], mid = e.len / 2;
    for (const [key, kit, label, ds] of [['garage', 'LOT_Garage', 'Pit garage: repair, tune, paint', -190], ['gas1', 'LOT_GasStation', 'Pit fuel', -120]]) {
      const f = this.frontage(e, mid + ds, 1, 50, 0); this.take(f.x, f.z, 27); this.putLot(key, kit, label, e, mid + ds, 1, f);
    }
  }
  placeTrack() {
    const e = this.g.edges[0], s = e.len / 2, p = this.at(e, s);
    this.startLine = { x: p.x, z: p.z, fx: p.fx, fz: p.fz, hw: e.hwid + 1 };
    const lp = this.lanePos(e, 1, s - 25, 1.75);
    this.spawn = { x: lp.x, z: lp.z, h: Math.atan2(-lp.fz, lp.fx) };
    // chequered line + gantry
    const c = document.createElement('canvas'); c.width = 128; c.height = 16; const x = c.getContext('2d');
    for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#eee'; x.fillRect(i * 8, j * 8, 8, 8); }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(2 * e.hwid, 1.5).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }));
    const rot = Math.atan2(-p.fz, p.fx) + Math.PI / 2;
    line.position.set(p.x, 0.045, p.z); line.rotation.y = rot; this.scene.add(line);
    const gm = new THREE.MeshStandardMaterial({ color: 0x22262c, metalness: 0.6, roughness: 0.4 });
    const ban = new THREE.MeshStandardMaterial({ color: 0xc8201a, roughness: 0.6 });
    for (const sd of [-1, 1]) {
      const px = p.x - p.fz * sd * (e.hwid + 2.5), pz = p.z + p.fx * sd * (e.hwid + 2.5);
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7, 0.5), gm); pole.position.set(px, 3.5, pz); this.scene.add(pole);
      this.circles.push({ x: px, z: pz, r: 0.4 });
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.4, 2 * e.hwid + 5), ban); beam.position.set(p.x, 6.6, p.z); beam.rotation.y = Math.atan2(-p.fz, p.fx); this.scene.add(beam);
    // grandstands along the start straight (outside, right of travel)
    const seat = new THREE.MeshStandardMaterial({ color: 0x2a5d9e, roughness: 0.7 }), conc = new THREE.MeshStandardMaterial({ color: 0x9a9890, roughness: 0.95 });
    for (const off of [-60, -20, 20, 60]) {
      const q = this.at(e, Math.max(5, Math.min(e.len - 5, s + off))), sd = -1;
      const bx = q.x - q.fz * sd * (e.hwid + 16), bz = q.z + q.fx * sd * (e.hwid + 16), ry = Math.atan2(-q.fz, q.fx);
      for (let k = 0; k < 6; k++) {
        const st = new THREE.Mesh(new THREE.BoxGeometry(34, 1 + k * 1.1, 2.2), k % 2 ? seat : conc);
        st.position.set(bx - q.fz * sd * k * 2.2, (1 + k * 1.1) / 2, bz + q.fx * sd * k * 2.2); st.rotation.y = ry; this.scene.add(st);
      }
      this.obb(bx - q.fz * sd * 5.5, bz + q.fx * sd * 5.5, 17, 7, ry);
    }
  }
  // distance boards every 500 m along both straights of the top-speed strip
  kmBoards() {
    const mat = t => { const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d'); x.fillStyle = '#0d3b8c'; x.fillRect(0, 0, 256, 128); x.strokeStyle = '#fff'; x.lineWidth = 8; x.strokeRect(6, 6, 244, 116); x.fillStyle = '#fff'; x.font = 'bold 64px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, 128, 66); const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshStandardMaterial({ map: tx, roughness: 0.6 }); };
    const post = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.5, roughness: 0.4 });
    const e0 = this.g.edges[0], eR = this.g.edges.find(e => e !== e0 && e.len > 3000);
    for (const e of [e0, eR]) if (e) for (let s = 500; s < e.len - 100; s += 500) {
      const p = this.at(e, s), off = e.hwid + 3, x = p.x + p.fz * off, z = p.z - p.fx * off;   // left of travel
      const label = (s / 1000).toFixed(1).replace('.0', '') + ' km';
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.6, 3.2), mat(label)); board.position.set(x, 3.2, z); board.rotation.y = Math.atan2(-p.fz, p.fx) + Math.PI; this.scene.add(board);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.6, 8), post); pole.position.set(x, 1.3, z); this.scene.add(pole);
      this.circles.push({ x, z, r: 0.2 });
    }
  }
  tree(x, z, r = 0.5, conifer) {
    const R = this.R;
    this.add(conifer ?? R() < 0.5 ? 'PROP_Tree_Conifer' : 'PROP_Tree_Round', x, z, R() * 6.28, 0.8 + R() * 0.6);
    this.circles.push({ x, z, r });
  }
  dress() {
    const R = this.R, g = this.g, id = this.id;
    const span = Math.max(this.bounds.maxX - this.bounds.minX, this.bounds.maxZ - this.bounds.minZ) / 2;
    const pick = (d) => {
      if (id === 'town' || id === 'coast') return d < 0.25 ? ['BLD_Shop_Red', 'BLD_Shop_Blue', 'BLD_Apartment_Plaster', 'BLD_House_A'] : ['BLD_House_A', 'BLD_House_B', 'BLD_House_A', 'BLD_House_B', 'TREE'];
      return d < 0.22 ? ['BLD_Tower_Glass', 'BLD_Office_Glass', 'BLD_Office_Concrete', 'BLD_Tower_Glass'] : d < 0.45 ? ['BLD_Office_Concrete', 'BLD_Apartment_Brick', 'BLD_Apartment_Plaster', 'BLD_Shop_Red', 'BLD_Shop_Blue', 'BLD_Office_Glass']
        : ['BLD_Apartment_Brick', 'BLD_House_A', 'BLD_House_B', 'BLD_Shop_Blue', 'BLD_House_A', 'TREE'];
    };
    const maxB = [160, 260, 380][this.q] * (id === 'town' ? 0.6 : 1);
    let nb = 0;
    for (const e of g.edges) {
      if (e.hw) continue;
      for (const side of [-1, 1]) {
        let s = 6 + R() * 6;
        while (s < e.len - 6 && nb < maxB) {
          const mid = this.at(e, s), d = Math.hypot(mid.x, mid.z) / span;
          const pool = pick(d), k = pool[Math.floor(R() * pool.length)];
          if (k === 'TREE') { const f = this.frontage(e, s, side, 4, 2 + R() * 6); if (this.roadClear(f.x, f.z, 1.5) && this.free(f.x, f.z, 2)) { this.tree(f.x, f.z); this.take(f.x, f.z, 2); } s += 8; continue; }
          const b = this.boxOf(k), w = b.max.x - b.min.x, dd = b.max.z - b.min.z, house = k.startsWith('BLD_House');
          const f = this.frontage(e, s + w / 2, side, dd, house ? 3 : 0.5);
          const r = Math.hypot(w, dd) / 2 * 0.92;
          if (s + w < e.len - 4 && this.roadClear(f.x, f.z, r * 0.92) && this.free(f.x, f.z, r)) {
            this.add(k, f.x, f.z, f.rot, 1, true); this.take(f.x, f.z, r); nb++;
            if (house && R() < 0.6) { const tx = f.x + f.rx * (dd / 2 + 3), tz = f.z + f.rz * (dd / 2 + 3); if (this.roadClear(tx, tz, 1.5)) this.tree(tx, tz); }
          }
          s += w + 2 + R() * (house ? 8 : 3);
        }
      }
      // street lights
      for (let s = 10; s < e.len - 5; s += 32) for (const side of [-1, 1]) {
        if (R() < 0.35) continue;
        const p = this.at(e, s), rx = -p.fz * side, rz = p.fx * side, off = e.hwid + 0.9;
        this.add('PROP_StreetLight', p.x + rx * off, p.z + rz * off, Math.atan2(rx, rz));
        this.circles.push({ x: p.x + rx * off, z: p.z + rz * off, r: 0.2 });
      }
    }
    // countryside / forest scatter
    const nTrees = [250, 450, 700][this.q] * (id === 'coast' ? 2 : 1);
    for (let k = 0, tries = 0; k < nTrees && tries < nTrees * 6; tries++) {
      const x = this.bounds.minX + R() * (this.bounds.maxX - this.bounds.minX), z = this.bounds.minZ + R() * (this.bounds.maxZ - this.bounds.minZ);
      if (this.water && z > this.water) continue;
      const dc = Math.hypot(x, z) / span;
      if (id === 'bay' && dc < 0.75 && R() < 0.85) continue;
      if (!this.roadClear(x, z, 2) || !this.free(x, z, 2)) continue;
      this.tree(x, z, 0.5, R() < 0.7); k++;
    }
  }
  instantiate() {
    for (const [name, mats] of this.inst) {
      const root = this.kit.getObjectByName(name); if (!root) continue;
      root.updateMatrixWorld(true);
      const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
      root.traverse(o => {
        if (!o.isMesh) return;
        const local = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
        const im = new THREE.InstancedMesh(o.geometry, o.material, mats.length);
        mats.forEach((m, k) => im.setMatrixAt(k, new THREE.Matrix4().multiplyMatrices(m, local)));
        im.castShadow = this.q > 0 && /^(BLD|LOT|PROP_Tree)/.test(name); im.receiveShadow = this.q > 0;
        im.computeBoundingSphere(); this.scene.add(im);
      });
    }
  }
  buildGround() {
    const b = this.bounds, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const gs = Math.max(9000, (b.maxX - b.minX) + 3000), ground = new THREE.Mesh(new THREE.PlaneGeometry(gs, gs, 64, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x46612f, roughness: 1, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }));   // tessellated + pushed back: huge triangles lose depth precision and poke through the road
    ground.position.set(cx, -0.12, cz); ground.receiveShadow = this.q > 0; this.scene.add(ground);
    if (this.id === 'coast') {
      const sea = makeSea(6000, 2400); sea.position.set(cx, -0.25, b.maxZ + 1200 - 60); this.scene.add(sea); this.sea = sea;
      const sand = new THREE.Mesh(new THREE.PlaneGeometry(9000, 60).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xd8c79a, roughness: 1 }));
      sand.position.set(cx, -0.03, b.maxZ - 60); this.scene.add(sand);
    }
    const hm = new THREE.MeshStandardMaterial({ color: 0x4a6a3a, roughness: 1, flatShading: true }), R = rand(99);
    const rad = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + 500;
    for (let k = 0; k < 36; k++) {
      const a = k / 36 * Math.PI * 2; if (this.id === 'coast' && Math.sin(a) > 0.2) continue;
      const d = rad + R() * 400, h = 80 + R() * 200;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(220 + R() * 200, h, 7), hm);
      cone.position.set(cx + Math.cos(a) * d, h / 2 - 5, cz + Math.sin(a) * d); this.scene.add(cone);
    }
  }
  // ----- interface used by the game
  updateLights() {}
  axisState() { return 'Green'; }
  groundY() { return 0; }
  curbSpot(R) {
    const streets = this.g.edges.filter(e => !e.hw && e.len > 30);
    const e = streets[Math.floor(R() * streets.length)], s = 8 + R() * (e.len - 16), side = R() < 0.5 ? 1 : -1;
    const p = this.at(e, s), rx = -p.fz * side, rz = p.fx * side;
    const off = e.lanes * LANE - 1.6;
    return { road: new THREE.Vector3(p.x + rx * off, 0, p.z + rz * off), walk: new THREE.Vector3(p.x + rx * (e.hwid + 1.8), 0.12, p.z + rz * (e.hwid + 1.8)), face: Math.atan2(rz, -rx) };
  }
  nearestNode(x, z) { let b = 0, bd = 1e9; this.g.nodes.forEach((n, k) => { const d = Math.hypot(n.x - x, n.z - z); if (d < bd && n.e.length) { bd = d; b = k; } }); return b; }
  route(from, to) {
    const g = this.g, A = this.nearestNode(from.x, from.z), B = this.nearestNode(to.x, to.z);
    const dist = new Map([[A, 0]]), prev = new Map(), open = new Set([A]);
    while (open.size) {
      let u = null, ud = 1e18; for (const k of open) { const d = dist.get(k) + Math.hypot(g.nodes[k].x - g.nodes[B].x, g.nodes[k].z - g.nodes[B].z); if (d < ud) { ud = d; u = k; } }
      open.delete(u); if (u === B) break;
      for (const ek of g.nodes[u].e) {
        const e = g.edges[ek], v = e.a === u ? e.b : e.a, nd = dist.get(u) + e.len / (e.hw ? 2 : 1);
        if (nd < (dist.get(v) ?? 1e18)) { dist.set(v, nd); prev.set(v, [u, ek]); open.add(v); }
      }
    }
    const out = [[to.x, to.z]]; let c = B;
    while (c !== A && prev.has(c)) { const [p, ek] = prev.get(c), e = g.edges[ek]; const pts = e.a === p ? [...e.pts].reverse() : e.pts; pts.forEach(q => out.push([q.x, q.z])); c = p; }
    out.push([from.x, from.z]);
    return out.reverse();
  }
  mapLines() { return this.g.edges.map(e => ({ pts: e.raw.map(p => [p.x, p.z]), w: e.hwid * 2, hw: e.hw })); }
}

// ---------------------------------------------------------------- traffic on the road graph
export class RoadTraffic {
  constructor(world, makeCar, types, count, rnd) {
    this.w = world; this.R = rnd; this.cars = []; this.res = new Map();
    for (let k = 0; k < count; k++) {
      const v = makeCar(types[k % types.length]);
      const style = rnd() < 0.2 ? 1.15 : rnd() < 0.3 ? 0.85 : 1;
      const ai = { v, style, speed: 0, x: 0, z: 0, h: 0, spin: 0, wait: 0, blink: 0, phase: 'road' };
      this.place(ai); this.cars.push(ai);
    }
  }
  place(ai) {
    const E = this.w.g.edges, e = E[Math.floor(this.R() * E.length)];
    this.startEdge(ai, e, this.w.track || this.R() < 0.5 ? 1 : -1, Math.floor(this.R() * e.lanes));
    ai.s = this.R() * e.len * 0.8; ai.speed = ai.cruise * 0.6;
  }
  spawnNear(ai, ref, back, opposite) {
    const sv = (opposite ? ref.e.len - ref.s : ref.s) - back; if (sv < 2) return false;
    this.startEdge(ai, ref.e, opposite ? -ref.dir : ref.dir, opposite ? 0 : ref.lane || 0); ai.s = sv;
    ai.speed = opposite ? ai.cruise * 0.6 : 0; ai.wait = 0; return true;
  }
  endNode(e, dir) { return dir > 0 ? e.b : e.a; }
  startEdge(ai, e, dir, lane) {
    ai.e = e; ai.dir = dir; ai.lane = Math.min(lane, e.lanes - 1); ai.off = 1.75 + ai.lane * LANE; ai.s = 0; ai.phase = 'road';
    ai.cruise = (this.w.track ? 32 + this.R() * 12 : e.hw ? 24 + this.R() * 7 : 10 + this.R() * 4) * ai.style;
    const n = this.w.g.nodes[this.endNode(e, dir)];
    const opts = n.e.filter(k => this.w.g.edges[k] !== e);
    const nk = opts.length ? opts[Math.floor(this.R() * opts.length)] : this.w.g.edges.indexOf(e);
    const ne = this.w.g.edges[nk], ndir = ne.a === this.endNode(e, dir) ? 1 : -1;
    ai.next = { e: ne, dir: (ne === e) ? -dir : ndir, node: this.endNode(e, dir) };
    const f = this.w.lanePos(e, dir, e.len, ai.off), f2 = this.w.lanePos(ai.next.e, ai.next.dir, 0, 1.75);
    const cr = f.fx * f2.fz - f.fz * f2.fx;
    ai.blink = ne === e ? -1 : cr > 0.35 ? 1 : cr < -0.35 ? -1 : 0;
    ai.junction = n.e.length > 2;
  }
  startTurn(ai) {
    const w = this.w, nx = ai.next, lane = Math.min(ai.lane, nx.e.lanes - 1);
    const E = w.lanePos(ai.e, ai.dir, ai.e.len, ai.off), X = w.lanePos(nx.e, nx.dir, 0, 1.75 + lane * LANE);
    const det = E.fx * X.fz - E.fz * X.fx;
    let C;
    if (nx.e === ai.e) { const n = w.g.nodes[nx.node]; C = new THREE.Vector3(n.x + E.fx * 6, 0, n.z + E.fz * 6); }
    else if (Math.abs(det) > 0.15) {
      const t = ((X.x - E.x) * X.fz - (X.z - E.z) * X.fx) / det;
      C = t > 0 && t < 40 ? new THREE.Vector3(E.x + E.fx * t, 0, E.z + E.fz * t) : new THREE.Vector3((E.x + X.x) / 2, 0, (E.z + X.z) / 2);
    } else C = new THREE.Vector3((E.x + X.x) / 2, 0, (E.z + X.z) / 2);
    ai.curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(E.x, 0, E.z), C, new THREE.Vector3(X.x, 0, X.z));
    ai.clen = Math.max(1, ai.curve.getLength()); ai.t = 0; ai.phase = 'turn'; ai.lane2 = lane;
  }
  update(dt, player, others, wet = 0) {
    const all = this.cars.filter(a => !a.asleep).map(a => ({ x: a.x, z: a.z, ref: a })).concat(others);
    for (const ai of this.cars) {
      if (ai.asleep) { ai.v.root.visible = false; continue; }
      const dodging = (ai.dodgeC || 0) > 1;
      const hx = Math.cos(ai.h), hz = -Math.sin(ai.h);
      let gap = 99;
      for (const o of all) {
        if (o.ref === ai) continue;
        if (dodging && o.ref && (o.ref.stalled || (ai.ghost > 0 && Math.cos(o.ref.h - ai.h) < 0))) continue;
        const rx = o.x - ai.x, rz = o.z - ai.z, ahead = rx * hx + rz * hz;
        if (ahead <= 0 || ahead > 40) continue;
        if (Math.abs(rx * hz - rz * hx) < (ai.phase === 'turn' ? 2.6 : 2.0)) gap = Math.min(gap, ahead - 5.5);
      }
      let target = ai.cruise * (1 - wet * 0.2);
      if (ai.phase === 'road') {
        const toEnd = ai.e.len - ai.s;
        if (ai.junction || ai.blink) target = Math.min(target, Math.max(6, Math.sqrt(2 * 3 * Math.max(0, toEnd)) + 6));
        if (ai.emStop > 0) { ai.emStop -= dt; target = Math.min(target, toEnd < 4 ? 0 : Math.sqrt(2 * 6.5 * (toEnd - 4))); }   // emergency vehicle crossing ahead
        if (ai.junction && toEnd < 3 && !ai.rogue) {
          const holder = this.res.get(ai.next.node);
          if (holder && holder !== ai && holder.phase === 'turn') target = 0;
        }
        // overtake on multi-lane roads
        if (ai.e.lanes > 1 && gap < 25 && ai.speed < ai.cruise - 3 && toEnd > 60 && !ai.lc) {
          const nl = 1 - ai.lane, noff = 1.75 + nl * LANE;
          const clear = this.cars.every(o => o === ai || o.e !== ai.e || o.dir !== ai.dir || Math.abs(o.off - noff) > 2 || Math.abs(o.s - ai.s) > 14);
          if (clear) { ai.lane = nl; ai.lc = noff; }
        }
      } else target = Math.min(target, ai.next.e === ai.e ? 4 : 7.5);
      target = Math.min(target, Math.max(0, gap * (ai.style > 1 ? 1.1 : 0.85)));
      if (ai.vcap != null) target = Math.min(target, ai.vcap);
      if (ai.holdAt != null) target = Math.min(target, ai.holdAt < 0.6 ? 0 : Math.sqrt(2 * 4 * ai.holdAt));
      if (dodging) target = Math.min(target, 7);
      ai.dodgeC = (ai.dodgeC || 0) + Math.max(-dt * 1.6, Math.min(dt * 1.6, (ai.dodge || 0) - (ai.dodgeC || 0)));
      if (ai.pulled) target = Math.min(target, ai.pull > 0.8 ? 0 : 5);
      if (ai.wait > 0) { ai.wait -= dt; target = 0; }
      if (ai.stalled) target = 0; else if (ai.yieldT > 0) { ai.yieldT -= dt; target = Math.min(target, ai.pull > 0.8 ? 0 : 4); }
      // pull over to the kerb for emergency vehicles, then ease back into the lane
      ai.pull = Math.max(0, Math.min(1, (ai.pull || 0) + ((ai.pulled || (ai.yieldT > 0 && !ai.stalled)) && ai.phase === 'road' ? dt * 0.9 : -dt * 0.35)));
      const acc = target > ai.speed ? 2.4 * ai.style : -7.5;
      ai.speed = Math.max(0, ai.speed + Math.sign(target - ai.speed) * Math.min(Math.abs(target - ai.speed), Math.abs(acc) * dt));
      ai.braking = target < ai.speed - 0.5 || ai.speed < 0.3;
      if (ai.phase === 'road') {
        ai.s += ai.speed * dt;
        if (ai.lc != null) { const d = ai.lc - ai.off; ai.off += Math.sign(d) * Math.min(Math.abs(d), dt * 1.3); if (Math.abs(d) < 0.02) ai.lc = null; }
        if (ai.s >= ai.e.len) {
          const holder = this.res.get(ai.next.node);
          if (!ai.junction || !holder || holder === ai || holder.phase !== 'turn') { this.res.set(ai.next.node, ai); this.startTurn(ai); }
          else ai.s = ai.e.len;
        }
        if (ai.phase === 'road') {
          const p = this.w.lanePos(ai.e, ai.dir, ai.s, ai.off + (ai.pull > 0 ? ai.pull * Math.max(0, ai.e.hwid - 1.15 - ai.off) : 0) - (ai.dodgeC || 0));
          ai.x = p.x; ai.z = p.z; ai.h = Math.atan2(-p.fz, p.fx);
        }
      }
      if (ai.phase === 'turn') {
        ai.t += ai.speed * dt / ai.clen;
        if (ai.t >= 1) {
          if (this.res.get(ai.next.node) === ai) this.res.delete(ai.next.node);
          const nx = ai.next; this.startEdge(ai, nx.e, nx.dir, ai.lane2);
          const p = this.w.lanePos(ai.e, ai.dir, 0, ai.off); ai.x = p.x; ai.z = p.z; ai.h = Math.atan2(-p.fz, p.fx);
        } else {
          const p = ai.curve.getPoint(ai.t), tg = ai.curve.getTangent(ai.t);
          ai.x = p.x; ai.z = p.z; ai.h = Math.atan2(-tg.z, tg.x);
        }
      }
      const v = ai.v, far = Math.hypot(ai.x - player.x, ai.z - player.z) > 380;
      v.root.visible = !far;
      if (far) continue;
      v.root.position.set(ai.x, 0, ai.z); v.root.rotation.y = ai.h;
      ai.spin += ai.speed * dt / v.r;
      v.wheelSpin(ai.spin, ai.phase === 'turn' ? -ai.blink * 0.35 : 0);
      v.setBrake(ai.braking);
      v.setBlink && v.setBlink(ai.stalled || ai.pulled ? 2 : ai.pull > 0.05 && ai.yieldT > 0 ? 1 : ai.dodgeC > 0.3 ? -1 : ai.lc != null ? (ai.lc > ai.off ? 1 : -1) : ai.blink);
      v.update && v.update(dt);
    }
  }
}

// pedestrians strolling along sidewalks of the road graph
export class RoadWalkers {
  constructor(world, kit, scene, count) {
    this.w = world; const R = rand(77);
    const streets = world.g.edges.filter(e => !e.hw);
    this.list = [];
    for (let k = 0; k < count && streets.length; k++) {
      const e = streets[Math.floor(R() * streets.length)];
      this.list.push({ e, s: R() * e.len, dir: R() < 0.5 ? 1 : -1, side: R() < 0.5 ? 1 : -1, speed: 1.1 + R() * 0.5, off: e.hwid + 1.2 + R() * 1.6 });
    }
    const src = kit.getObjectByName('PROP_Person'); src.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(src.matrixWorld).invert(); this.parts = [];
    const shirts = [0x2f5f9e, 0x9e2f2f, 0x2f8a5a, 0xd0a020, 0x444444, 0xe0e0e0, 0x7a3e9e];
    src.traverse(o => {
      if (!o.isMesh) return;
      const im = new THREE.InstancedMesh(o.geometry, o.material, Math.max(1, this.list.length));
      if (/Shirt/.test(o.material.name)) { im.material = o.material.clone(); im.material.color.set(0xffffff); for (let k = 0; k < this.list.length; k++) im.setColorAt(k, new THREE.Color(shirts[k % shirts.length])); }
      im.frustumCulled = false; scene.add(im);
      this.parts.push({ im, local: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld) });
    });
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.sc = new THREE.Vector3(1, 1, 1);
  }
  update(dt, player) {
    this.list.forEach((p, k) => {
      // step aside and pause when the player's car is close
      const near = player && Math.hypot(p.x - player.x, p.z - player.z) < 4;
      p.s += p.dir * p.speed * dt * (near ? 0 : 1);
      if (p.s < 0 || p.s > p.e.len) { p.dir *= -1; p.s = Math.max(0, Math.min(p.e.len, p.s)); }
      const q = this.w.at(p.e, p.s), rx = -q.fz * p.side, rz = q.fx * p.side;
      p.x = q.x + rx * p.off; p.z = q.z + rz * p.off;
      this.v.set(p.x, 0.12, p.z); this.q.setFromAxisAngle(Y, Math.atan2(-q.fz * p.dir, q.fx * p.dir));
      this.m.compose(this.v, this.q, this.sc);
      for (const pt of this.parts) pt.im.setMatrixAt(k, new THREE.Matrix4().multiplyMatrices(this.m, pt.local));
    });
    for (const pt of this.parts) pt.im.instanceMatrix.needsUpdate = true;
  }
}
