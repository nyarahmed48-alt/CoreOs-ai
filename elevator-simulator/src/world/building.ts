import * as THREE from 'three';
import { BUILDING } from '../config';
import type { Simulation } from '../sim/simulation';
import { Registry } from './interact';
import { fromTemplate, Kit } from './kit';
import { lampMat, M, plate, Screen } from './materials';

const FH = BUILDING.floorHeight, NF = BUILDING.floors, SX = BUILDING.shaftX;
export const PLAN = { x0: -10, x1: 10, z0: 0.24, z1: 11, ceil: 2.75, door: { w: 1.1, h: 2.1 }, base: -4.4, machine: 43.1, backZ: -2.75 };
export type Rect = [number, number, number, number]; // x0, z0, x1, z1
export const floorName = (f: number) => (f === 0 ? 'L' : String(f + 1));
const THEMES = ['lobby', 'office', 'clinic', 'office', 'studio', 'office', 'library', 'office', 'studio', 'clinic', 'office', 'lounge'] as const;
type Theme = (typeof THEMES)[number];
export const THEME_NAMES: Record<Theme, string> = { lobby: 'Lobby', office: 'Offices', clinic: 'Clinic', studio: 'Design studio', library: 'Library', lounge: 'Sky lounge' };
export const floorTheme = (f: number) => THEMES[f];

function furniture(theme: Theme): { kit: Kit; solid: Rect[] } {
  const k = new Kit(), solid: Rect[] = [];
  const S = (x: number, z: number, w: number, d: number) => solid.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2]);
  const chair = (x: number, z: number, a: number, m: THREE.Material = M.fabric) => { const c = Math.cos(a), s = Math.sin(a); k.box(m, 0.46, 0.07, 0.46, x, 0.46, z, [0, a, 0]); k.box(m, 0.44, 0.5, 0.06, x - s * 0.22, 0.76, z - c * 0.22, [0, a, 0]); k.cyl(M.steelDark, 0.03, 0.42, x, 0.23, z); k.cyl(M.steelDark, 0.24, 0.04, x, 0.03, z, 'y', 10); };
  const desk = (x: number, z: number) => { k.box(M.wood, 1.6, 0.04, 0.75, x, 0.74, z); for (const a of [-0.74, 0.74]) k.box(M.graphite, 0.05, 0.72, 0.68, x + a, 0.36, z); k.box(M.black, 0.62, 0.36, 0.03, x, 1.08, z - 0.2); k.box(M.steelDark, 0.05, 0.16, 0.05, x, 0.84, z - 0.22); k.box(M.black, 0.42, 0.015, 0.14, x, 0.77, z + 0.08); S(x, z, 1.7, 0.85); chair(x, z + 0.62, Math.PI); };
  const sofa = (x: number, z: number, a: number, w = 1.9, m: THREE.Material = M.fabricWarm) => { const along = Math.abs(Math.sin(a)) > 0.5; const s = Math.sin(a), c = Math.cos(a); k.box(m, w, 0.28, 0.8, x, 0.3, z, [0, a, 0]); k.box(m, w, 0.5, 0.2, x - s * 0.36, 0.62, z - c * 0.36, [0, a, 0]); for (const q of [-1, 1]) k.box(m, 0.16, 0.42, 0.8, x + c * q * (w / 2), 0.42, z - s * q * (w / 2), [0, a, 0]); k.box(M.black, w * 0.9, 0.1, 0.6, x, 0.1, z, [0, a, 0]); S(x, z, along ? 0.95 : w + 0.2, along ? w + 0.2 : 0.95); };
  const plant = (x: number, z: number, h = 1.5) => { k.cyl(M.graphite, 0.2, 0.42, x, 0.21, z, 'y', 14, 0.25); for (let i = 0; i < 11; i++) { const a = i * 2.4, l = h * (0.55 + (i % 4) * 0.13); k.add(M.leaf, new THREE.ConeGeometry(0.07, l, 4, 1), [x + Math.cos(a) * 0.17, 0.42 + l * 0.45, z + Math.sin(a) * 0.17], [Math.sin(a) * 0.42, 0, -Math.cos(a) * 0.42]); } S(x, z, 0.5, 0.5); };
  const table = (x: number, z: number, r: number, h: number) => { k.cyl(M.woodDark, r, 0.04, x, h, z, 'y', 24); k.cyl(M.steelDark, 0.04, h, x, h / 2, z); k.cyl(M.steelDark, r * 0.55, 0.03, x, 0.02, z, 'y', 18); S(x, z, r * 1.7, r * 1.7); };
  const shelf = (x: number, z: number, w = 1.8) => { for (const y of [0.1, 0.55, 1, 1.45, 1.9]) k.box(M.wood, w, 0.03, 0.34, x, y, z); for (const s of [-1, 1]) k.box(M.wood, 0.03, 2, 0.34, x + (s * w) / 2, 1, z); for (let r = 0; r < 4; r++) for (let i = 0; i < w / 0.062 - 2; i++) { const h = 0.2 + ((i * 37 + r * 13) % 11) * 0.013; k.box([M.blue, M.green, M.leaf, M.woodDark, M.red, M.white][(i * 7 + r * 3) % 6], 0.045, h, 0.22, x - w / 2 + 0.07 + i * 0.062, 0.12 + r * 0.45 + h / 2, z); } S(x, z, w, 0.45); };
  if (theme === 'lobby') {
    k.box(M.woodDark, 3.2, 1.05, 0.7, -6.2, 0.52, 4.2); k.box(M.steel, 3.3, 0.05, 0.85, -6.2, 1.08, 4.2); k.box(M.black, 0.5, 0.32, 0.03, -6.6, 1.3, 4.1); S(-6.2, 4.2, 3.4, 0.95); chair(-6.2, 3.3, 0);
    sofa(6, 4, Math.PI / 2 + Math.PI); sofa(6, 7.2, -Math.PI / 2); table(7.6, 5.6, 0.5, 0.42); plant(9.2, 1); plant(-9.2, 1); plant(9.2, 9.8, 1.9); plant(-9.2, 9.8, 1.9);
    for (const x of [-3.6, 3.6]) { k.box(M.concrete, 0.5, FH - 0.3, 0.5, x, (FH - 0.3) / 2, 8.4); S(x, 8.4, 0.6, 0.6); }
    k.box(M.rubber, 3.4, 0.02, 1.6, 0, 0.012, 9.7);
  } else if (theme === 'office') { for (const x of [-7.6, -4.9, 4.9, 7.6]) for (const z of [4, 6.6, 9.2]) desk(x, z); plant(-2.6, 10.2); plant(2.6, 10.2); k.box(M.white, 2.4, 1.2, 0.03, -7, 1.5, 0.3); }
  else if (theme === 'clinic') { k.box(M.white, 2.6, 1.02, 0.6, 5.6, 0.51, 3.2); k.box(M.steel, 2.7, 0.04, 0.72, 5.6, 1.04, 3.2); S(5.6, 3.2, 2.8, 0.8); for (let i = 0; i < 5; i++) { chair(-8.6 + i * 0.75, 1.0, 0, M.fabric); chair(-8.6 + i * 0.75, 6, Math.PI, M.fabric); } S(-7.1, 1, 3.8, 0.6); S(-7.1, 6, 3.8, 0.6); k.box(M.plaster, 0.1, 2.7, 4, 4, 1.35, 8.9); S(4, 8.9, 0.2, 4); plant(-3.2, 10); plant(9.2, 1); table(-7, 3.4, 0.4, 0.45); }
  else if (theme === 'studio') { for (const x of [-6.4, 6.4]) { k.box(M.wood, 3.4, 0.05, 1.3, x, 0.92, 6.4); for (const a of [-1.5, 1.5]) k.box(M.yellow, 0.06, 0.9, 1.1, x + a, 0.45, 6.4); S(x, 6.4, 3.5, 1.4); for (let i = 0; i < 6; i++) k.box([M.white, M.blue, M.brass][i % 3], 0.2 + (i % 3) * 0.08, 0.12 + (i % 4) * 0.09, 0.2, x - 1.2 + i * 0.45, 1.02 + (i % 4) * 0.045, 6.3); } shelf(-7, 0.6); shelf(7, 0.6); plant(-2.4, 10.2); }
  else if (theme === 'library') { for (const z of [3.6, 6, 8.4]) for (const x of [-7.4, -5.3, 5.3, 7.4]) shelf(x, z, 1.9); table(0, 6.6, 0.8, 0.74); chair(0, 7.8, Math.PI); chair(-1.2, 6.6, Math.PI / 2); chair(1.2, 6.6, -Math.PI / 2); }
  else { sofa(-6.6, 8.6, Math.PI, 2.4); sofa(6.6, 8.6, Math.PI, 2.4); for (const x of [-3, 0, 3]) { table(x, 7.6, 0.42, 0.74); chair(x - 0.7, 7.6, Math.PI / 2, M.fabricWarm); chair(x + 0.7, 7.6, -Math.PI / 2, M.fabricWarm); } k.box(M.woodDark, 0.7, 1.08, 4, -8.6, 0.54, 3.4); k.box(M.steel, 0.85, 0.05, 4.1, -8.6, 1.1, 3.4); S(-8.6, 3.4, 0.95, 4.2); for (let i = 0; i < 9; i++) k.cyl([M.green, M.brass, M.glass][i % 3], 0.04, 0.3, -9.7, 1.5, 1.8 + i * 0.36); plant(9.2, 1); plant(9.2, 10, 1.9); }
  return { kit: k, solid };
}

export class Building {
  group = new THREE.Group(); solids: Rect[][] = [];
  facade = new THREE.Group(); floors: THREE.Group[] = []; private furn: THREE.Group[] = [];
  private landing: THREE.InstancedMesh; private hall: THREE.InstancedMesh; private screens: Screen[] = [];
  private lanterns: THREE.InstancedMesh; private mtx = new THREE.Matrix4(); private col = new THREE.Color();
  private landingPos = new Float32Array(NF * 2).fill(-1);
  exitLamps = lampMat(0x3dff7c, 0.9);
  fixtures: { x: number; y: number; z: number }[] = [];

  constructor(private sim: Simulation, reg: Registry, onStairs: () => void) {
    const { x0, x1, z0, z1, ceil } = PLAN, W = x1 - x0, D = z1 - z0, dw = PLAN.door.w, dh = PLAN.door.h;
    // --- one storey shell, shared by all floors ---
    const shell = (floorMat: THREE.Material) => {
      const k = new Kit();
      k.box(floorMat, W, 0.06, D, 0, -0.03, (z0 + z1) / 2); k.box(M.concrete, W, 0.2, D, 0, -0.16, (z0 + z1) / 2);
      k.box(M.ceiling, W, 0.04, D, 0, ceil, (z0 + z1) / 2);
      // core wall with two landing openings
      const zc = 0.17, t = 0.14, xs = [x0, SX[0] - dw / 2 - 0.08, SX[0] + dw / 2 + 0.08, SX[1] - dw / 2 - 0.08, SX[1] + dw / 2 + 0.08, x1];
      for (const i of [0, 2, 4]) { const a = xs[i], b = xs[i + 1]; k.box(i === 2 ? M.steel : M.plaster, b - a, ceil, t, (a + b) / 2, ceil / 2, zc); }
      for (const cx of SX) {
        k.box(M.plaster, dw + 0.16, ceil - dh - 0.08, t, cx, (ceil + dh + 0.08) / 2, zc);
        for (const s of [-1, 1]) k.box(M.steel, 0.08, dh + 0.08, 0.2, cx + s * (dw / 2 + 0.04), (dh + 0.08) / 2, 0.16);
        k.box(M.steel, dw + 0.16, 0.08, 0.2, cx, dh + 0.04, 0.16); k.box(M.machined, dw + 0.1, 0.03, 0.2, cx, -0.012, 0.13);
      }
      k.box(M.graphite, W, 0.1, 0.02, 0, 0.05, z0 + 0.005);
      // stair door
      k.box(M.graphite, 1.05, 2.15, 0.05, 5.2, 1.075, z0 + 0.02); k.box(M.steel, 0.9, 2.05, 0.06, 5.2, 1.03, z0 + 0.03); k.box(M.chrome, 0.2, 0.04, 0.07, 5.5, 1.05, z0 + 0.08);
      // glazing and mullions
      for (let x = x0; x <= x1 + 0.01; x += 2) k.box(M.graphite, 0.09, FH, 0.14, x, FH / 2 - 0.15, z1);
      for (const s of [x0, x1]) for (let z = 1.2; z < z1; z += 2.4) k.box(M.graphite, 0.12, FH, 0.09, s, FH / 2 - 0.15, z);
      k.box(M.graphite, W, 0.5, 0.1, 0, -0.05, z1); k.box(M.graphite, W, 0.7, 0.1, 0, 3.1, z1);
      for (const s of [x0, x1]) { k.box(M.graphite, 0.1, 0.5, D, s, -0.05, (z0 + z1) / 2); k.box(M.graphite, 0.1, 0.7, D, s, 3.1, (z0 + z1) / 2); }
      return k;
    };
    const lamps = new Kit(); for (const x of [-7, -3.5, 0, 3.5, 7]) for (const z of [2, 5.5, 9]) lamps.box(M.lamp, 1.2, 0.03, 0.3, x, ceil - 0.03, z);
    const glassK = new Kit(); glassK.box(M.glass, W, 2.6, 0.02, 0, 1.45, z1); for (const s of [x0, x1]) glassK.box(M.glass, 0.02, 2.6, D, s, 1.45, (z0 + z1) / 2);
    const tTile = shell(M.tile).template(), tCarpet = shell(M.carpet).template(), tLamp = lamps.template(), tGlass = glassK.template();
    const furn = new Map<Theme, { t: ReturnType<Kit['template']>; solid: Rect[] }>();
    for (const th of new Set(THEMES)) { const f = furniture(th); furn.set(th, { t: f.kit.template(), solid: f.solid }); }
    for (let f = 0; f < NF; f++) {
      const g = new THREE.Group(); g.position.y = f * FH; const th = THEMES[f];
      g.add(fromTemplate(th === 'lobby' || th === 'clinic' || th === 'lounge' ? tTile : tCarpet), fromTemplate(tLamp), fromTemplate(tGlass));
      const fu = fromTemplate(furn.get(th)!.t, true); g.add(fu); this.furn.push(fu); this.solids.push(furn.get(th)!.solid);
      const n = plate(floorName(f), 0.5, 0.5, { bg: '#f0b90f', fg: '#17191b' }); n.position.set(3.4, 1.75, z0 + 0.012); g.add(n);
      const tn = plate(THEME_NAMES[th].toUpperCase(), 0.9, 0.13); tn.position.set(3.4, 1.36, z0 + 0.012); g.add(tn);
      const st = plate('STAIRS', 0.5, 0.13, { bg: '#1f7a45' }); st.position.set(5.2, 2.32, z0 + 0.05); g.add(st);
      const ex = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.16, 0.05), this.exitLamps); ex.position.set(5.2, 2.52, z0 + 0.05); g.add(ex);
      const door = new THREE.Mesh(new THREE.BoxGeometry(1, 2.1, 0.2), new THREE.MeshBasicMaterial({ visible: false })); door.position.set(5.2, 1.05, z0 + 0.1); g.add(door);
      reg.add(door, { label: 'Stairs: walk to another level', press: onStairs });
      this.floors.push(g); this.group.add(g);
      for (const x of [-5, 0, 5]) this.fixtures.push({ x, y: f * FH + 2.15, z: 3.6 });
    }
    // --- landing doors: two centre-opening panels per opening, instanced ---
    const panel = new THREE.BoxGeometry(dw / 2, dh, 0.035);
    this.landing = new THREE.InstancedMesh(panel, M.steel, NF * 4); this.landing.castShadow = this.landing.receiveShadow = true; this.landing.frustumCulled = false; this.group.add(this.landing);
    reg.add(this.landing, { label: 'Landing doors', part: 'landingDoors' });
    // --- hall buttons, lanterns and position displays ---
    const bgeo = new THREE.CylinderGeometry(0.034, 0.034, 0.025, 20).rotateX(Math.PI / 2);
    this.hall = new THREE.InstancedMesh(bgeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), NF * 2); this.hall.frustumCulled = false;
    for (let f = 0; f < NF; f++) for (const u of [0, 1]) this.hall.setMatrixAt(f * 2 + u, this.mtx.makeTranslation(0, f * FH + (u ? 1.2 : 1.05), z0 + 0.018));
    this.group.add(this.hall);
    reg.add(this.hall, { label: 'Call button', press: (_d, h) => { const i = h?.instanceId ?? 0; sim.dispatch.press(i >> 1, i & 1 ? 1 : -1); this.onClick(); } });
    const hk = new Kit(); hk.box(M.graphite, 0.16, 0.42, 0.012, 0, 1.13, z0 + 0.003); const hp = hk.template();
    const arrow = (u: number) => new THREE.ConeGeometry(0.05, 0.08, 3).rotateZ(u ? 0 : Math.PI);
    this.lanterns = new THREE.InstancedMesh(arrow(1), new THREE.MeshBasicMaterial({ color: 0xffffff }), NF * 4); this.lanterns.frustumCulled = false; this.group.add(this.lanterns);
    const flip = new THREE.Matrix4().makeRotationZ(Math.PI);
    for (let f = 0; f < NF; f++) {
      const g = fromTemplate(hp); g.position.y = f * FH; this.group.add(g); this.floors[f].add(g); g.position.y = 0;
      SX.forEach((cx, i) => { for (const u of [0, 1]) { this.mtx.makeTranslation(cx + (u ? 0.42 : -0.42), f * FH + dh + 0.26, z0 + 0.03); if (!u) this.mtx.multiply(flip); this.lanterns.setMatrixAt(f * 4 + i * 2 + u, this.mtx); } });
    }
    SX.forEach((cx) => { const s = new Screen(0.42, 0.18, 192); this.screens.push(s); for (let f = 0; f < NF; f++) { const m = f ? s.mesh.clone() : s.mesh; m.position.set(cx, dh + 0.26, z0 + 0.02); this.floors[f].add(m); } });

    // --- exterior: roof, back wall, base ---
    const ext = new Kit(0.25); const top = NF * FH;
    ext.box(M.concrete, W + 0.3, 0.5, D + 3.3, 0, top + 0.05, (z1 + PLAN.backZ) / 2);
    for (const [w, d, x, z] of [[W + 0.3, 0.2, 0, z1 + 0.1], [0.2, D + 3.2, x0 - 0.05, 4.1], [0.2, D + 3.2, x1 + 0.05, 4.1]] as const) ext.box(M.graphite, w, 0.9, d, x, top + 0.7, z);
    ext.box(M.steelDark, 2.4, 1.3, 1.8, -7.5, top + 0.95, 8); ext.box(M.steelDark, 2.4, 1.3, 1.8, 7.5, top + 0.95, 8); for (const x of [-7.5, 7.5]) { ext.cyl(M.black, 0.6, 0.1, x, top + 1.65, 8); ext.ring(M.steel, 0.62, 0.03, x, top + 1.7, 8, 'y'); }
    this.facade.add(ext.build());
    const back = new Kit(0.25); back.box(M.plasterDark, W + 0.2, top + 0.4, 0.2, 0, top / 2, PLAN.backZ - 0.12); for (const s of [-1, 1]) { back.box(M.plasterDark, 0.2, top + 0.4, 3, s * (x1), top / 2, -1.25); back.box(M.plasterDark, x1 - 2.75, top, 0.1, s * (x1 + 2.75) / 2, top / 2, 0.06); }
    this.facade.add(back.build());
    this.group.add(this.facade); this.update(0, 0, true);
  }
  onClick: () => void = () => {};

  /** LOD: furniture only near the viewer, or everywhere when seen from outside. */
  setFocus(y: number, wide: boolean, quality: number) {
    for (let f = 0; f < NF; f++) { const near = Math.abs(f * FH + 1.5 - y) < (wide ? (quality > 1 ? 99 : 14) : 5); this.furn[f].visible = near; this.floors[f].visible = wide || Math.abs(f * FH + 1.5 - y) < 9; }
  }
  update(alpha: number, light: number, force = false) {
    const dw = PLAN.door.w, dh = PLAN.door.h; let dirty = force;
    this.sim.cars.forEach((c, i) => {
      const q = this.sim.prev[i], pos = q.door + (c.doors.pos - q.door) * alpha;
      for (let f = 0; f < NF; f++) {
        const v = f === c.doors.floor && Math.abs(c.hoist.x - f * FH) < 0.35 ? pos : 0, k = f * 2 + i;
        if (Math.abs(this.landingPos[k] - v) < 1e-4) continue; this.landingPos[k] = v; dirty = true;
        for (const s of [0, 1]) this.landing.setMatrixAt(k * 2 + s, this.mtx.makeTranslation(SX[i] + (s ? 1 : -1) * (dw / 4 + v * dw * 0.5), f * FH + dh / 2, 0.075));
      }
      for (let f = 0; f < NF; f++) for (const u of [0, 1]) { const here = f === c.floor && c.doors.pos > 0.05 && c.state === 'idle' && Math.abs(c.levelError) < 0.2; const on = here && (c.dir === 0 || (u ? c.dir > 0 : c.dir < 0)); this.lanterns.setColorAt(f * 4 + i * 2 + u, this.col.setRGB(on && light > 0 ? 0.35 : 0.03, on && light > 0 ? 1.5 : 0.035, on && light > 0 ? 0.6 : 0.035)); }
      const t = c.driveFault || !c.fuseOk || !c.safety.chainClosed || c.outOfService ? '--' : floorName(c.floor);
      this.screens[i].text([[`${c.hoist.v > 0.05 ? '▲' : c.hoist.v < -0.05 ? '▼' : ' '}${t}`, c.outOfService || c.driveFault ? '#ff5a3c' : '#ffd34a']], light > 0.05 && c.fuseOk, true);
    });
    if (dirty) this.landing.instanceMatrix.needsUpdate = true;
    for (let f = 0; f < NF; f++) for (const u of [0, 1]) { const hide = (f === 0 && !u) || (f === NF - 1 && u); const on = this.sim.dispatch.has(f, u ? 1 : -1) && light > 0; this.hall.setColorAt(f * 2 + u, on ? this.col.setRGB(1.6, 1.05, 0.2) : this.col.setRGB(hide ? 0.03 : 0.32, hide ? 0.03 : 0.33, hide ? 0.03 : 0.34)); }
    this.hall.instanceColor!.needsUpdate = true; this.lanterns.instanceColor!.needsUpdate = true;
  }
}
