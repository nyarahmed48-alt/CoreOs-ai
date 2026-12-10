// Lays the Blender city kit out on a grid using instancing (one draw call per kit mesh/material).
import * as THREE from 'three';

export const P = 64, RW = 14, BL = 50, N = 8;           // pitch, road width, block, blocks per side
export const SPAN = N * P;
export const nodePos = (i, j) => new THREE.Vector3(i * P, 0, j * P);
export const blockCenter = (i, j) => new THREE.Vector3((i + 0.5) * P, 0, (j + 0.5) * P);

// special blocks
export const PLACES = {
  taxi: { b: [3, 3], kit: 'LOT_TaxiDepot', label: 'Meridian Cabs depot' },
  garage: { b: [5, 2], kit: 'LOT_Garage', label: 'Torque & Tint garage' },
  dealer: { b: [2, 5], kit: 'LOT_Dealership', label: 'Veyra Motors dealership' },
  gas1: { b: [1, 1], kit: 'LOT_GasStation', label: 'Petrona fuel' },
  gas2: { b: [6, 5], kit: 'LOT_GasStation', label: 'Petrona fuel' },
  park1: { b: [4, 4], kit: 'LOT_Park', label: 'Central park' },
  park2: { b: [1, 6], kit: 'LOT_Park', label: 'Westside park' },
  parking: { b: [6, 1], kit: 'LOT_Parking', label: 'Car park' },
};

function rand(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export class City {
  constructor(kit, scene, quality) {
    this.kit = kit; this.scene = scene; this.q = quality;
    this.inst = new Map();         // kit name -> array of Matrix4
    this.boxes = [];               // static colliders {minX,maxX,minZ,maxZ}
    this.circles = [];             // {x,z,r}
    this.kitBox = new Map();
    this.zones = {}; this.obbs = []; this.grid = true;
    this.bounds = { minX: -45, minZ: -45, maxX: SPAN + 45, maxZ: SPAN + 45 };
    this.spawn = { x: PLACES.taxi.b[0] * P + P / 2, z: PLACES.taxi.b[1] * P + P + 3, h: 0 };
    this.build();
    const RB = rand(77); this.bumps = [];
    const usedB = new Set();
    for (let k = 0; k < 140 && this.bumps.length < 46; k++) {
      const i = Math.floor(RB() * N), j = Math.floor(RB() * (N + 1)), alongX = RB() < 0.5;
      const key = `${i},${j},${alongX}`; if (usedB.has(key)) continue; usedB.add(key);
      const x = alongX ? i * P + P / 2 + (RB() - 0.5) * 16 : j * P, z = alongX ? j * P : i * P + P / 2 + (RB() - 0.5) * 16;
      this.bumps.push({ x, z, fx: alongX ? 1 : 0, fz: alongX ? 0 : 1, hw: RW / 2 });
    }
    this.roadMats = []; this.meshes.forEach(m => { if (m.material.name === 'M_Asphalt' && !this.roadMats.includes(m.material)) this.roadMats.push(m.material); });
  }
  add(name, x, z, rotY = 0, y = 0, collide = true, scale = 1) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY), new THREE.Vector3(scale, scale, scale));
    if (!this.inst.has(name)) this.inst.set(name, []);
    this.inst.get(name).push(m);
    if (collide) {
      const bb = this.boxOf(name).clone().applyMatrix4(m);
      this.boxes.push({ minX: bb.min.x, maxX: bb.max.x, minZ: bb.min.z, maxZ: bb.max.z, h: bb.max.y });
    }
    return m;
  }
  boxOf(name) {
    if (!this.kitBox.has(name)) {
      const o = this.kit.getObjectByName(name);
      this.kitBox.set(name, new THREE.Box3().setFromObject(o));
    }
    return this.kitBox.get(name);
  }
  build() {
    const R = rand(1234);
    const c = SPAN / 2;
    // roads
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      this.add('ROAD_Cross', i * P, j * P, 0, 0, false);
      if (i < N) this.add('ROAD_Straight', i * P + P / 2, j * P, 0, 0, false);
      if (j < N) this.add('ROAD_Straight', i * P, j * P + P / 2, Math.PI / 2, 0, false);
    }
    // blocks
    const special = {};
    for (const [k, v] of Object.entries(PLACES)) special[v.b.join(',')] = k;
    const lots = [[-10.5, -10.5], [10.5, -10.5], [-10.5, 10.5], [10.5, 10.5]];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const bc = blockCenter(i, j);
      this.add('BLOCK_Base', bc.x, bc.z, 0, 0, false);
      const sp = special[i + ',' + j];
      if (sp) {
        const pl = PLACES[sp];
        // fronts face -Z (Blender -Y): rotate so the business faces the nearest street to the city centre
        this.add(pl.kit, bc.x, bc.z, 0, 0, false);
        this.collideLot(pl.kit, bc);
        this.zones[sp] = { x: bc.x, z: bc.z + 8, r: 15, ...pl };
        if (sp.startsWith('park')) this.trees(bc, R, 10);
        continue;
      }
      const d = Math.hypot(bc.x - c, bc.z - c) / P;   // distance from downtown in blocks
      if (d < 1.3 && R() < 0.7) { this.add('BLD_Tower_Glass', bc.x, bc.z, 0); continue; }
      if (d < 2.6 && R() < 0.35) {
        this.add('BLD_Office_Wide', bc.x, bc.z - 10.5, Math.PI);
        this.add(R() < 0.5 ? 'BLD_Shop_Red' : 'BLD_Shop_Blue', bc.x - 10.5, bc.z + 10.5, 0);
        this.add('BLD_Apartment_Plaster', bc.x + 10.5, bc.z + 10.5, 0);
        continue;
      }
      for (const [lx, lz] of lots) {
        const x = bc.x + lx, z = bc.z + lz;
        const rot = Math.abs(lx) > Math.abs(lz) ? (lx > 0 ? Math.PI / 2 : -Math.PI / 2) : (lz > 0 ? 0 : Math.PI);
        const rot2 = lz > 0 ? 0 : Math.PI;
        let pool;
        if (d < 1.8) pool = ['BLD_Office_Glass', 'BLD_Office_Concrete', 'BLD_Office_Glass', 'BLD_Shop_Blue'];
        else if (d < 3.2) pool = ['BLD_Apartment_Brick', 'BLD_Apartment_Plaster', 'BLD_Shop_Red', 'BLD_Shop_Blue', 'BLD_Office_Concrete'];
        else pool = ['BLD_House_A', 'BLD_House_B', 'BLD_House_A', 'BLD_Apartment_Brick', 'LOT_Grass'];
        const k = pool[Math.floor(R() * pool.length)];
        if (k === 'LOT_Grass') { this.trees({ x, z }, R, 3, 7); continue; }
        this.add(k, x, z, k.startsWith('BLD_House') ? rot : rot2);
        if (k.startsWith('BLD_House')) { const tx = x + (R() - 0.5) * 12, tz = z + (R() - 0.5) * 12; if (Math.abs(tx - x) > 6 || Math.abs(tz - z) > 6) this.tree(tx, tz, R); }
      }
    }
    // sidewalk props + traffic lights
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const bc = blockCenter(i, j);
      for (const s of [-1, 1]) {
        for (const t of [-12, 12]) {
          this.prop('PROP_StreetLight', bc.x + t, bc.z + s * 23.6, s > 0 ? Math.PI : 0, 0.2);
          this.prop('PROP_StreetLight', bc.x + s * 23.6, bc.z + t, s > 0 ? -Math.PI / 2 : Math.PI / 2, 0.2);
        }
        if (R() < 0.6) this.tree(bc.x + (R() - 0.5) * 30, bc.z + s * 23.2, R, 0.55);
        if (R() < 0.6) this.tree(bc.x + s * 23.2, bc.z + (R() - 0.5) * 30, R, 0.55);
        if (R() < 0.3) this.prop('PROP_Bench', bc.x + (R() - 0.5) * 20, bc.z + s * 22.6, s > 0 ? 0 : Math.PI, 0);
        if (R() < 0.3) this.prop('PROP_Hydrant', bc.x + s * 23.8, bc.z + (R() - 0.5) * 36, 0, 0.25);
        if (R() < 0.25) this.prop('PROP_Bin', bc.x + (R() - 0.5) * 36, bc.z + s * 23.9, 0, 0.3);
      }
    }
    // traffic lights: one per approach. Group A: travel along X, group B: along Z.
    this.signals = { A: [], B: [] };
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const c0 = nodePos(i, j);
      const ways = [];
      if (i > 0) ways.push([1, 0]); if (i < N) ways.push([-1, 0]);
      if (j > 0) ways.push([0, 1]); if (j < N) ways.push([0, -1]);
      if (ways.length < 3) continue;
      for (const [dx, dz] of ways) {
        // vehicle heading (dx,dz); prop authored for heading +X with pole at near-right corner
        const th = Math.atan2(-dz, dx);
        const off = new THREE.Vector3(-8.3, 0, 8.4).applyAxisAngle(new THREE.Vector3(0, 1, 0), th);
        const g = dx !== 0 ? 'A' : 'B';
        const m = this.add('PROP_TrafficLight', c0.x + off.x, c0.z + off.z, th, 0, false);
        this.circles.push({ x: c0.x + off.x, z: c0.z + off.z, r: 0.3 });
        this.signals[g].push(m);
      }
    }
    this.lightT = 0;
    this.instantiate();
    this.buildGround();
  }
  collideLot(kitName, bc) {
    // buildings inside the special lots (approximate footprints, authored in Blender)
    const fp = { LOT_GasStation: [[0, 13, 14, 9]], LOT_TaxiDepot: [[0, 12, 26, 14]], LOT_Dealership: [[0, 9, 30.4, 18]],
      LOT_Garage: [[0, 11, 28, 16]], LOT_Park: [[0, 0, 11, 11]], LOT_Parking: [] }[kitName] || [];  // [x, blenderY, w, d]
    for (const [x, z, w, d] of fp) this.boxes.push({ minX: bc.x + x - w / 2, maxX: bc.x + x + w / 2, minZ: bc.z - z - d / 2, maxZ: bc.z - z + d / 2 });
    if (kitName === 'LOT_GasStation') for (const x of [-7, 7]) for (const y of [-10, -2]) this.circles.push({ x: bc.x + x, z: bc.z - y, r: 0.35 });
  }
  prop(name, x, z, rot, r) { this.add(name, x, z, rot, 0, false); if (r) this.circles.push({ x, z, r }); }
  tree(x, z, R, r = 0.5) { this.add(R() < 0.6 ? 'PROP_Tree_Round' : 'PROP_Tree_Conifer', x, z, R() * 6.28, 0, false, 0.8 + R() * 0.5); this.circles.push({ x, z, r }); }
  trees(c, R, n, spread = 18) { for (let k = 0; k < n; k++) { const a = R() * 6.28, rr = 8 + R() * spread; this.tree(c.x + Math.cos(a) * rr, c.z + Math.sin(a) * rr, R); } }
  instantiate() {
    this.meshes = [];
    this.signalMats = {};
    for (const [name, mats] of this.inst) {
      const root = this.kit.getObjectByName(name);
      if (!root) { console.warn('missing kit piece', name); continue; }
      root.updateMatrixWorld(true);
      const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
      root.traverse(o => {
        if (!o.isMesh) return;
        const local = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
        const big = name.startsWith('BLD') || name.startsWith('LOT');
        const im = new THREE.InstancedMesh(o.geometry, o.material, mats.length);
        mats.forEach((m, k) => im.setMatrixAt(k, new THREE.Matrix4().multiplyMatrices(m, local)));
        im.castShadow = this.q > 0 && (big || name.startsWith('PROP_Tree'));
        im.receiveShadow = this.q > 0;
        im.computeBoundingSphere();
        this.scene.add(im); this.meshes.push(im);
      });
    }
    // signal lamps: separate instanced meshes per group so each group can switch colour
    for (const g of ['A', 'B']) {
      this.signalMats[g] = {};
      for (const [nm, col] of [['PROP_Signal_Red', 0xff2010], ['PROP_Signal_Amber', 0xffa000], ['PROP_Signal_Green', 0x20ff60]]) {
        const src = this.kit.getObjectByName(nm); if (!src) continue;
        let mesh = null; src.traverse(o => { if (o.isMesh && !mesh) mesh = o; });
        const mat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: col, emissiveIntensity: 0 });
        const im = new THREE.InstancedMesh(mesh.geometry, mat, this.signals[g].length);
        this.signals[g].forEach((m, k) => im.setMatrixAt(k, m));
        im.computeBoundingSphere(); this.scene.add(im);
        this.signalMats[g][nm.split('_')[2]] = mat;
      }
    }
  }
  buildGround() {
    const g = new THREE.PlaneGeometry(4000, 4000); g.rotateX(-Math.PI / 2);
    const m = new THREE.MeshStandardMaterial({ color: 0x3d5a2a, roughness: 1 });
    const ground = new THREE.Mesh(g, m); ground.position.set(SPAN / 2, -0.12, SPAN / 2); ground.receiveShadow = this.q > 0;
    this.scene.add(ground);
    // distant hills ring
    const hills = new THREE.Group(); const hm = new THREE.MeshStandardMaterial({ color: 0x4a6a3a, roughness: 1, flatShading: true });
    const R = rand(99);
    for (let k = 0; k < 40; k++) {
      const a = k / 40 * Math.PI * 2, d = 900 + R() * 400, h = 60 + R() * 160;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(180 + R() * 150, h, 7), hm);
      cone.position.set(SPAN / 2 + Math.cos(a) * d, h / 2 - 5, SPAN / 2 + Math.sin(a) * d); hills.add(cone);
    }
    this.scene.add(hills);
    // ring of trees on the city edge (instanced)
    const Rt = rand(5);
    for (let k = 0; k < 120; k++) {
      const side = k % 4, t = Rt() * (SPAN + 80) - 40, o = -22 - Rt() * 30;
      const x = side === 0 ? t : side === 1 ? t : side === 2 ? o : SPAN - o, z = side === 0 ? o : side === 1 ? SPAN - o : t;
      const m4 = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), new THREE.Vector3(1.2, 1.2, 1.2));
      (this.edgeTrees ||= []).push(m4);
    }
    const tree = this.kit.getObjectByName('PROP_Tree_Conifer');
    tree.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(tree.matrixWorld).invert();
    tree.traverse(o => {
      if (!o.isMesh) return;
      const local = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      const im = new THREE.InstancedMesh(o.geometry, o.material, this.edgeTrees.length);
      this.edgeTrees.forEach((m, i) => im.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(m, local)));
      im.computeBoundingSphere(); this.scene.add(im);
    });
  }
  // traffic-light cycle: A green 14s, amber 3, all-red 1.5, B green 14, amber 3, all-red 1.5
  updateLights(dt) {
    this.lightT = (this.lightT + dt) % 37;
    const t = this.lightT;
    const st = { A: t < 14 ? 'Green' : t < 17 ? 'Amber' : 'Red', B: t >= 18.5 && t < 32.5 ? 'Green' : t >= 32.5 && t < 35.5 ? 'Amber' : 'Red' };
    this.state = st;
    for (const g of ['A', 'B']) for (const c of ['Red', 'Amber', 'Green']) {
      const m = this.signalMats[g][c]; if (m) m.emissiveIntensity = st[g] === c ? 3 : 0.02;
    }
  }
  route(from, to) {
    const c = v => Math.max(0, Math.min(N, Math.round(v / P)));
    const a = c(from.x), b = c(from.z), cc = c(to.x), d = c(to.z);
    return [[from.x, from.z], [a * P, b * P], [cc * P, b * P], [cc * P, d * P], [to.x, to.z]];
  }
  mapLines() {
    const L = [];
    for (let i = 0; i <= N; i++) { L.push({ pts: [[i * P, 0], [i * P, SPAN]], w: 14 }); L.push({ pts: [[0, i * P], [SPAN, i * P]], w: 14 }); }
    return L;
  }
  axisState(dx) { return this.state[dx !== 0 ? 'A' : 'B']; }
  groundY(x, z) {
    const lx = ((x % P) + P) % P, lz = ((z % P) + P) % P;
    const inBlock = lx > RW / 2 && lx < P - RW / 2 && lz > RW / 2 && lz < P - RW / 2 && x > 0 && z > 0 && x < SPAN && z < SPAN;
    return inBlock ? 0.15 : 0;
  }
  // sidewalk spot next to a block side (for passengers)
  curbSpot(R) {
    const i = Math.floor(R() * N), j = Math.floor(R() * N), side = Math.floor(R() * 4), t = (R() - 0.5) * 30;
    const bc = blockCenter(i, j);
    const d = [[0, -1], [1, 0], [0, 1], [-1, 0]][side];
    const walk = new THREE.Vector3(bc.x + d[0] * 23 + (d[0] ? 0 : t), 0.15, bc.z + d[1] * 23 + (d[1] ? 0 : t));
    const road = new THREE.Vector3(bc.x + d[0] * 28.5 + (d[0] ? 0 : t), 0, bc.z + d[1] * 28.5 + (d[1] ? 0 : t));
    return { walk, road, face: Math.atan2(-d[1], d[0]) };
  }
}

// Ambient pedestrians: instanced figures walking around block perimeters.
export class Walkers {
  constructor(kit, scene, count) {
    this.list = [];
    const R = rand(77);
    for (let k = 0; k < count; k++) {
      const i = Math.floor(R() * N), j = Math.floor(R() * N);
      this.list.push({ bc: blockCenter(i, j), p: R() * 4, dir: R() < 0.5 ? 1 : -1, speed: 1.1 + R() * 0.5, off: 22 + R() * 2.5 });
    }
    const src = kit.getObjectByName('PROP_Person'); src.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(src.matrixWorld).invert();
    this.parts = [];
    const shirts = [0x2f5f9e, 0x9e2f2f, 0x2f8a5a, 0xd0a020, 0x444444, 0xe0e0e0, 0x7a3e9e];
    src.traverse(o => {
      if (!o.isMesh) return;
      const im = new THREE.InstancedMesh(o.geometry, o.material, count);
      if (/Shirt/.test(o.material.name)) { im.material = o.material.clone(); im.material.color.set(0xffffff); for (let k = 0; k < count; k++) im.setColorAt(k, new THREE.Color(shirts[k % shirts.length])); }
      im.frustumCulled = false; scene.add(im);
      this.parts.push({ im, local: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld) });
    });
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(1, 1, 1);
  }
  update(dt) {
    const Y = new THREE.Vector3(0, 1, 0);
    this.list.forEach((w, k) => {
      w.p = (w.p + w.dir * w.speed * dt / (2 * w.off) + 4) % 4;
      const side = Math.floor(w.p), t = (w.p - side) * 2 - 1, o = w.off;
      const pts = [[t * o, -o, 1, 0], [o, t * o, 0, 1], [-t * o, o, -1, 0], [-o, -t * o, 0, -1]][side];
      this.v.set(w.bc.x + pts[0], 0.15, w.bc.z + pts[1]);
      const hx = pts[2] * w.dir, hz = pts[3] * w.dir;
      this.q.setFromAxisAngle(Y, Math.atan2(-hz, hx));
      this.m.compose(this.v, this.q, this.s);
      for (const p of this.parts) p.im.setMatrixAt(k, new THREE.Matrix4().multiplyMatrices(this.m, p.local));
    });
    for (const p of this.parts) p.im.instanceMatrix.needsUpdate = true;
  }
}
