import * as THREE from 'three';
import { std, isLite } from '../core/materials';
import type { Game } from '../core/game';
import { RNG, clamp, rand } from '../core/rng';
import { Biome } from './biomes';
import { BuildingDef, genBuilding, Streams, facadeMaterial, roofMaterial, RoofKey, Shape } from './buildings';
import { FacadeStyle, groundTexture, roadTexture, pavingTexture } from './textures';
import { RoadGraph, REdge } from '../sim/roads';
import { MAT, Kit } from '../models/kit';
import { terrainMaterial, waterPatch } from './shaders';
import { Collapse } from './collapse';
import { streetlightGeometry, treeGeometry, palmGeometry, trafficLightGeometry } from '../models/models';

export type FacilityKind = 'powerplant' | 'substation' | 'gasfield' | 'tankfarm' | 'water' | 'comms' | 'hospital' | 'fire' | 'police' | 'dot' | 'school' | 'park';
export interface FacilitySite { kind: FacilityKind; x: number; z: number; w: number; d: number; district: number; name: string; node: number }

interface Segment { geo: THREE.BufferGeometry; start: number; count: number; orig?: Float32Array; origCol?: Float32Array }
export interface Building {
  def: BuildingDef; hp: number; maxHp: number; state: 0 | 1 | 2 | 3 | 4; // intact, damaged, critical, collapsing, rubble
  hi: Segment[]; lo: Segment[]; chunk?: Chunk; sheltered: number; fire?: number; collapse?: Collapse; hitY?: number; rubble?: THREE.Object3D;
  rebuild?: { t: number; phase: 'clear' | 'build'; dur: number; grp?: THREE.Group; scaffold?: THREE.Mesh; crane: THREE.Group; rubbleY: number };
}
interface Chunk { cx: number; cz: number; hi?: THREE.Group; lo: THREE.Group; list: Building[]; center: THREE.Vector3 }

export class City {
  roads = new RoadGraph();
  buildings: Building[] = [];
  sites: FacilitySite[] = [];
  chunks: Chunk[] = [];
  P: number; half: number; ext: number;
  group = new THREE.Group();
  hiwayRow = -1; hiwayCol = -1;
  riverRow = -1; seaZ = Infinity;
  private hf: Float32Array; private hfN: number; private hfCell = 6;
  private bucket = new Map<number, number[]>(); private bucketSize = 64;
  private lampMesh!: THREE.InstancedMesh; private lampDistrict: number[] = [];
  private tlMesh!: THREE.InstancedMesh; private tlInfo: { node: number; axis: 0 | 1 }[] = [];
  rubbleGroup = new THREE.Group();
  parkCenters: THREE.Vector3[] = []; airbase = new THREE.Vector3(); airbaseGate = 0;
  walkRects: { x0: number; x1: number; z0: number; z1: number }[] = [];
  districtCount = 5;
  private rng: RNG; calmT = 0; forceRebuild = false; private repairT = 0;

  constructor(private game: Game, public biome: Biome, public seed: number) {
    this.rng = new RNG(seed);
    this.P = biome.block + biome.road; this.half = biome.N / 2 * this.P; this.ext = this.half + 1800;
    this.hfN = Math.ceil(this.ext * 2 / this.hfCell); this.hf = new Float32Array(this.hfN * this.hfN);
    this.group.add(this.rubbleGroup);
  }

  district(x: number, z: number) {
    if (Math.abs(x) < this.P * 2 && Math.abs(z) < this.P * 2) return 4;
    return (x < 0 ? 0 : 1) + (z < 0 ? 0 : 2);
  }

  // ------------------------------------------------------------------ BUILD
  build() {
    const b = this.biome, N = b.N, P = this.P, rng = this.rng;
    this.hiwayRow = b.sea ? N : Math.floor(N * 0.3); this.hiwayCol = Math.floor(N * 0.68);
    if (b.river) this.riverRow = Math.floor(N * 0.62);
    if (b.sea) this.seaZ = this.half + 40;
    const nx = (i: number) => (i - N / 2) * P;
    const isHwRow = (j: number) => b.ringRoad ? (j === 0 || j === N) : j === this.hiwayRow;
    const isHwCol = (i: number) => b.ringRoad ? (i === 0 || i === N) : i === this.hiwayCol;
    const hwW = b.road + 16;

    // --- nodes
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) this.roads.addNode(i, j, nx(i), nx(j), false, this.district(nx(i), nx(j)));
    // --- grid edges
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const a = this.roads.node(i, j)!;
      if (i < N) { const hw = isHwRow(j); this.roads.addEdge(a, this.roads.node(i + 1, j)!, hw, hw ? b.hwLanes : (b.road >= 18 ? 4 : 2), hw ? hwW : b.road, (hw ? 'HWY ' : 'Ave ') + String.fromCharCode(65 + j) + (i + 1)); }
      if (j < N) {
        const bridge = this.riverRow >= 0 && j === this.riverRow;
        if (bridge && i % 2 === 1 && !isHwCol(i)) continue; // only every second street bridges the river
        const hw = isHwCol(i); this.roads.addEdge(a, this.roads.node(i, j + 1)!, hw, hw ? b.hwLanes : (b.road >= 18 ? 4 : 2), hw ? hwW : b.road, (hw ? 'HWY ' : 'St ') + (i + 1) + String.fromCharCode(97 + j), bridge);
      }
    }
    // --- highway spurs off-map (traffic sources/sinks)
    const far = this.half + 5200;
    const spur = (i: number, j: number, x: number, z: number, name: string) => { const o = this.roads.addNode(-100 - this.roads.nodes.length, -100, x, z, true, 0); this.roads.addEdge(this.roads.node(i, j)!, o, true, b.hwLanes, hwW, name); };
    if (!b.ringRoad) {
      spur(0, this.hiwayRow, -far, nx(this.hiwayRow), 'Interstate W'); spur(N, this.hiwayRow, far, nx(this.hiwayRow), 'Interstate E');
      spur(this.hiwayCol, 0, nx(this.hiwayCol), -far, 'Interstate N'); if (!b.sea) spur(this.hiwayCol, N, nx(this.hiwayCol), far, 'Interstate S');
    } else { spur(0, N / 2, -far, 0, 'Ring Exit W'); spur(N, N / 2, far, 0, 'Ring Exit E'); spur(N / 2, 0, 0, -far, 'Ring Exit N'); spur(N / 2, N, 0, far, 'Ring Exit S'); }

    // --- blocks
    const roadHalf = (k: number, isRow: boolean) => (isRow ? isHwRow(k) : isHwCol(k)) ? hwW / 2 : b.road / 2;
    type Block = { bi: number; bj: number; x0: number; x1: number; z0: number; z1: number; cx: number; cz: number; used: boolean; kind: 'normal' | 'park' | 'water' | 'dock' | 'facility' };
    const blocks: Block[] = [];
    for (let bi = 0; bi < N; bi++) for (let bj = 0; bj < N; bj++) {
      const x0 = nx(bi) + roadHalf(bi, false) + 2, x1 = nx(bi + 1) - roadHalf(bi + 1, false) - 2;
      const z0 = nx(bj) + roadHalf(bj, true) + 2, z1 = nx(bj + 1) - roadHalf(bj + 1, true) - 2;
      let kind: Block['kind'] = 'normal';
      if (bj === this.riverRow) kind = 'water';
      if (b.sea && bj === N - 1) kind = 'dock';
      blocks.push({ bi, bj, x0, x1, z0, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, used: false, kind });
    }
    const free = () => blocks.filter(k => k.kind === 'normal' && !k.used);
    const claim = (tx: number, tz: number, kind: FacilityKind, name: string, ring?: 'outer' | 'inner') => {
      let best: Block | undefined, bd = Infinity;
      for (const k of free()) {
        const outer = k.bi === 0 || k.bj === 0 || k.bi === N - 1 || k.bj === N - 1;
        if (ring === 'outer' && !outer) continue; if (ring === 'inner' && outer) continue;
        const d = (k.cx - tx) ** 2 + (k.cz - tz) ** 2; if (d < bd) { bd = d; best = k; }
      }
      if (!best) return;
      best.used = true; best.kind = kind === 'park' ? 'park' : 'facility';
      this.sites.push({ kind, x: best.cx, z: best.cz, w: best.x1 - best.x0, d: best.z1 - best.z0, district: this.district(best.cx, best.cz), name, node: this.roads.nearestNode(best.cx, best.cz) });
    };
    const q = this.half * 0.5;
    // parks first (metro gets a big central park)
    if (b.id === 'metro') { for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) claim(sx * P * 0.4 + P * 0.5, sz * P * 0.4 - P * 1.5, 'park', 'Central Park'); }
    else claim(-q * 0.6, q * 0.4, 'park', b.id === 'desert' ? 'Grand Plaza' : 'Memorial Park');
    // substations — one per power district
    const subTargets: [number, number][] = [[-q, -q], [q, -q], [-q, q], [q, q], [P * 0.6, P * 0.6]];
    subTargets.forEach(([x, z], i) => claim(x, z, 'substation', `Substation ${['North-West', 'North-East', 'South-West', 'South-East', 'Central'][i]}`));
    claim(P * 0.5, -P * 1.5, 'hospital', 'St. Aurelia General Hospital', 'inner'); claim(-q * 1.2, q * 1.3, 'hospital', 'Westside Medical Center');
    claim(-P * 1.5, P * 0.5, 'fire', 'Fire Station 1', 'inner'); claim(q * 1.4, q * 1.1, 'fire', 'Fire Station 7'); claim(-q * 1.5, -q * 0.6, 'fire', 'Fire Station 4');
    claim(P * 1.5, P * 1.5, 'police', 'Central Police Precinct', 'inner'); claim(-q * 1.1, q * 1.6, 'police', '9th Precinct');
    claim(q * 2, -q * 1.6, 'dot', 'DOT Maintenance Yard', 'outer');
    claim(-q * 2, q * 2, 'water', 'Water Treatment & Pumping', 'outer');
    claim(-q * 0.4, -q * 1.4, 'comms', 'Comms Tower Alpha'); claim(q * 1.6, q * 0.2, 'comms', 'Comms Tower Bravo');
    claim(q * 0.3, q * 1.5, 'school', 'Lincoln High School'); claim(-q * 1.6, -q * 1.5, 'school', 'Riverside Elementary');
    if (b.refinery) { claim(q * 1.8, q * 1.8, 'tankfarm', 'Tank Farm A', 'outer'); claim(q * 1.2, q * 1.9, 'tankfarm', 'Tank Farm B', 'outer'); claim(-q * 1.8, -q * 1.9, 'tankfarm', 'Tank Farm C', 'outer'); }
    // out-of-grid strategic facilities
    const off = this.half + 420;
    this.sites.push({ kind: 'powerplant', x: -off, z: -q * 0.9, w: 300, d: 220, district: -1, name: 'Northfield Power Station', node: this.roads.nearestNode(-off, -q * 0.9) });
    this.sites.push({ kind: 'gasfield', x: off + 60, z: q * 0.8, w: 360, d: 300, district: -1, name: 'Eastgate Gas Field & Refinery', node: this.roads.nearestNode(off, q * 0.8) });

    // --- access roads to the strategic sites outside the grid (and the airbase)
    this.airbase = new THREE.Vector3(0, 0, -(this.half + 1150));
    for (const s of [...this.sites.filter(s => s.district === -1), { kind: 'airbase', x: this.airbase.x, z: this.airbase.z + 230, w: 500, d: 160, name: 'Airbase' } as unknown as FacilitySite]) {
      const dir = new THREE.Vector2(-s.x, -s.z).normalize(); const gx = s.x + dir.x * (s.w / 2 + 6), gz = s.z + dir.y * (s.d / 2 + 6);
      const from = this.roads.nearestNode(gx, gz); const gate = this.roads.addNode(-300 - this.roads.nodes.length, -300, gx, gz, false, this.district(gx, gz)); this.roads.nodes[gate].service = true; this.roads.nodes[gate].signal = false;
      const eid = this.roads.addEdge(from, gate, false, 2, 12, `Access Rd — ${s.name}`); this.roads.edges[eid].service = true; this.roads.edges[eid].speed = 18;
      if (s.kind !== ('airbase' as FacilityKind)) s.node = gate; else this.airbaseGate = gate;
    }

    // --- buildings
    const civicEvery = b.domes ? 9 : 999; let civicCount = 0;
    for (const k of blocks) {
      if (k.kind !== 'normal') continue;
      const dist = Math.hypot(k.cx, k.cz) / (this.half * 1.2);
      const [lo, hi] = b.heights(clamp(dist, 0, 1));
      if (b.domes && (++civicCount % civicEvery === 4)) { this.civic(k); continue; }
      const nL = rng.int(b.lotsPerSide[0], b.lotsPerSide[1]), mL = rng.int(b.lotsPerSide[0], b.lotsPerSide[1]);
      const lw = (k.x1 - k.x0) / nL, ld = (k.z1 - k.z0) / mL;
      for (let a = 0; a < nL; a++) for (let c = 0; c < mL; c++) {
        if (b.houses && rng.chance(0.08)) continue;
        const interior = nL > 2 && mL > 2 && a > 0 && a < nL - 1 && c > 0 && c < mL - 1; if (interior && rng.chance(0.6)) continue; // courtyard
        const cx = k.x0 + lw * (a + 0.5), cz = k.z0 + ld * (c + 0.5);
        let h = rng.range(lo, hi) * (rng.chance(0.15) ? 0.5 : 1);
        if (h > 60 && !rng.chance(b.towerChance)) h *= 0.45;
        const cov = b.houses && h < 12 ? rng.range(0.45, 0.6) : rng.range(b.coverage * 0.85, Math.min(0.97, b.coverage * 1.15));
        let w = lw * cov, d = ld * cov;
        let shape: Shape = 'box'; let roof: RoofKey = rng.chance(0.5) ? 'roofDark' : 'roofLight'; let style: FacadeStyle = rng.weighted(b.styles);
        if (b.houses && h < 12) { shape = 'house'; style = 'house'; roof = 'roofTile'; w = Math.min(w, 14); d = Math.min(d, 12); h = rng.range(5, 7.5); }
        else if (h > 70) { shape = rng.chance(b.roundChance) ? 'round' : rng.chance(0.55) ? 'tiered' : 'box'; if (style === 'house' || style === 'industrial') style = 'glass'; }
        else if (b.id === 'european') { roof = 'roofTile'; }
        else if (style === 'house') style = 'concrete';
        this.addBuilding({ x: cx, z: cz, w, d, h, style, shape, roof });
      }
      if (b.minarets && rng.chance(0.05)) this.addBuilding({ x: k.x0 + 4, z: k.z0 + 4, w: 4, d: 4, h: rng.range(45, 70), style: 'whiteRender', shape: 'minaret', roof: 'domeWhite' });
    }

    this.walkRects = blocks.filter(k => k.kind === 'normal' || k.kind === 'park' || k.kind === 'facility').map(k => ({ x0: k.x0 - 1.2, x1: k.x1 + 1.2, z0: k.z0 - 1.2, z1: k.z1 + 1.2 }));
    this.buildChunks();
    this.buildGround(blocks);
    this.buildRoads();
    this.buildProps(blocks);
    this.game.scene.add(this.group);
  }

  private civic(k: { x0: number; x1: number; z0: number; z1: number; cx: number; cz: number }) {
    const b = this.biome; const w = (k.x1 - k.x0) * 0.6, d = (k.z1 - k.z0) * 0.6;
    const roof: RoofKey = b.id === 'desert' ? this.rng.pick<RoofKey>(['domeGold', 'domeWhite', 'domeCopper']) : 'domeCopper';
    this.addBuilding({ x: k.cx, z: k.cz, w, d, h: this.rng.range(16, 26), style: b.id === 'desert' ? 'sandstone' : 'stone', shape: 'dome', roof, civic: true });
    if (b.minarets) for (const [sx, sz] of [[-1, -1], [1, 1]]) this.addBuilding({ x: k.cx + sx * w * 0.62, z: k.cz + sz * d * 0.62, w: 4.5, d: 4.5, h: this.rng.range(50, 72), style: 'whiteRender', shape: 'minaret', roof: 'domeWhite' });
  }

  private addBuilding(o: { x: number; z: number; w: number; d: number; h: number; style: FacadeStyle; shape: Shape; roof: RoofKey; civic?: boolean }) {
    const def: BuildingDef = { id: this.buildings.length, district: this.district(o.x, o.z), seed: this.rng.int(1, 1e9), ...o };
    const hp = 60 + def.w * def.d * def.h * 0.0045;
    this.buildings.push({ def, hp, maxHp: hp, state: 0, hi: [], lo: [], sheltered: 0 });
    this.stampHeight(o.x, o.z, o.w / 2, o.d / 2, o.h);
    const bs = this.bucketSize;
    for (let x = Math.floor((o.x - o.w / 2) / bs); x <= Math.floor((o.x + o.w / 2) / bs); x++)
      for (let z = Math.floor((o.z - o.d / 2) / bs); z <= Math.floor((o.z + o.d / 2) / bs); z++) {
        const key = x * 100000 + z; if (!this.bucket.has(key)) this.bucket.set(key, []); this.bucket.get(key)!.push(def.id);
      }
  }

  private buildChunks() {
    const CS = this.P * 3; const map = new Map<string, Building[]>();
    for (const b of this.buildings) { const k = Math.floor(b.def.x / CS) + ',' + Math.floor(b.def.z / CS); if (!map.has(k)) map.set(k, []); map.get(k)!.push(b); }
    for (const [key, list] of map) {
      const [cx, cz] = key.split(',').map(Number); const c: Chunk = { cx, cz, lo: this.chunkMesh(list, false), list, center: new THREE.Vector3((cx + 0.5) * CS, 40, (cz + 0.5) * CS) };
      for (const b of list) b.chunk = c; this.group.add(c.lo); this.chunks.push(c);
    }
  }
  /** One mesh per material for a group of buildings, remembering which vertices belong to which building. */
  private chunkMesh(list: Building[], detail: boolean) {
    const streams: Streams = new Map(); const parts: { b: Building; k: string; start: number; count: number }[] = []; const done = new Map<string, number>();
    for (const b of list) { genBuilding(b.def, streams, detail); for (const [k, s] of streams) { const st = done.get(k) ?? 0; if (s.count > st) { parts.push({ b, k, start: st, count: s.count - st }); done.set(k, s.count); } } }
    const grp = new THREE.Group(); const geos = new Map<string, THREE.BufferGeometry>();
    for (const [k, s] of streams) {
      const geo = s.toGeometry(); geos.set(k, geo);
      const mat = k.startsWith('f:') ? facadeMaterial(k.slice(2) as FacadeStyle) : roofMaterial(k.slice(2) as RoofKey);
      const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = detail; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; grp.add(mesh);
    }
    for (const p of parts) (detail ? p.b.hi : p.b.lo).push({ geo: geos.get(p.k)!, start: p.start, count: p.count });
    return grp;
  }
  /** Detailed buildings are generated the first time the camera gets close or something hits them, not while loading. */
  private ensureHi(c: Chunk) { if (c.hi) return; c.hi = this.chunkMesh(c.list, true); c.hi.visible = false; this.group.add(c.hi); }

  private buildGround(blocks: { x0: number; x1: number; z0: number; z1: number; kind: string }[]) {
    const b = this.biome;
    const gt = groundTexture('#808080', 1.4, this.seed); gt.repeat.set(400, 400);
    const base = new THREE.Color(b.ground); const alt = base.clone().offsetHSL(0.02, 0.05, 0.04); const dry = base.clone().offsetHSL(-0.04, -0.08, 0.08);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000), terrainMaterial(gt, { base, alt, dry, fields: b.id !== 'desert' && b.id !== 'industrial', cityHalf: this.half, sand: b.id === 'desert' }));
    ground.rotation.x = -Math.PI / 2; if (isLite()) { const gm = ground.material as THREE.Material; gm.polygonOffset = true; gm.polygonOffsetFactor = 2; gm.polygonOffsetUnits = 8; } // no log depth there: keep the ground behind roads
    ground.receiveShadow = true; ground.name = 'ground'; this.group.add(ground);
    // block slabs (sidewalks / plazas), parks and docks merged into few meshes
    const slab: THREE.BufferGeometry[] = [], grass: THREE.BufferGeometry[] = [], dock: THREE.BufferGeometry[] = [];
    for (const k of blocks) {
      if (k.kind === 'water') continue;
      const g = new THREE.BoxGeometry(k.x1 - k.x0 + 4, 0.3, k.z1 - k.z0 + 4); { const uv = g.attributes.uv as THREE.BufferAttribute; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (k.x1 - k.x0) / 6, uv.getY(i) * (k.z1 - k.z0) / 6); } g.translate((k.x0 + k.x1) / 2, 0.15, (k.z0 + k.z1) / 2);
      (k.kind === 'park' ? grass : k.kind === 'dock' ? dock : slab).push(g);
      if (k.kind === 'park') { const p = new THREE.Vector3((k.x0 + k.x1) / 2, 0, (k.z0 + k.z1) / 2); this.parkCenters.push(p); }
    }
    const merge = (gs: THREE.BufferGeometry[], m: THREE.Material) => { if (!gs.length) return; const g = mergeAll(gs); const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; this.group.add(mesh); };
    const pave = pavingTexture(); pave.repeat.set(1, 1);
    merge(slab, std({ color: b.sidewalk, map: pave, roughness: 0.92 }));
    const gtex = groundTexture('#4f6a35', 1, 3); gtex.repeat.set(6, 6);
    merge(grass, std({ map: gtex, roughness: 0.95 }));
    merge(dock, MAT.darkConcrete);
    // water: river or sea
    const waterMat = std({ color: isLite() ? 0x1b4658 : 0x163640, roughness: 0.04, metalness: 0.55, envMapIntensity: 1.6 }); if (!isLite()) waterPatch(waterMat, this.game.waterTime);
    this.game.waterMaterial = waterMat;
    if (this.riverRow >= 0) {
      const z0 = (this.riverRow - b.N / 2) * this.P + b.road / 2, z1 = z0 + this.P - b.road;
      const w = new THREE.Mesh(new THREE.PlaneGeometry(40000, z1 - z0 + 6), waterMat); w.rotation.x = -Math.PI / 2; w.position.set(0, 0.2, (z0 + z1) / 2); this.group.add(w);
      this.stampWater(z0, z1);
    }
    if (b.sea) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(60000, 30000), waterMat); w.rotation.x = -Math.PI / 2; w.position.set(0, 0.2, this.seaZ + 15000); this.group.add(w);
      this.buildPort();
    }
  }
  private stampWater(z0: number, z1: number) { void z0; void z1; }

  private buildPort() {
    const N = this.biome.N, P = this.P; const rng = this.rng;
    // container stacks on the dock row (instanced) + gantry cranes along the quay
    const z = this.half - P / 2; const cont = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, 2.6, 12), std({ roughness: 0.6, metalness: 0.4 }), 1400);
    let n = 0; const m = new THREE.Matrix4(); const c = new THREE.Color();
    for (let i = 0; i < N && n < 1400; i++) for (let r = 0; r < 6; r++) for (let s = 0; s < 6; s++) {
      const h = rng.int(1, 4); for (let l = 0; l < h && n < 1400; l++) {
        m.makeTranslation((i - N / 2 + 0.2) * P + s * 3.2 + 10, 1.6 + l * 2.65, z - 30 + r * 13); cont.setMatrixAt(n, m);
        cont.setColorAt(n, c.setHSL(rng.pick([0.0, 0.03, 0.58, 0.33, 0.1, 0.62]), 0.55, rng.range(0.28, 0.45))); n++;
      }
    }
    cont.count = n; cont.castShadow = true; cont.receiveShadow = true; this.group.add(cont);
    for (let i = 0; i < 5; i++) {
      const crane = new THREE.Group(); const red = MAT.red; const x = (i - 2) * P * 1.6;
      const leg = (lx: number, lz: number) => { const g = new THREE.Mesh(new THREE.BoxGeometry(1.4, 44, 1.4), red); g.position.set(lx, 22, lz); crane.add(g); };
      leg(-9, -8); leg(9, -8); leg(-9, 8); leg(9, 8);
      const boom = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 110), red); boom.position.set(0, 46, 25); crane.add(boom);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(20, 6, 18), MAT.white); cab.position.set(0, 47, -2); crane.add(cab);
      crane.position.set(x, 0, this.seaZ - 14); crane.traverse(o => { (o as THREE.Mesh).castShadow = true; }); this.group.add(crane);
      this.stampHeight(x, this.seaZ - 14, 10, 10, 50);
    }
  }

  private buildRoads() {
    const city: THREE.BufferGeometry[] = [], hw: THREE.BufferGeometry[] = [], inter: THREE.BufferGeometry[] = [], barrier: THREE.BufferGeometry[] = [], bridge: THREE.BufferGeometry[] = [];
    for (const e of this.roads.edges) {
      const A = this.roads.nodes[e.a], B = this.roads.nodes[e.b];
      const len = e.len, ang = Math.atan2(B.x - A.x, B.z - A.z);
      const y = e.bridge ? 0.55 : 0.08;
      const g = new THREE.PlaneGeometry(e.width, len, 1, 1); g.rotateX(-Math.PI / 2);
      const uv = g.attributes.uv as THREE.BufferAttribute; for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * len / (e.width * 1.6));
      g.rotateY(ang); g.translate((A.x + B.x) / 2, y, (A.z + B.z) / 2);
      (e.highway ? hw : city).push(g);
      if (e.highway) { // median jersey barrier
        const mb = new THREE.BoxGeometry(0.6, 0.9, len - 4); mb.rotateY(ang); mb.translate((A.x + B.x) / 2, 0.5, (A.z + B.z) / 2); barrier.push(mb);
      }
      if (e.bridge) {
        const deck = new THREE.BoxGeometry(e.width + 3, 1.6, len); deck.rotateY(ang); deck.translate((A.x + B.x) / 2, -0.35, (A.z + B.z) / 2); bridge.push(deck);
        for (const s of [-1, 1]) { const rail = new THREE.BoxGeometry(0.4, 1.4, len); rail.translate(s * (e.width / 2 + 1.2), 1.2, 0); rail.rotateY(ang); rail.translate((A.x + B.x) / 2, 0, (A.z + B.z) / 2); bridge.push(rail);
          // arch truss
          for (let k = 0; k < 12; k++) { const t0 = k / 12 - 0.5, t1 = (k + 1) / 12 - 0.5; const h0 = 14 * (1 - (2 * t0) ** 2), h1 = 14 * (1 - (2 * t1) ** 2);
            const seg = new THREE.BoxGeometry(0.8, 0.8, Math.hypot(len / 12, h1 - h0)); seg.rotateX(-Math.atan2(h1 - h0, len / 12)); seg.translate(s * (e.width / 2 + 1.2), 1.5 + (h0 + h1) / 2, (t0 + t1) / 2 * len); seg.rotateY(ang); seg.translate((A.x + B.x) / 2, 0, (A.z + B.z) / 2); bridge.push(seg);
            const hang = new THREE.BoxGeometry(0.15, h0, 0.15); hang.translate(s * (e.width / 2 + 1.2), 1.5 + h0 / 2, t0 * len); hang.rotateY(ang); hang.translate((A.x + B.x) / 2, 0, (A.z + B.z) / 2); bridge.push(hang); } }
      }
    }
    const mp: number[] = []; // road paint: two triangles per stripe, written directly
    const stripe = (x: number, z: number, w: number, l: number, ux: number, uz: number) => { const ax = uz * w / 2, az = -ux * w / 2, bx = ux * l / 2, bz = uz * l / 2, y = 0.13; mp.push(x - ax - bx, y, z - az - bz, x - ax + bx, y, z - az + bz, x + ax + bx, y, z + az + bz, x - ax - bx, y, z - az - bz, x + ax + bx, y, z + az + bz, x + ax - bx, y, z + az - bz); };
    const gap = isLite() ? 2.6 : 1.3;
    for (const n of this.roads.nodes) { if (n.offmap || n.service) continue; let w = 0; for (const eid of n.edges) w = Math.max(w, this.roads.edges[eid].width); const g = new THREE.PlaneGeometry(w, w); g.rotateX(-Math.PI / 2); g.translate(n.x, 0.1, n.z); inter.push(g);
      if (n.edges.length < 3) continue;
      for (const eid of n.edges) { const e = this.roads.edges[eid]; if (e.service) continue; const o = this.roads.nodes[this.roads.other(e, n.id)]; const dx = o.x - n.x, dz = o.z - n.z, L = Math.hypot(dx, dz); const ux = dx / L, uz = dz / L; const ang = Math.atan2(ux, uz);
        const cw = w / 2 + 2.0; // zebra crossing
        for (let s = -e.width / 2 + 0.9; s < e.width / 2 - 0.5; s += gap) stripe(n.x + ux * cw - uz * s, n.z + uz * cw + ux * s, gap / 2, 3.2, ux, uz);
        const off = e.width / 4; stripe(n.x + ux * (cw + 2.6) + uz * off, n.z + uz * (cw + 2.6) - ux * off, e.width / 2 - 0.6, 0.5, ux, uz); } } // stop line on the inbound half
    const add = (gs: THREE.BufferGeometry[], m: THREE.Material, shadow = false) => { if (!gs.length) return; const mesh = new THREE.Mesh(mergeAll(gs), m); mesh.receiveShadow = true; mesh.castShadow = shadow; this.group.add(mesh); };
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(mp, 3)); const mn = new Float32Array(mp.length); for (let i = 1; i < mn.length; i += 3) mn[i] = 1; mg.setAttribute('normal', new THREE.BufferAttribute(mn, 3)); add([mg], std({ color: 0xe6e3da, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }));
    const roadMat = (lanes: number, h: boolean) => std({ map: roadTexture(lanes, h), roughness: 0.82, metalness: 0.0 });
    add(city, roadMat(this.biome.road >= 18 ? 4 : 2, false)); add(hw, roadMat(this.biome.hwLanes, true));
    add(inter, std({ color: 0x2f3134, roughness: 0.85 })); add(barrier, MAT.jersey, true); add(bridge, MAT.concrete, true);
    this.game.roadMaterials = [];
  }

  private buildProps(blocks: { x0: number; x1: number; z0: number; z1: number; kind: string }[]) {
    const rng = this.rng; const b = this.biome; const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const s = new THREE.Vector3(1, 1, 1); const p = new THREE.Vector3(); const up = new THREE.Vector3(0, 1, 0);
    // --- streetlights along city edges
    const lights: { x: number; z: number; rot: number; d: number }[] = [];
    for (const e of this.roads.edges) {
      const A = this.roads.nodes[e.a], B = this.roads.nodes[e.b]; if (A.offmap || B.offmap) continue;
      const dx = (B.x - A.x) / e.len, dz = (B.z - A.z) / e.len; const step = e.highway ? 48 : 36;
      for (let t = 18; t < e.len - 12; t += step) for (const side of e.highway ? [0] : [-1, 1]) {
        const off = side * (e.width / 2 + 1.2); const x = A.x + dx * t + dz * off, z = A.z + dz * t - dx * off;
        lights.push({ x, z, rot: Math.atan2(-dz * side, dx * side) + (side === 0 ? 0 : 0), d: this.district(x, z) });
      }
    }
    const sl = streetlightGeometry(); const poles = new THREE.InstancedMesh(sl.pole, MAT.darkSteel, lights.length);
    this.lampMesh = new THREE.InstancedMesh(sl.lamp, new THREE.MeshBasicMaterial({ color: 0xffffff }), lights.length);
    lights.forEach((l, i) => { q.setFromAxisAngle(up, l.rot + Math.PI / 2); m.compose(p.set(l.x, 0, l.z), q, s); poles.setMatrixAt(i, m); this.lampMesh.setMatrixAt(i, m); this.lampMesh.setColorAt(i, new THREE.Color(1, 0.8, 0.55)); this.lampDistrict.push(l.d); });
    poles.castShadow = true; this.group.add(poles, this.lampMesh);
    // --- traffic lights at signalled intersections
    const tl = trafficLightGeometry(); const sig = this.roads.nodes.filter(n => !n.offmap && n.edges.length >= 3);
    const tlPoles = new THREE.InstancedMesh(tl.pole, MAT.darkSteel, sig.length * 2); this.tlMesh = new THREE.InstancedMesh(tl.head, new THREE.MeshBasicMaterial({ color: 0xffffff }), sig.length * 2);
    let ti = 0;
    for (const n of sig) { let w = 0; for (const eid of n.edges) w = Math.max(w, this.roads.edges[eid].width);
      for (const axis of [0, 1] as const) { const ang = axis === 0 ? 0 : -Math.PI / 2; q.setFromAxisAngle(up, ang); const ox = axis === 0 ? -w / 2 - 1 : w / 2 + 1, oz = axis === 0 ? -w / 2 - 1 : -w / 2 - 1;
        m.compose(p.set(n.x + ox, 0, n.z + oz), q, s); tlPoles.setMatrixAt(ti, m); this.tlMesh.setMatrixAt(ti, m); this.tlMesh.setColorAt(ti, new THREE.Color(0, 1, 0)); this.tlInfo.push({ node: n.id, axis }); ti++; } }
    this.group.add(tlPoles, this.tlMesh);
    // --- trees: street trees + parks
    const treePts: { x: number; z: number; s: number }[] = [];
    if (b.trees !== 'none') {
      for (const k of blocks) {
        if (k.kind === 'park') { for (let i = 0; i < 70; i++) treePts.push({ x: rng.range(k.x0 + 4, k.x1 - 4), z: rng.range(k.z0 + 4, k.z1 - 4), s: rng.range(0.8, 1.4) }); continue; }
        if (k.kind !== 'normal' || !rng.chance(b.treeDensity)) continue;
        for (let x = k.x0 + 6; x < k.x1 - 4; x += 14) { treePts.push({ x, z: k.z0 - 0.5, s: rng.range(0.7, 1.1) }); treePts.push({ x, z: k.z1 + 0.5, s: rng.range(0.7, 1.1) }); }
      }
    }
    const palm = b.trees === 'palm';
    const tg = palm ? palmGeometry() : treeGeometry(); const trunks = new THREE.InstancedMesh(tg.trunk, MAT.bark, treePts.length); const crowns = new THREE.InstancedMesh(tg.crown, palm ? MAT.palm : MAT.leaf, treePts.length);
    const col = new THREE.Color();
    treePts.forEach((t, i) => { q.setFromAxisAngle(up, rng.range(0, 6.28)); m.compose(p.set(t.x, 0.3, t.z), q, s.setScalar(t.s)); trunks.setMatrixAt(i, m); crowns.setMatrixAt(i, m); crowns.setColorAt(i, col.setHSL(rng.range(0.22, 0.3), rng.range(0.3, 0.5), rng.range(0.55, 0.85))); });
    s.set(1, 1, 1); trunks.castShadow = crowns.castShadow = true; this.group.add(trunks, crowns);
  }

  // ------------------------------------------------------------------ QUERIES
  stampHeight(x: number, z: number, hw: number, hd: number, h: number, mode: 'max' | 'set' = 'max') {
    const c = this.hfCell, N = this.hfN, o = this.ext;
    const i0 = Math.max(0, Math.floor((x - hw + o) / c)), i1 = Math.min(N - 1, Math.floor((x + hw + o) / c));
    const j0 = Math.max(0, Math.floor((z - hd + o) / c)), j1 = Math.min(N - 1, Math.floor((z + hd + o) / c));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = j * N + i; this.hf[k] = mode === 'max' ? Math.max(this.hf[k], h) : h; }
  }
  heightAt(x: number, z: number) {
    const c = this.hfCell, N = this.hfN, o = this.ext; const i = Math.floor((x + o) / c), j = Math.floor((z + o) / c);
    if (i < 0 || j < 0 || i >= N || j >= N) return 0; return this.hf[j * N + i];
  }
  buildingsNear(x: number, z: number, r: number): Building[] {
    const bs = this.bucketSize; const out = new Set<number>();
    for (let i = Math.floor((x - r) / bs); i <= Math.floor((x + r) / bs); i++) for (let j = Math.floor((z - r) / bs); j <= Math.floor((z + r) / bs); j++) { const l = this.bucket.get(i * 100000 + j); if (l) for (const id of l) out.add(id); }
    const res: Building[] = [];
    for (const id of out) { const b = this.buildings[id]; const d = this.distToBuilding(b, x, z); if (d <= r) res.push(b); }
    return res;
  }
  distToBuilding(b: Building, x: number, z: number) { const dx = Math.max(0, Math.abs(x - b.def.x) - b.def.w / 2), dz = Math.max(0, Math.abs(z - b.def.z) - b.def.d / 2); return Math.hypot(dx, dz); }
  randomBuilding(rng: () => number, minH = 0): Building { for (let k = 0; k < 50; k++) { const b = this.buildings[Math.floor(rng() * this.buildings.length)]; if (b.state < 3 && b.def.h >= minH) return b; } return this.buildings[0]; }

  // ------------------------------------------------------------------ DAMAGE
  private tmpV = new THREE.Vector3();
  /** Apply blast damage. Returns buildings hit. */
  blast(pos: THREE.Vector3, radius: number, power: number): Building[] {
    const hit = this.buildingsNear(pos.x, pos.z, radius);
    for (const b of hit) {
      if (b.state >= 3) continue;
      const d = this.distToBuilding(b, pos.x, pos.z); const vd = Math.max(0, pos.y - b.def.h);
      const f = Math.pow(clamp(1 - Math.hypot(d, vd) / radius, 0, 1), 1.4); if (f <= 0) continue;
      const dmg = power * f; b.hp -= dmg; b.hitY = clamp(pos.y, 1, b.def.h - 1);
      this.scorch(b, pos, radius * 0.55, f);
      // glass shards from the face nearest the blast
      const fx = clamp(pos.x, b.def.x - b.def.w / 2, b.def.x + b.def.w / 2), fz = clamp(pos.z, b.def.z - b.def.d / 2, b.def.z + b.def.d / 2);
      this.game.fx.glass(this.tmpV.set(fx, clamp(pos.y, 3, b.def.h - 2), fz), Math.min(60, 8 + dmg * 0.3));
      const ratio = b.hp / b.maxHp;
      if (ratio <= 0) this.startCollapse(b);
      else if (ratio < 0.45 && b.state < 2) { b.state = 2; this.game.events.emit('buildingCritical', b); }
      else if (ratio < 0.85 && b.state < 1) b.state = 1;
      if (b.state >= 1 && b.state < 3 && b.fire === undefined && f > 0.25 && Math.random() < 0.75) {
        const nrm = new THREE.Vector3(fx === b.def.x + b.def.w / 2 ? 1 : fx === b.def.x - b.def.w / 2 ? -1 : 0, 0, fz === b.def.z + b.def.d / 2 ? 1 : fz === b.def.z - b.def.d / 2 ? -1 : 0);
        b.fire = this.game.fx.addFire(this.tmpV.set(fx, clamp(pos.y, 2, b.def.h * 0.9), fz).clone(), clamp(f * 1.2, 0.35, 1), Math.min(b.def.w, 18), b.def.id, false, undefined, nrm);
      }
    }
    return hit;
  }

  /** Set up to n buildings near p on fire (incendiary weapons). Existing fires spread to an extra spot instead. Returns how many caught. */
  ignite(p: THREE.Vector3, r: number, n: number): number {
    const bs = this.buildingsNear(p.x, p.z, r).filter(b => b.state < 3).sort((a, b) => this.distToBuilding(a, p.x, p.z) - this.distToBuilding(b, p.x, p.z)); let made = 0;
    for (const b of bs) { if (made >= n) break; const d = b.def;
      const fx = clamp(p.x + (Math.random() - 0.5) * 8, d.x - d.w / 2, d.x + d.w / 2), fz = clamp(p.z + (Math.random() - 0.5) * 8, d.z - d.d / 2, d.z + d.d / 2);
      const inside = Math.abs(fx - d.x) < d.w / 2 - 0.1 && Math.abs(fz - d.z) < d.d / 2 - 0.1; // landed on the roof
      const nrm = new THREE.Vector3(fx >= d.x + d.w / 2 - 0.1 ? 1 : fx <= d.x - d.w / 2 + 0.1 ? -1 : 0, 0, fz >= d.z + d.d / 2 - 0.1 ? 1 : fz <= d.z - d.d / 2 + 0.1 ? -1 : 0);
      const y = inside ? d.h + 0.5 : clamp(p.y > 4 ? p.y : 3 + Math.random() * Math.min(20, d.h * 0.4), 2, d.h - 1); const pt = new THREE.Vector3(fx, y, fz);
      const ex = b.fire !== undefined ? this.game.fx.fireById(b.fire) : undefined;
      if (ex) { ex.spots.push(pt); ex.intensity = Math.min(1, ex.intensity + 0.3); }
      else b.fire = this.game.fx.addFire(pt, 0.8, Math.min(d.w, 14), d.id, false, undefined, nrm);
      this.soot(b, pt); made++; }
    return made;
  }
  /** Soot streak from a window fire: blackens the facade above the burning spot. */
  soot(b: Building, p: THREE.Vector3) { this.scorch(b, p.clone().setY(p.y + 2.5), 5, 0.2); }
  /** Darken vertex colours and push facade vertices inward near the impact (blown-out facade). */
  scorch(b: Building, p: THREE.Vector3, r: number, f: number) {
    this.ensureHi(b.chunk!);
    for (const seg of [...b.hi, ...b.lo]) {
      keep(seg);
      const pos = seg.geo.attributes.position as THREE.BufferAttribute, col = seg.geo.attributes.color as THREE.BufferAttribute, nrm = seg.geo.attributes.normal as THREE.BufferAttribute;
      let touched = false;
      for (let i = seg.start; i < seg.start + seg.count; i++) {
        const dx = pos.getX(i) - p.x, dy = pos.getY(i) - p.y, dz = pos.getZ(i) - p.z; const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > r * r * 2.2) continue;
        const k = 1 - Math.sqrt(d2) / (r * 1.48); if (k <= 0) continue;
        const dark = Math.max(0.08, 1 - k * 1.3 * (0.5 + f));
        col.setXYZ(i, col.getX(i) * dark, col.getY(i) * dark * 0.95, col.getZ(i) * dark * 0.9);
        if (k > 0.45 && f > 0.35 && Math.abs(nrm.getY(i)) < 0.5) { const depth = (k - 0.45) * 5 * f; pos.setXYZ(i, pos.getX(i) - nrm.getX(i) * depth, pos.getY(i) - depth * 0.3, pos.getZ(i) - nrm.getZ(i) * depth); }
        touched = true;
      }
      if (touched) { col.needsUpdate = true; pos.needsUpdate = true; }
    }
  }

  private hideSegments(b: Building) {
    this.ensureHi(b.chunk!);
    for (const seg of [...b.hi, ...b.lo]) {
      keep(seg); const pos = seg.geo.attributes.position as THREE.BufferAttribute; for (let i = seg.start; i < seg.start + seg.count; i++) pos.setXYZ(i, b.def.x, -5, b.def.z); pos.needsUpdate = true; }
  }

  startCollapse(b: Building) {
    if (b.state >= 3) return;
    b.state = 3;
    this.hideSegments(b);
    b.collapse = new Collapse(this.game, b, b.hitY ?? b.def.h * 0.5);
    if (b.fire !== undefined) { this.game.fx.removeFire(b.fire); b.fire = undefined; }
    this.game.events.emit('collapseStart', b);
    this.game.audio.collapse(new THREE.Vector3(b.def.x, b.def.h * 0.3, b.def.z), b.def.h);
    // debris spills onto adjacent roads
    const spill = Math.min(45, 6 + b.def.h * 0.3);
    for (const e of this.roads.edges) {
      const A = this.roads.nodes[e.a], B = this.roads.nodes[e.b]; if (A.offmap || B.offmap) continue;
      const d = segDist(b.def.x, b.def.z, A.x, A.z, B.x, B.z) - Math.max(b.def.w, b.def.d) / 2;
      if (d < spill - e.width / 2) { e.blocked = Math.max(e.blocked, 1); this.game.events.emit('roadBlocked', e, new THREE.Vector3(b.def.x, 0, b.def.z)); }
    }
  }

  update(dt: number, cam: THREE.Camera) {
    // LOD switch per chunk
    const lodD = this.game.profile.lodDistance;
    let built = false; // at most one chunk per frame, so approaching the city never stalls
    for (const c of this.chunks) { const near = cam.position.distanceTo(c.center) <= lodD; if (near && !c.hi && !built) { this.ensureHi(c); built = true; } const hi = near && !!c.hi; if (c.hi) c.hi.visible = hi; c.lo.visible = !hi; }
    this.reconstruct(dt);
    // collapses: fracture simulation (see collapse.ts)
    for (const b of this.buildings) {
      if (b.state !== 3 || !b.collapse) continue;
      if (b.collapse.update(dt)) {
        b.collapse = undefined; b.state = 4;
        this.game.fx.dustCloud(this.tmpV.set(b.def.x, 4, b.def.z), Math.max(b.def.w, b.def.d) * 2.2, 26);
        this.game.fx.scatterRubble(b.def.x, b.def.z, b.def.w, b.def.d, Math.min(30, 6 + b.def.h * 0.2));
        b.fire = this.game.fx.addFire(new THREE.Vector3(b.def.x, this.heightAt(b.def.x, b.def.z) + 1, b.def.z), 0.6, Math.max(b.def.w, b.def.d) * 0.6, b.def.id);
        this.game.events.emit('collapsed', b);
      }
    }
  }

  private addRubble(b: Building) {
    const h = Math.min(16, 2.5 + b.def.h * 0.12);
    const g = new THREE.SphereGeometry(1, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2);
    const pos = g.attributes.position as THREE.BufferAttribute; const cols: number[] = [];
    for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); const n = 1 + (Math.random() - 0.5) * 0.35; pos.setXYZ(i, pos.getX(i) * n, y * (0.7 + Math.random() * 0.6), pos.getZ(i) * n); const c = 0.55 + Math.random() * 0.35; cols.push(c, c * 0.97, c * 0.92); }
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, MAT.rubble); mesh.scale.set(b.def.w * 0.62, h, b.def.d * 0.62); mesh.position.set(b.def.x, 0, b.def.z); mesh.castShadow = mesh.receiveShadow = true;
    this.rubbleGroup.add(mesh); b.rubble = mesh;
    this.stampHeight(b.def.x, b.def.z, b.def.w / 2, b.def.d / 2, h, 'set');
    this.game.fx.scatterRubble(b.def.x, b.def.z, b.def.w, b.def.d, Math.min(40, 6 + b.def.h * 0.25));
  }

  // ------------------------------------------------------------------ RECONSTRUCTION
  /** When the city is calm, crews repair damaged facades and rebuild collapsed buildings (clear rubble → crane + scaffolding → topped out). */
  private reconstruct(dt: number) {
    const g = this.game; const calm = g.waves.state !== 'ACTIVE' && g.threats.active.length === 0 && g.fx.fires.length < 10;
    this.calmT = calm ? this.calmT + dt : 0;
    for (const b of this.buildings) if (b.rebuild) this.stepRebuild(b, dt);
    if (!(this.forceRebuild || (g.settings.autoRebuild && this.calmT > 15))) return;
    const burning = (b: Building) => b.fire !== undefined && !!g.fx.fireById(b.fire);
    if (this.buildings.filter(b => b.rebuild).length < (this.forceRebuild ? 6 : 3)) { const next = this.buildings.find(b => b.state === 4 && !b.rebuild && !b.collapse && !burning(b)); if (next) this.beginRebuild(next); }
    this.repairT -= dt;
    if (this.repairT <= 0) { this.repairT = this.forceRebuild ? 0.3 : 1.5; const d = this.buildings.find(b => (b.state === 1 || b.state === 2) && !burning(b));
      if (d) { this.restoreSegments(d); d.hp = d.maxHp; d.state = 0; d.fire = undefined; g.fx.dustCloud(this.tmpV.set(d.def.x, 3, d.def.z), Math.max(d.def.w, d.def.d) * 0.4, 2); } }
    if (this.forceRebuild && !this.buildings.some(b => b.state === 4 || b.state === 1 || b.state === 2 || b.rebuild)) this.forceRebuild = false;
  }
  private beginRebuild(b: Building) {
    const d = b.def; const crane = towerCrane(d.h + 22); crane.position.set(d.x + d.w / 2 + 4, 0, d.z + d.d / 2 + 4); this.group.add(crane);
    if (b.fire !== undefined) { this.game.fx.removeFire(b.fire); b.fire = undefined; }
    b.rebuild = { t: 0, phase: 'clear', dur: 10, crane, rubbleY: b.rubble?.scale.y ?? 1 };
    this.game.ui.toast(`🏗 Reconstruction started — Building #${d.id}`, 'info');
  }
  private stepRebuild(b: Building, dt: number) {
    const r = b.rebuild!; const d = b.def; r.t += dt; const p = Math.min(1, r.t / r.dur);
    const jib = r.crane.getObjectByName('jib'); if (jib) jib.rotation.y += dt * 0.25;
    if (r.phase === 'clear') {
      if (b.rubble) b.rubble.scale.y = r.rubbleY * (1 - p * 0.95);
      if (Math.random() < dt * 3) this.game.fx.dustCloud(this.tmpV.set(d.x + rand(-0.4, 0.4) * d.w, 2, d.z + rand(-0.4, 0.4) * d.d), Math.max(d.w, d.d) * 0.5, 1);
      if (p >= 1) {
        if (b.rubble) { b.rubble.parent?.remove(b.rubble); b.rubble = undefined; }
        this.stampHeight(d.x, d.z, d.w / 2 + 2, d.d / 2 + 2, 0.3, 'set');
        const streams: Streams = new Map(); genBuilding(d, streams, true); const grp = new THREE.Group();
        for (const [k, s] of streams) { const mat = k.startsWith('f:') ? facadeMaterial(k.slice(2) as FacadeStyle) : roofMaterial(k.slice(2) as RoofKey); const m = new THREE.Mesh(s.toGeometry(), mat); m.position.set(-d.x, 0, -d.z); m.castShadow = true; grp.add(m); }
        grp.position.set(d.x, 0, d.z); grp.scale.y = 0.001; this.group.add(grp);
        const sc = new THREE.Mesh(new THREE.BoxGeometry(d.w + 2.4, 1, d.d + 2.4), new THREE.MeshBasicMaterial({ color: 0x9a9f94, wireframe: true, transparent: true, opacity: 0.55 })); sc.position.set(d.x, 0, d.z); this.group.add(sc);
        r.grp = grp; r.scaffold = sc; r.phase = 'build'; r.t = 0; r.dur = 14 + d.h / 5;
      }
    } else {
      const e = p * p * (3 - 2 * p); const top = Math.max(0.5, d.h * e);
      r.grp!.scale.y = Math.max(0.001, e); r.scaffold!.scale.y = top + 3; r.scaffold!.position.y = (top + 3) / 2;
      this.stampHeight(d.x, d.z, d.w / 2, d.d / 2, top, 'set');
      if (Math.random() < dt * 4) this.game.fx.sparks(this.tmpV.set(d.x + rand(-0.5, 0.5) * d.w, top, d.z + rand(-0.5, 0.5) * d.d), 4, 5); // welding
      if (p >= 1) {
        for (const o of [r.grp!, r.scaffold!, r.crane]) { this.group.remove(o); o.traverse(c => { const m = c as THREE.Mesh; if (m.geometry) m.geometry.dispose(); }); }
        this.restoreSegments(b); b.hp = b.maxHp; b.state = 0; b.hitY = undefined; b.rebuild = undefined; this.stampHeight(d.x, d.z, d.w / 2, d.d / 2, d.h);
        this.game.ui.toast(`🏗 Building #${d.id} rebuilt`, 'good'); this.game.events.emit('rebuilt', b);
      }
    }
  }
  private restoreSegments(b: Building) {
    for (const seg of [...b.hi, ...b.lo]) { if (!seg.orig) continue; const pos = seg.geo.attributes.position as THREE.BufferAttribute, col = seg.geo.attributes.color as THREE.BufferAttribute;
      (pos.array as Float32Array).set(seg.orig, seg.start * 3); (col.array as Float32Array).set(seg.origCol!, seg.start * 3); pos.needsUpdate = col.needsUpdate = true; seg.orig = seg.origCol = undefined; }
  }

  // ------------------------------------------------------------------ CITY LIGHTS
  private tlTimer = 0;
  updateLights(dt: number, night: number, power: number[]) {
    this.tlTimer += dt; const c = new THREE.Color();
    for (let i = 0; i < this.lampDistrict.length; i++) {
      const p = power[this.lampDistrict[i]] ?? 1; const on = p > 0.5 ? night : 0;
      this.lampMesh.setColorAt(i, c.setRGB(0.25 + on * 2.2, 0.24 + on * 1.7, 0.22 + on * 1.1));
    }
    this.lampMesh.instanceColor!.needsUpdate = true;
    const cycle = 26; const ph = (this.tlTimer % cycle) / cycle;
    this.tlInfo.forEach((t, i) => {
      const n = this.roads.nodes[t.node]; const p = power[n.district] ?? 1;
      if (p < 0.5) { const flash = Math.sin(this.tlTimer * 6) > 0; this.tlMesh.setColorAt(i, flash ? c.setRGB(2, 0.05, 0) : c.setRGB(0.05, 0, 0)); return; }
      const green = this.signalGreen(t.node, t.axis, ph);
      this.tlMesh.setColorAt(i, green === 'g' ? c.setRGB(0.1, 2.2, 0.4) : green === 'a' ? c.setRGB(2.4, 1.4, 0) : c.setRGB(2.2, 0.05, 0.02));
    });
    this.tlMesh.instanceColor!.needsUpdate = true;
  }
  /** Signal state for an approach axis (0 = east-west, 1 = north-south). Phase offset per node gives a green wave. */
  signalGreen(node: number, axis: 0 | 1, ph?: number): 'g' | 'a' | 'r' {
    const n = this.roads.nodes[node]; const p = ((ph ?? (this.tlTimer % 26) / 26) + (n.i + n.j) * 0.07) % 1;
    const ew = p < 0.46 ? 'g' : p < 0.5 ? 'a' : 'r'; const ns = p >= 0.5 && p < 0.96 ? 'g' : p >= 0.96 ? 'a' : 'r';
    return axis === 0 ? ew : ns;
  }

  serialize() { return this.buildings.map(b => [Math.round(b.hp), b.state]); }
  restore(data: number[][]) {
    data.forEach(([hp, st], i) => { const b = this.buildings[i]; if (!b) return; b.hp = hp; if (st >= 3) { this.hideSegments(b); b.state = 4; this.addRubble(b); } else b.state = st as 0 | 1 | 2; });
  }
}

/** Snapshot a segment's original vertices the first time it is damaged, so reconstruction can restore it. */
function keep(seg: Segment) { if (seg.orig) return; const pos = seg.geo.attributes.position.array as Float32Array, col = seg.geo.attributes.color.array as Float32Array;
  seg.orig = pos.slice(seg.start * 3, (seg.start + seg.count) * 3); seg.origCol = col.slice(seg.start * 3, (seg.start + seg.count) * 3); }
/** Tower crane: lattice mast, slewing jib with trolley and counterweight. */
function towerCrane(h: number) {
  const k = new Kit(); const y = MAT.amberPaint; k.box(1.8, h, 1.8, y, 0, h / 2, 0); k.box(4, 1.2, 4, MAT.darkConcrete, 0, 0.6, 0);
  for (let i = 0; i < h; i += 4) k.box(1.9, 0.15, 1.9, MAT.gunmetal, 0, i, 0);
  const g = k.build(); const j = new Kit(); j.box(1.2, 1.2, 46, y, 0, 0, 14); j.box(2.5, 3, 5, MAT.concrete, 0, -0.6, -7); j.box(2.2, 2.4, 2.2, MAT.glass, 1.6, -1.6, 0); j.box(0.15, 14, 0.15, MAT.gunmetal, 0, -7, 26); j.box(1.6, 0.8, 1.6, MAT.gunmetal, 0, -14, 26);
  const jib = j.build(); jib.name = 'jib'; jib.position.y = h; g.add(jib); g.traverse(o => { (o as THREE.Mesh).castShadow = true; }); return g;
}
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az; const t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
export function mergeAll(gs: THREE.BufferGeometry[]) {
  const list = gs.map(g => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); return n; });
  let total = 0; for (const g of list) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3), nrm = new Float32Array(total * 3), uv = new Float32Array(total * 2); let o = 0;
  for (const g of list) { pos.set(g.attributes.position.array as Float32Array, o * 3); nrm.set(g.attributes.normal.array as Float32Array, o * 3); if (g.attributes.uv) uv.set(g.attributes.uv.array as Float32Array, o * 2); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); out.computeBoundingSphere(); return out;
}
export type { REdge };
