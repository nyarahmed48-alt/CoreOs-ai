import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { BUILDING, SAFETY, TRAVEL } from '../config';
import type { Elevator } from '../sim/controller';
import type { Simulation } from '../sim/simulation';
import { floorName, PLAN } from './building';
import { Controls3D } from './controls3d';
import { Registry } from './interact';
import { Kit } from './kit';
import { lampMat, M, plate, Screen, canvasTexture } from './materials';
import { MAX_ROPES, pulley, RopeArc, RopeFall, ROPE_R } from './ropes3d';

const FH = BUILDING.floorHeight, NF = BUILDING.floors, MY = PLAN.machine;
export const Z = { car: -1.0, live1: -1.2, cwt: -2.25, live2: -2.09, dead2: -2.41 };
export const SHEAVE_Y = MY + 1.15;
const DEF_R = 0.16, DEF_Y = MY + 0.42, DEF_Z = Z.live2 + DEF_R, CP_R = 0.2, WP_R = 0.16, CP_Y = 2.98, WP_Y = 3.05, PIT = -BUILDING.pitDepth;

/** Everything belonging to one elevator: shaft equipment, car, counterweight and machine. */
export class Elevator3D {
  group = new THREE.Group(); car = new THREE.Group(); cwt = new THREE.Group(); front = new THREE.Group(); cx: number;
  private carPulley: THREE.Group; private cwtPulley: THREE.Group; private sheave: THREE.Group; private deflector: THREE.Group;
  private falls: { live1: RopeFall; dead1: RopeFall; live2: RopeFall; dead2: RopeFall }; private arc: RopeArc; private gov: RopeFall[] = [];
  private govWheel = new THREE.Group(); private weights: THREE.Object3D[] = []; private govJaw!: THREE.Object3D; private tension = new THREE.Group();
  private doors: THREE.Mesh[] = []; private opWheel!: THREE.Object3D; private fan = new THREE.Group(); private motorFan = new THREE.Group(); private wedges: THREE.Object3D[] = []; private gearLinks: THREE.Object3D[] = [];
  private calipers: THREE.Object3D[] = []; private disc!: THREE.Mesh; private discMat = M.machined.clone(); private pads: THREE.Mesh[] = []; private padMat = M.black;
  private rollers: THREE.Object3D[] = []; private buffers: THREE.Object3D[] = []; private cable: { a: THREE.Mesh; b: THREE.Mesh; loop: THREE.Mesh }; private chain: { a: THREE.Mesh; b: THREE.Mesh; loop: THREE.Mesh; tex: THREE.Texture };
  private buttons: { mat: THREE.MeshStandardMaterial }[] = []; private display: Screen; private driveScreen: Screen; private mirror: Reflector; private mirrorStatic: THREE.Mesh;
  private leds: THREE.MeshStandardMaterial[] = []; private relays: THREE.Mesh[] = []; private relayState = 0; private stackLamps: THREE.MeshStandardMaterial[] = [];
  carLamp = lampMat(0xfff0d8, 1); private emLamp = lampMat(0x7dffa0, 0); private carSpot: THREE.MeshStandardMaterial; private rbJaw!: THREE.Object3D; private limitArms: THREE.Object3D[] = []; private sensors: THREE.MeshStandardMaterial[] = [];
  private coils = new THREE.Group(); private frays = new THREE.Group(); private oil = new THREE.Group(); private built = ''; private motorMat = M.blue.clone();
  arrows: { car: THREE.ArrowHelper[]; cwt: THREE.ArrowHelper[]; sheave: THREE.ArrowHelper[] };
  carY = 0; cwtY = TRAVEL;

  constructor(private sim: Simulation, public id: number, private reg: Registry, ctl: Controls3D) {
    const cx = (this.cx = BUILDING.shaftX[id]); this.group.add(this.car, this.cwt, this.front); this.car.position.x = cx; this.cwt.position.set(cx, 0, Z.cwt);
    this.carSpot = this.carLamp;
    this.buildShaft(); this.buildCar(ctl); this.buildCwt(); this.buildMachine(ctl);
    this.carPulley = pulley(CP_R, 0.3, 8); this.carPulley.position.set(0, CP_Y, Z.car); this.car.add(this.part(this.carPulley, 'carPulley', 'Car pulley'));
    this.cwtPulley = pulley(WP_R, 0.3, 8); this.cwtPulley.position.set(0, WP_Y, 0); this.cwt.add(this.part(this.cwtPulley, 'cwtPulley', 'Counterweight pulley'));
    this.sheave = pulley(0.25, 0.32, 10, 5); this.group.add(this.part(this.sheave, 'sheave', 'Traction sheave'));
    this.deflector = pulley(DEF_R, 0.32, 10, 4); this.deflector.position.set(cx, DEF_Y, DEF_Z); this.group.add(this.part(this.deflector, 'deflector', 'Deflector pulley'));
    this.falls = { live1: new RopeFall(this.group, cx, Z.live1), dead1: new RopeFall(this.group, cx, Z.car + CP_R), live2: new RopeFall(this.group, cx, Z.live2), dead2: new RopeFall(this.group, cx, Z.dead2) };
    this.arc = new RopeArc(this.group, cx);
    for (const f of Object.values(this.falls)) this.part(f.mesh, 'ropes', 'Suspension ropes'); this.part(this.arc.mesh, 'ropes', 'Suspension ropes');
    // travelling cable and compensation chain
    const cab = (r: number, mat: THREE.Material) => { const a = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 8, 1, true).translate(0, -0.5, 0), mat), b = a.clone(), loop = new THREE.Mesh(new THREE.TorusGeometry(1, 1, 8, 20, Math.PI), mat); this.group.add(a, b, loop); return { a, b, loop }; };
    this.cable = cab(0.018, M.black); this.cable.loop.geometry = new THREE.TorusGeometry(0.24, 0.018, 8, 20, Math.PI).rotateZ(Math.PI);
    for (const o of Object.values(this.cable)) this.part(o, 'cable', 'Travelling cable');
    const tex = (M.chain.map as THREE.Texture).clone(); const cm = M.chain.clone(); cm.map = tex;
    const strip = () => { const g = new THREE.PlaneGeometry(0.05, 1).translate(0, -0.5, 0), m = new THREE.Mesh(g, cm), n = new THREE.Mesh(g, cm); n.rotation.y = Math.PI / 2; m.add(n); this.group.add(m); return m; };
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.014, 6, 20, Math.PI).rotateZ(Math.PI).rotateY(Math.PI / 2), M.steelDark); this.group.add(loop);
    this.chain = { a: strip(), b: strip(), loop, tex }; for (const o of [this.chain.a, this.chain.b, loop]) this.part(o, 'chain', 'Compensation chain');
    const arrow = (c: number) => { const a = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 1, c, 0.18, 0.1); a.visible = false; (a.line.material as THREE.LineBasicMaterial).depthTest = false; (a.cone.material as THREE.MeshBasicMaterial).depthTest = false; const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1, 8).translate(0, 0.5, 0), a.cone.material as THREE.Material); a.line.add(shaft); a.renderOrder = 10; a.traverse((o) => (o.renderOrder = 10)); this.group.add(a); return a; };
    this.arrows = { car: [arrow(0x4fb0ff), arrow(0xffb000), arrow(0xff5a3c), arrow(0xffffff)], cwt: [arrow(0x4fb0ff), arrow(0xffb000)], sheave: [arrow(0x4fb0ff), arrow(0x4fb0ff), arrow(0x52e07c)] };
    this.display = this.car.userData.display; this.driveScreen = this.group.userData.drive; this.mirror = this.car.userData.mirror; this.mirrorStatic = this.car.userData.mirrorStatic;
    this.cable.a.position.z = 0;
  }
  private part<T extends THREE.Object3D>(o: T, id: string, label: string): T { this.reg.add(o, { label, part: id, car: this.id }); return o; }

  private buildShaft() {
    const { cx } = this, top = MY - 0.2, H = top - PIT, mid = (top + PIT) / 2, k = new Kit(0.4);
    // side walls, rear wall and pit floor; the front wall is separate so the cutaway can hide it
    const out = this.id === 0 ? -1 : 1;
    k.box(M.shaftWall, 0.15, H, 2.9, cx + out * 1.28, mid, -1.32); k.box(M.shaftWall, 2.6, H, 0.12, cx, mid, -2.72); k.box(M.shaftWall, 0.1, H, 2.9, cx - out * 1.4, mid, -1.32);
    k.box(M.concrete, 2.7, 0.2, 2.9, cx, PIT - 0.1, -1.32); this.group.add(k.build({ cast: false }));
    const fk = new Kit(0.4), dw = PLAN.door.w, dh = PLAN.door.h;
    for (let f = 0; f < NF; f++) { const y = f * FH; fk.box(M.shaftWall, 2.7, FH - dh - 0.02, 0.05, cx, y + dh + (FH - dh) / 2, 0.02); for (const s of [-1, 1]) fk.box(M.shaftWall, (2.7 - dw) / 2, dh + 0.04, 0.05, cx + s * (dw + (2.7 - dw) / 2) / 2, y + dh / 2, 0.02); fk.box(M.galv, 1.9, 0.12, 0.09, cx, y + dh + 0.16, -0.02); fk.box(M.black, 0.16, 0.12, 0.07, cx, y + dh + 0.16, -0.07); }
    fk.box(M.shaftWall, 2.7, -PIT, 0.05, cx, PIT / 2, 0.02); fk.box(M.shaftWall, 2.7, top - NF * FH, 0.05, cx, (top + NF * FH) / 2, 0.02); this.front.add(fk.build({ cast: false }));
    // guide rails (T section)
    const rails = new Kit(); const rail = (x: number, z: number, dx: number, w: number) => { rails.box(M.rail, 0.062, H, 0.014, x, mid, z); rails.box(M.galv, 0.012, H, w, x + dx * 0.036, mid, z); };
    rail(cx - 1.02, Z.car, -1, 0.09); rail(cx + 1.02, Z.car, 1, 0.09); rail(cx - 0.56, Z.cwt, -1, 0.07); rail(cx + 0.56, Z.cwt, 1, 0.07); this.group.add(this.part(rails.build(), 'rails', 'Guide rails'));
    const bk = new Kit(); for (let y = -0.9; y < top; y += 2.5) { for (const s of [-1, 1]) { bk.box(M.galv, 0.17, 0.09, 0.012, cx + s * 1.13, y, Z.car - 0.05); bk.box(M.galv, 0.012, 0.09, 0.14, cx + s * 1.19, y, Z.car); bk.box(M.galv, 0.012, 0.08, 0.36, cx + s * 0.6, y, Z.cwt - 0.22); for (const q of [-0.03, 0.03]) bk.cyl(M.steelDark, 0.009, 0.02, cx + s * 1.09, y + q, Z.car - 0.036, 'z', 6); } }
    this.group.add(this.part(bk.build({ cast: false }), 'brackets', 'Rail brackets'));
    // shaft lights, position sensors
    const lk = new Kit(); for (let y = 1.8; y < top; y += 3.5) { lk.box(M.lampShaft, 0.06, 0.5, 0.06, cx - 1.14, y, -0.4); lk.box(M.black, 0.04, 0.6, 0.1, cx - 1.18, y, -0.4); } this.group.add(this.part(lk.build({ cast: false }), 'shaftLights', 'Shaft lights'));
    for (let f = 0; f < NF; f++) { const m = lampMat(0xff3322, 0.2); this.sensors.push(m); const sk = new Kit(); sk.box(M.black, 0.05, 0.16, 0.05, cx + 1.1, f * FH + 0.4, -0.5); sk.box(m, 0.015, 0.03, 0.052, cx + 1.073, f * FH + 0.44, -0.5); sk.box(M.galv, 0.1, 0.02, 0.05, cx + 1.14, f * FH + 0.4, -0.5); this.group.add(this.part(sk.build({ cast: false }), 'sensors', `Landing sensor, floor ${floorName(f)}`)); }
    for (const y of [-SAFETY.finalLimit - 0.05, TRAVEL + SAFETY.finalLimit + 0.05]) { const g = new THREE.Group(), kk = new Kit(); kk.box(M.yellow, 0.07, 0.13, 0.06, 0, 0, 0); kk.box(M.galv, 0.12, 0.02, 0.05, 0.06, 0, 0); g.add(kk.build()); const arm = new THREE.Group(); const a = new Kit(); a.box(M.steel, 0.13, 0.014, 0.014, -0.065, 0, 0); a.cyl(M.rubber, 0.02, 0.02, -0.13, 0, 0, 'z', 12); arm.add(a.build()); arm.position.z = 0.035; g.add(arm); g.position.set(cx + 1.1, y + 2.0, -1.45); this.group.add(this.part(g, 'limits', 'Final limit switch')); this.limitArms.push(arm); }
    // pit: buffers, ladder, governor tension weight, stop switch
    for (const [z, x] of [[Z.car, 0], [Z.cwt, 0]] as const) { const g = new THREE.Group(), b = new Kit(); b.cyl(M.castIron, 0.13, 0.5, 0, 0.25, 0); b.cyl(M.castIron, 0.19, 0.04, 0, 0.02, 0); b.bolts(M.steel, 6, 0.16, 0, 0.05, 0, 'y'); b.cyl(M.yellow, 0.135, 0.05, 0, 0.45, 0); g.add(b.build()); const p = new THREE.Group(), pk = new Kit(); pk.cyl(M.chrome, 0.065, 0.62, 0, -0.29, 0); pk.cyl(M.rubber, 0.12, 0.05, 0, 0.02, 0); p.add(pk.build()); p.position.y = 0.9; g.add(p); this.buffers.push(p); g.position.set(cx + x, PIT, z); this.group.add(this.part(g, 'buffers', 'Oil buffer')); }
    const lad = new Kit(); for (const s of [0, 0.34]) lad.cyl(M.yellow, 0.018, 2.9, cx - 0.98 + s, PIT + 1.45, -0.09); for (let i = 0; i < 9; i++) lad.cyl(M.yellow, 0.013, 0.34, cx - 0.81, PIT + 0.25 + i * 0.3, -0.09, 'x', 8); this.group.add(this.part(lad.build(), 'ladder', 'Pit ladder'));
    // governor rope loop and tension weight
    const gx = cx + 0.9, gz = -0.62; this.gov = [new RopeFall(this.group, gx, gz + 0.13, 0.0045, 1), new RopeFall(this.group, gx, gz - 0.13, 0.0045, 1)]; for (const g of this.gov) this.part(g.mesh, 'governor', 'Governor rope');
    const tw = pulley(0.13, 0.05, 1, 4); this.tension.add(tw); this.tension.userData.w = tw; const wk = new Kit(); wk.box(M.castIron, 0.1, 0.18, 0.3, 0, -0.27, 0); wk.box(M.steelDark, 0.02, 0.3, 0.05, 0.04, -0.12, 0); this.tension.add(wk.build()); this.tension.position.set(gx, PIT + 0.6, gz); this.group.add(this.part(this.tension, 'governor', 'Governor tension weight'));
  }

  private buildCar(ctl: Controls3D) {
    const { car } = this, w = 0.87, zb = -1.88, zf = -0.14, h = 2.32, zc = (zb + zf) / 2, d = zf - zb;
    const fr = new Kit(); for (const s of [-1, 1]) { fr.beam(M.graphite, 3.35, 0.12, 0.07, s * 0.945, 1.22, Z.car, 'y'); fr.box(M.steelDark, 0.03, 0.3, 0.3, s * 0.935, 2.6, Z.car); fr.bolts(M.steel, 6, 0.1, s * 0.965, 2.6, Z.car, 'x', 0.01); fr.tube(M.steelDark, [[s * 0.92, 0.9, Z.car], [s * 0.89, -0.1, -0.3]], 0.012); fr.tube(M.steelDark, [[s * 0.92, 0.9, Z.car], [s * 0.89, -0.1, -1.7]], 0.012); }
    fr.beam(M.graphite, 1.95, 0.2, 0.09, 0, 2.86, Z.car - 0.1, 'x'); fr.beam(M.graphite, 1.95, 0.2, 0.09, 0, 2.86, Z.car + 0.1, 'x'); fr.beam(M.graphite, 1.95, 0.16, 0.2, 0, -0.38, Z.car, 'x');
    for (const s of [-1, 1]) fr.box(M.steelDark, 0.03, 0.26, 0.32, s * 0.19, 2.98, Z.car); fr.cyl(M.machined, 0.03, 0.46, 0, CP_Y, Z.car, 'x', 14); car.add(this.part(fr.build(), 'carFrame', 'Car frame (sling)'));
    const pf = new Kit(); pf.box(M.steelDark, 1.8, 0.1, d + 0.06, 0, -0.07, zc); pf.box(M.rubber, 1.74, 0.02, d, 0, -0.008, zc); pf.box(M.machined, 1.15, 0.03, 0.1, 0, -0.015, -0.1); pf.box(M.hazard, 1.15, 0.24, 0.01, 0, -0.16, -0.05); car.add(this.part(pf.build(), 'platform', 'Platform'));
    const lc = new Kit(); for (const a of [-1, 1]) for (const b of [-1, 1]) { lc.cyl(M.chrome, 0.05, 0.08, a * 0.6, -0.22, Z.car + b * 0.35); lc.box(M.copper, 0.12, 0.03, 0.05, a * 0.6, -0.17, Z.car + b * 0.35); } lc.beam(M.graphite, 1.7, 0.09, 0.09, 0, -0.28, Z.car - 0.35, 'x'); lc.beam(M.graphite, 1.7, 0.09, 0.09, 0, -0.28, Z.car + 0.35, 'x'); car.add(this.part(lc.build(), 'loadCell', 'Load cell'));
    // cabin
    const cb = new Kit(); const W = M.steel;
    for (const s of [-1, 1]) { for (let i = 0; i < 3; i++) cb.box(W, 0.025, h - 0.06, d / 3 - 0.012, s * w, h / 2, zb + (d / 3) * (i + 0.5)); cb.box(M.steelDark, 0.02, h, d, s * (w + 0.02), h / 2, zc); cb.box(W, 0.3, h, 0.035, s * 0.72, h / 2, zf); }
    for (let i = 0; i < 3; i++) cb.box(W, 0.568, h - 0.06, 0.025, -0.58 + i * 0.58, h / 2, zb); cb.box(M.steelDark, 1.78, h, 0.02, 0, h / 2, zb - 0.02); cb.box(W, 1.16, h - 2.1, 0.035, 0, (h + 2.1) / 2, zf);
    cb.box(M.graphite, 1.74, 0.09, 0.012, 0, 0.05, zb + 0.02); for (const s of [-1, 1]) cb.box(M.graphite, 0.012, 0.09, d, s * (w - 0.018), 0.05, zc);
    cb.cyl(M.chrome, 0.018, 1.4, 0, 0.92, zb + 0.07, 'x', 14); for (const s of [-1, 0, 1]) cb.cyl(M.chrome, 0.011, 0.06, s * 0.6, 0.92, zb + 0.04, 'z', 8); cb.cyl(M.chrome, 0.018, 1.2, -w + 0.065, 0.92, zc, 'z', 14); for (const s of [-1, 1]) cb.cyl(M.chrome, 0.011, 0.05, -w + 0.04, 0.92, zc + s * 0.5, 'x', 8);
    cb.box(M.steelDark, 1.78, 0.04, d + 0.04, 0, h + 0.02, zc); cb.box(M.white, 1.7, 0.02, d - 0.04, 0, h - 0.03, zc); car.add(this.part(cb.build(), 'cabin', 'Cabin'));
    const li = new Kit(); for (const x of [-0.52, 0.52]) li.box(this.carLamp, 0.26, 0.015, 1.3, x, h - 0.045, zc); li.box(this.emLamp, 0.12, 0.018, 0.07, 0, h - 0.046, -0.32); car.add(this.part(li.build({ cast: false }), 'carLights', 'Car lights'));
    // fan
    const fg = new Kit(); fg.ring(M.steelDark, 0.14, 0.012, 0, h - 0.05, zc, 'y'); fg.ring(M.steelDark, 0.09, 0.005, 0, h - 0.052, zc, 'y'); fg.box(M.steelDark, 0.28, 0.006, 0.01, 0, h - 0.052, zc); fg.box(M.steelDark, 0.01, 0.006, 0.28, 0, h - 0.052, zc); const fgr = fg.build({ cast: false }); fgr.add(this.fan); const bl = new Kit(); for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; bl.box(M.black, 0.11, 0.004, 0.05, Math.cos(a) * 0.065, 0, Math.sin(a) * 0.065, [0.4, -a, 0]); } this.fan.add(bl.build({ cast: false })); this.fan.position.set(0, h - 0.042, zc); car.add(this.part(fgr, 'fan', 'Car fan'));
    // mirror on the rear wall
    const mg = new THREE.PlaneGeometry(1.1, 1.05), mir = new Reflector(mg, { textureWidth: 768, textureHeight: 768, color: 0xc8d0d2, clipBias: 0.003 }); mir.position.set(0, 1.55, zb + 0.016); mir.visible = false;
    const ms = new THREE.Mesh(mg, M.chrome); ms.position.copy(mir.position); car.add(mir, this.part(ms, 'mirror', 'Mirror')); this.reg.add(mir, { label: 'Mirror', part: 'mirror', car: this.id }); car.userData.mirror = mir; car.userData.mirrorStatic = ms;
    // operating panel on the right wall
    const cop = new THREE.Group(); cop.position.set(w - 0.014, 1.28, -0.52); cop.rotation.y = -Math.PI / 2; car.add(cop);
    const ck = new Kit(); ck.box(M.steelDark, 0.36, 1.12, 0.02, 0, 0, 0); ck.box(M.steel, 0.33, 1.09, 0.012, 0, 0, 0.008); cop.add(this.part(ck.build(), 'cop', 'Car operating panel'));
    const disp = new Screen(0.26, 0.12, 256); disp.mesh.position.set(0, 0.45, 0.017); cop.add(disp.mesh); car.userData.display = disp;
    for (let f = 0; f < NF; f++) {
      const t = canvasTexture(64, 64, (g) => { g.fillStyle = '#222'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#fff'; g.font = '700 34px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(floorName(f), 32, 34); }, false);
      const mat = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.4 });
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.016, 22), [M.chrome, mat, M.chrome]); b.rotation.x = Math.PI / 2; b.rotation.y = 0; b.position.set(f % 2 ? 0.055 : -0.055, 0.02 - 0.0 + (Math.floor(f / 2) - 2.5) * 0.072 + 0.13, 0.02);
      (b.material as THREE.Material[])[1] = mat; t.center.set(0.5, 0.5); t.rotation = Math.PI / 2 * 0; b.rotation.set(Math.PI / 2, 0, 0); cop.add(b); this.buttons.push({ mat });
      const e = () => this.sim.cars[this.id]; this.reg.add(b, { label: `Floor ${floorName(f)}`, press: () => { const c = e(); if (c.mode === 'auto') { if (c.floor === f && c.state === 'idle') c.openDoor(); else c.carCalls[f] = true; } this.onClick(); } });
    }
    const pre = `c${this.id}.`; const o = { scale: 0.62, plateW: 0.12 };
    ctl.add(cop, pre + 'open', 'push', -0.055, -0.155, 0.014, { ...o, color: 0x9fd4ff }); ctl.add(cop, pre + 'close', 'push', 0.055, -0.155, 0.014, { ...o, color: 0x9fd4ff });
    ctl.add(cop, pre + 'alarm', 'push', -0.055, -0.245, 0.014, { ...o, color: 0xffc21a }); ctl.add(cop, pre + 'estop', 'mushroom', 0.055, -0.245, 0.014, { ...o, scale: 0.72 });
    ctl.add(cop, pre + 'lever', 'lever', 0, -0.4, 0.02, { scale: 0.9, label: 'MANUAL DRIVE' }); ctl.add(cop, pre + 'manual', 'selector', -0.11, -0.42, 0.014, o); ctl.add(cop, pre + 'fan', 'selector', 0.115, -0.42, 0.014, o);
    const np = plate(`CAR ${this.id + 1}   1000 kg   13 PERSONS`, 0.26, 0.03); np.position.set(0, 0.365, 0.016); cop.add(np);
    // doors, operator, interlock, light curtain
    const dg = new THREE.BoxGeometry(0.555, 2.1, 0.03); for (const s of [-1, 1]) { const m = new THREE.Mesh(dg, M.steel); m.castShadow = m.receiveShadow = true; m.position.set(s * 0.2775, 1.05, -0.075); car.add(this.part(m, 'carDoors', 'Car doors')); this.doors.push(m); }
    const op = new Kit(); op.box(M.galv, 1.9, 0.2, 0.06, 0, 2.28, -0.05); op.box(M.black, 1.5, 0.012, 0.03, 0, 2.36, -0.0); op.box(M.black, 1.5, 0.012, 0.03, 0, 2.23, -0.0); op.box(M.graphite, 0.24, 0.17, 0.16, 0.55, 2.45, -0.1); op.cyl(M.steelDark, 0.06, 0.16, 0.25, 2.45, -0.1, 'x'); car.add(this.part(op.build(), 'doorOperator', 'Door operator'));
    this.opWheel = new THREE.Group(); const ow = new Kit(); ow.cyl(M.machined, 0.065, 0.03, 0, 0, 0, 'z'); ow.box(M.yellow, 0.1, 0.012, 0.034, 0, 0, 0); this.opWheel.add(ow.build()); this.opWheel.position.set(0.75, 2.295, 0.0); car.add(this.opWheel);
    const il = new Kit(); il.box(M.yellow, 0.13, 0.09, 0.07, -0.32, 2.45, -0.06); il.box(M.steel, 0.03, 0.12, 0.02, -0.22, 2.43, -0.03); car.add(this.part(il.build(), 'interlock', 'Door interlock'));
    const lcu = new Kit(); for (const s of [-1, 1]) { lcu.box(M.black, 0.02, 1.9, 0.03, s * 0.565, 1.0, -0.115); for (let i = 0; i < 16; i++) lcu.box(M.red, 0.004, 0.012, 0.012, s * 0.554, 0.12 + i * 0.12, -0.115); } car.add(this.part(lcu.build({ cast: false }), 'lightCurtain', 'Light curtain'));
    // roof
    const ht = new Kit(); ht.box(M.yellow, 0.55, 0.035, 0.42, -0.45, h + 0.06, -1.55); ht.box(M.black, 0.14, 0.03, 0.03, -0.45, h + 0.09, -1.42); for (const s of [-1, 1]) ht.cyl(M.steel, 0.014, 0.08, -0.45 + s * 0.2, h + 0.08, -1.75, 'x', 8); car.add(this.part(ht.build(), 'hatch', 'Escape hatch'));
    const ra = new Kit(); const Y = h + 0.06; for (const [x, z] of [[-0.85, -1.84], [0.85, -1.84], [-0.85, -0.3], [0.85, -0.3]]) ra.cyl(M.yellow, 0.016, 0.7, x, Y + 0.35, z, 'y', 10); for (const y of [Y + 0.35, Y + 0.7]) { ra.cyl(M.yellow, 0.016, 1.7, 0, y, -1.84, 'x', 10); for (const s of [-1, 1]) ra.cyl(M.yellow, 0.016, 1.54, s * 0.85, y, -1.07, 'z', 10); } car.add(ra.build());
    const ib = new THREE.Group(); ib.position.set(0.42, h + 0.42, -0.42); ib.rotation.x = -0.5; ib.rotation.y = Math.PI; const ik = new Kit(); ik.box(M.yellow, 0.46, 0.26, 0.09, 0, 0, -0.03); ik.cyl(M.steelDark, 0.02, 0.36, 0, -0.28, -0.05); ib.add(this.part(ik.build(), 'roofControls', 'Inspection controls')); car.add(ib);
    const q = { scale: 0.72, plateW: 0.13 }; ctl.add(ib, pre + 'inspection', 'selector', -0.165, 0.02, 0.018, q); ctl.add(ib, pre + 'inspUp', 'push', -0.055, 0.02, 0.018, { ...q, color: 0xffffff }); ctl.add(ib, pre + 'inspDown', 'push', 0.055, 0.02, 0.018, { ...q, color: 0x333333 }); ctl.add(ib, pre + 'estop', 'mushroom', 0.165, 0.02, 0.018, q);
    // roller guides and safety gear
    for (const y of [-0.42, 2.98]) for (const s of [-1, 1]) { const g = new THREE.Group(), rk = new Kit(); rk.box(M.steelDark, 0.12, 0.02, 0.2, 0, -0.07, 0); g.add(rk.build()); const mk = (x: number, z: number, ax: 'x' | 'z') => { const r = new THREE.Group(), a = new Kit(); a.cyl(M.rubber, 0.055, 0.028, 0, 0, 0, ax, 18); a.cyl(M.machined, 0.022, 0.034, 0, 0, 0, ax, 10); a.box(M.yellow, ax === 'x' ? 0.036 : 0.012, 0.03, ax === 'x' ? 0.012 : 0.036, 0, 0.034, 0); r.add(a.build()); r.position.set(x, 0, z); r.userData.ax = ax; r.userData.s = s; g.add(r); this.rollers.push(r); }; mk(0, 0.062, 'x'); mk(0, -0.062, 'x'); mk(-s * 0.045, 0, 'z'); g.position.set(s * 0.975, y, Z.car); g.scale.setScalar(0.92); car.add(this.part(g, 'rollers', 'Roller guides')); }
    for (const s of [-1, 1]) { const g = new THREE.Group(), gk = new Kit(); gk.box(M.castIron, 0.15, 0.2, 0.05, 0, 0, 0.075); gk.box(M.castIron, 0.15, 0.2, 0.05, 0, 0, -0.075); g.add(gk.build()); for (const z of [-1, 1]) { const wg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.03, 0.14, 4), M.brass); wg.position.set(0, -0.05, z * 0.034); wg.userData.z = z; g.add(wg); this.wedges.push(wg); } g.position.set(s * 1.0, -0.24, Z.car); car.add(this.part(g, 'safetyGear', 'Safety gear')); }
    const link = new THREE.Group(), lkk = new Kit(); lkk.cyl(M.red, 0.012, 1.9, 0, 0, 0, 'x', 8); lkk.box(M.red, 0.02, 0.02, 0.3, 0.9, 0, 0.17); link.add(lkk.build()); link.position.set(0, -0.12, Z.car + 0.12); car.add(this.part(link, 'safetyGear', 'Safety gear linkage')); this.gearLinks.push(link);
  }

  private buildCwt() {
    const k = new Kit(), H = 2.9; for (const s of [-1, 1]) k.beam(M.graphite, H, 0.09, 0.07, s * 0.47, H / 2 - 0.4, 0, 'y'); k.beam(M.graphite, 0.98, 0.14, 0.12, 0, H - 0.45, 0, 'x'); k.beam(M.graphite, 0.98, 0.12, 0.14, 0, -0.38, 0, 'x'); for (const s of [-1, 1]) k.box(M.steelDark, 0.02, 0.42, 0.12, s * 0.18, WP_Y - 0.15, 0); k.cyl(M.machined, 0.025, 0.42, 0, WP_Y, 0, 'x', 12);
    for (const y of [-0.42, H - 0.42]) for (const s of [-1, 1]) k.box(M.brass, 0.05, 0.12, 0.05, s * 0.53, y, 0);
    this.cwt.add(this.part(k.build(), 'counterweight', 'Counterweight frame'));
    const blocks = new Kit(); for (let i = 0; i < 28; i++) blocks.box(i % 9 === 4 ? M.yellow : M.castIron, 0.82, 0.076, 0.15, ((i * 7) % 5) * 0.002 - 0.004, -0.27 + i * 0.08, ((i * 3) % 4) * 0.002); const bg = this.part(blocks.build(), 'counterweight', 'Counterweight blocks'); this.cwt.add(bg);
    const pl = plate('1700 kg', 0.4, 0.1, { bg: '#f0b90f', fg: '#17191b' }); pl.position.set(0, 0.9, 0.085); this.cwt.add(pl);
  }

  private buildMachine(ctl: Controls3D) {
    const { cx } = this, k = new Kit(), zs = Z.live1 - 0.25;
    for (const s of [-1, 1]) { k.beam(M.graphite, 2.3, 0.26, 0.16, cx + s * 0.42, MY + 0.28, -1.65, 'z'); k.box(M.steelDark, 0.24, 0.6, 0.5, cx + s * 0.4, MY + 0.7, zs); k.box(M.rubber, 0.24, 0.05, 0.24, cx + s * 0.42, MY + 0.12, -0.75); k.box(M.rubber, 0.24, 0.05, 0.24, cx + s * 0.42, MY + 0.12, -2.55); k.box(M.concrete, 0.34, 0.1, 0.34, cx + s * 0.42, MY + 0.05, -0.75); k.box(M.concrete, 0.34, 0.1, 0.34, cx + s * 0.42, MY + 0.05, -2.55);
      k.box(M.castIron, 0.12, 0.2, 0.24, cx + s * 0.3, SHEAVE_Y, zs); k.cyl(M.castIron, 0.1, 0.12, cx + s * 0.3, SHEAVE_Y + 0.06, zs, 'x'); k.bolts(M.steel, 4, 0.13, cx + s * 0.362, SHEAVE_Y, zs, 'x'); k.cyl(M.grease, 0.012, 0.05, cx + s * 0.3, SHEAVE_Y + 0.18, zs, 'y', 8); k.box(M.castIron, 0.08, 0.2, 0.18, cx + s * 0.25, DEF_Y, DEF_Z); }
    k.cyl(M.machined, 0.05, 0.9, cx, SHEAVE_Y, zs, 'x'); k.cyl(M.machined, 0.03, 0.6, cx, DEF_Y, DEF_Z, 'x'); this.group.add(this.part(k.build(), 'bed', 'Machine bed and bearings'));
    // rope hitches
    const hk = new Kit(); for (const z of [Z.car + CP_R, Z.dead2]) { hk.beam(M.graphite, 0.9, 0.12, 0.1, cx, MY + 0.12, z, 'x'); for (let i = 0; i < 6; i++) { const x = cx + (i - 2.5) * 0.026; hk.cyl(M.steel, 0.008, 0.24, x, MY + 0.28, z, 'y', 8); hk.cyl(M.copper, 0.0125, 0.12, x, MY + 0.27, z, 'y', 8); hk.cyl(M.steel, 0.012, 0.014, x, MY + 0.35, z, 'y', 6); } } this.group.add(this.part(hk.build(), 'hitch', 'Rope hitches'));
    // motor
    const mx = cx - 0.86 * (this.id ? -1 : 1), dir = this.id ? 1 : -1, mk = new Kit(); mk.cyl(this.motorMat, 0.4, 0.5, mx, SHEAVE_Y, zs, 'x', 36); for (let i = 0; i < 26; i++) { const a = (i / 26) * Math.PI * 2; mk.box(this.motorMat, 0.42, 0.045, 0.012, mx, SHEAVE_Y + Math.cos(a) * 0.42, zs + Math.sin(a) * 0.42, [a + Math.PI / 2, 0, 0]); }
    mk.cyl(M.castIron, 0.36, 0.06, mx - dir * 0.28, SHEAVE_Y, zs, 'x', 30); mk.bolts(M.steel, 10, 0.32, mx - dir * 0.315, SHEAVE_Y, zs, 'x'); mk.box(M.cabinet, 0.2, 0.14, 0.24, mx, SHEAVE_Y + 0.5, zs); mk.box(this.motorMat, 0.5, 0.2, 0.7, mx, MY + 0.62, zs); mk.box(M.graphite, 0.6, 0.55, 0.8, mx, MY + 0.28, zs); mk.feet(M.steel, 0.5, 0.7, mx, MY + 0.57, zs); mk.tube(M.black, [[mx, SHEAVE_Y + 0.57, zs], [mx, SHEAVE_Y + 0.9, zs + 0.2], [mx, SHEAVE_Y + 1.6, zs + 0.5]], 0.025);
    mk.ring(M.steelDark, 0.27, 0.012, mx + dir * 0.27, SHEAVE_Y, zs, 'x'); this.group.add(this.part(mk.build(), 'motor', 'Gearless permanent-magnet motor'));
    const mf = new Kit(); for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; mf.box(M.black, 0.02, 0.2, 0.08, 0, Math.cos(a) * 0.13, Math.sin(a) * 0.13, [a, 0.5, 0]); } this.motorFan.add(mf.build()); this.motorFan.position.set(mx + dir * 0.27, SHEAVE_Y, zs); this.group.add(this.part(this.motorFan, 'motor', 'Motor cooling fan'));
    const np = plate('PMSM  13 kW  191 rpm\n650 N·m  400 V  50 Hz', 0.26, 0.1, { bg: '#b9bdc0', fg: '#17191b' }); np.position.set(mx, SHEAVE_Y - 0.12, zs + 0.445); this.group.add(np);
    // brake: disc and two caliper arms on the other end of the shaft
    const bx = cx + 0.62 * (this.id ? -1 : 1); this.disc = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.035, 40).rotateZ(Math.PI / 2), this.discMat); this.disc.castShadow = true; const dg = new THREE.Group(); dg.add(this.disc); const dk = new Kit(); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; dk.cyl(M.black, 0.022, 0.037, 0, Math.cos(a) * 0.24, Math.sin(a) * 0.24, 'x', 10); } dk.cyl(M.castIron, 0.1, 0.08, 0, 0, 0, 'x'); dg.add(dk.build()); dg.position.set(bx, SHEAVE_Y, zs); this.group.add(this.part(dg, 'brake', 'Brake disc')); this.disc.userData.g = dg;
    for (const s of [-1, 1]) { const g = new THREE.Group(), c = new Kit(); c.box(M.red, 0.09, 0.3, 0.2, s * 0.075, 0, 0.3); c.cyl(M.steelDark, 0.055, 0.12, s * 0.17, 0, 0.3, 'x'); c.ring(M.copper, 0.05, 0.014, s * 0.14, 0, 0.3, 'x'); c.box(M.red, 0.05, 0.75, 0.09, s * 0.095, -0.35, 0.34); g.add(c.build()); const pad = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.2, 0.14), this.padMat); pad.position.set(s * 0.028, 0, 0.27); g.add(pad); this.pads.push(pad); g.position.set(bx, SHEAVE_Y, zs); g.userData.s = s; this.calipers.push(g); this.group.add(this.part(g, 'brake', 'Machine brake')); }
    ctl.add(this.group, `c${this.id}.brakeRelease`, 'lever', bx, MY + 0.72, zs + 0.52, { label: 'HOLD: BRAKE RELEASE', plateW: 0.2 });
    // rope brake around the live fall
    const rb = new Kit(); rb.box(M.yellow, 0.42, 0.2, 0.07, cx, MY + 0.42, Z.live1 - 0.075); rb.box(M.steelDark, 0.06, 0.24, 0.26, cx - 0.24, MY + 0.42, Z.live1); rb.box(M.steelDark, 0.06, 0.24, 0.26, cx + 0.24, MY + 0.42, Z.live1); this.group.add(this.part(rb.build(), 'ropeBrake', 'Rope brake')); this.rbJaw = new THREE.Group(); const rj = new Kit(); rj.box(M.yellow, 0.4, 0.18, 0.06, 0, 0, 0); rj.cyl(M.chrome, 0.05, 0.1, 0, 0, 0.07, 'z'); this.rbJaw.add(rj.build()); this.rbJaw.position.set(cx, MY + 0.42, Z.live1 + 0.1); this.group.add(this.part(this.rbJaw, 'ropeBrake', 'Rope brake jaw'));
    // governor
    const gx = cx + 0.9, gz = -0.62, gy = MY + 0.62, gk = new Kit(); gk.box(M.graphite, 0.3, 0.04, 0.44, gx + 0.03, MY + 0.02, gz); for (const s of [-1, 1]) gk.box(M.graphite, 0.02, 0.62, 0.12, gx + s * 0.09, MY + 0.33, gz); gk.cyl(M.machined, 0.014, 0.3, gx, gy, gz, 'x', 10); this.group.add(this.part(gk.build(), 'governor', 'Overspeed governor'));
    this.govWheel.add(pulley(0.13, 0.05, 1, 4)); for (const s of [-1, 1]) { const p = new THREE.Group(); p.position.set(0.06, 0, s * 0.055); const wk = new Kit(); wk.box(M.brass, 0.03, 0.12, 0.035, 0, 0.05, 0); wk.sphere(M.brass, 0.026, 0, 0.12, 0, 12); p.add(wk.build()); p.userData.s = s; this.govWheel.add(p); this.weights.push(p); }
    this.govWheel.position.set(gx, gy, gz); this.group.add(this.part(this.govWheel, 'governor', 'Governor flyweights')); this.govJaw = new THREE.Group(); const jk = new Kit(); jk.box(M.red, 0.06, 0.09, 0.05, 0, 0, 0); this.govJaw.add(jk.build()); this.govJaw.position.set(gx, MY + 0.3, gz + 0.19); this.group.add(this.govJaw);
    ctl.add(this.group, `c${this.id}.govReset`, 'push', gx + 0.12, MY + 0.36, gz + 0.075, { color: 0x4aa3ff, label: 'GOVERNOR RESET', plateW: 0.15, scale: 0.8 });
    // controller cabinet, facing the machine
    const cab = new THREE.Group(); cab.position.set(cx * 1.55, MY, 3.75); cab.rotation.y = Math.PI; this.group.add(cab); const c = new Kit(); c.box(M.cabinet, 1.7, 2.1, 0.03, 0, 1.13, -0.42); c.box(M.cabinet, 0.03, 2.1, 0.45, -0.85, 1.13, -0.2); c.box(M.cabinet, 0.03, 2.1, 0.45, 0.85, 1.13, -0.2); c.box(M.cabinet, 1.72, 0.04, 0.47, 0, 2.19, -0.2); c.box(M.graphite, 1.72, 0.1, 0.45, 0, 0.05, -0.2); c.box(M.cabinet, 0.82, 2.06, 0.03, 0.43, 1.13, 0.015); c.box(M.galv, 0.78, 1.9, 0.02, -0.42, 1.13, -0.36);
    for (let i = 0; i < 4; i++) c.box(M.white, 0.06, 1.7, 0.05, -0.76 + i * 0.226, 1.15, -0.33); c.box(M.graphite, 0.3, 0.42, 0.2, -0.24, 1.72, -0.25); c.box(M.black, 0.3, 0.1, 0.02, -0.24, 1.45, -0.32); for (let i = 0; i < 9; i++) c.tube([M.red, M.blue, M.black, M.brass][i % 4], [[-0.7 + i * 0.07, 0.2, -0.32], [-0.7 + i * 0.07, 0.42, -0.29], [-0.66 + i * 0.065, 0.62, -0.3]], 0.005); cab.add(this.part(c.build(), 'controller', 'Controller cabinet'));
    for (let r = 0; r < 2; r++) for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.075, 0.06), M.glass); m.position.set(-0.72 + i * 0.062, 1.3 - r * 0.2 - 0.1, -0.31); const arm = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.008, 0.03), M.copper); arm.position.copy(m.position); this.relays.push(arm); cab.add(m, arm); }
    for (let i = 0; i < 8; i++) { const lm = lampMat([0x35d06a, 0x35d06a, 0x35d06a, 0xffb000, 0xffb000, 0xff3a26, 0x35d06a, 0xffb000][i], 0); this.leds.push(lm); const m = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.01, 10).rotateX(Math.PI / 2), lm); m.position.set(-0.72 + i * 0.045, 1.62, -0.3); cab.add(m); }
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 2.0), M.glass); glass.position.set(-0.42, 1.13, 0.02); cab.add(glass);
    const ds = new Screen(0.44, 0.26, 384); ds.mesh.position.set(0.43, 1.82, 0.032); cab.add(ds.mesh); this.group.userData.drive = ds; const pre = `c${this.id}.`;
    ctl.add(cab, pre + 'mainBreaker', 'breaker', 0.68, 1.36, 0.035, { label: 'MAIN BREAKER', plateW: 0.16 }); ctl.add(cab, pre + 'driveReset', 'push', 0.2, 1.38, 0.033, { color: 0x4aa3ff }); ctl.add(cab, pre + 'inspectionMR', 'selector', 0.34, 1.38, 0.033); ctl.add(cab, pre + 'estop', 'mushroom', 0.5, 1.38, 0.033);
    ctl.add(cab, pre + 'speedLimit', 'dial', 0.2, 1.1, 0.033, { show: true }); ctl.add(cab, pre + 'accel', 'dial', 0.42, 1.1, 0.033, { show: true }); ctl.add(cab, pre + 'jerk', 'dial', 0.64, 1.1, 0.033, { show: true });
    ctl.add(cab, pre + 'mrUp', 'push', 0.2, 0.86, 0.033, { color: 0xffffff }); ctl.add(cab, pre + 'mrDown', 'push', 0.34, 0.86, 0.033, { color: 0x222222 }); ctl.add(cab, pre + 'rescue', 'push', 0.5, 0.86, 0.033, { color: 0x35d06a }); ctl.add(cab, pre + 'fuse', 'push', 0.66, 0.86, 0.033, { color: 0xffffff });
    const t = plate(`ELEVATOR ${this.id + 1}`, 0.7, 0.12, { bg: '#f0b90f', fg: '#17191b' }); t.position.set(0.43, 2.07, 0.032); const wn = plate('DANGER 400 V\nISOLATE BEFORE OPENING', 0.34, 0.13, { bg: '#f0b90f', fg: '#17191b' }); wn.position.set(0.43, 0.5, 0.032); cab.add(t, wn);
    for (let i = 0; i < 3; i++) { const lm = lampMat([0xff3a26, 0xffb000, 0x35d06a][i], 0); this.stackLamps.push(lm); const m = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.07, 16), lm); m.position.set(0.7, 2.39 - i * 0.075, -0.2); cab.add(m); }
    // rope damage and oil, shown only when present
    for (let i = 0; i < 9; i++) { const f = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.07, 4), M.brass); const a = i * 1.9; f.position.set(cx + 0.065 + Math.cos(a) * 0.03, SHEAVE_Y - 0.5 + i * 0.03, Z.live1 + Math.sin(a) * 0.03); f.rotation.set(1.1 * Math.sin(a), 0, 1.1 * Math.cos(a)); this.frays.add(f); } this.group.add(this.frays);
    const ok = new Kit(); for (let i = 0; i < 7; i++) ok.add(M.grease, new THREE.CircleGeometry(0.08 + (i % 3) * 0.07, 18), [cx + Math.sin(i * 2.1) * 0.35, MY + 0.012 + i * 0.0006, -1.1 + Math.cos(i * 3.3) * 0.4], [-Math.PI / 2, 0, 0]); this.oil.add(ok.build({ cast: false })); this.group.add(this.oil);
    for (let i = 0; i < MAX_ROPES; i++) { const c1 = new THREE.Mesh(new THREE.TorusGeometry(0.24 + (i % 3) * 0.05, ROPE_R, 6, 30), M.steelDark); c1.rotation.x = Math.PI / 2 + (i % 2) * 0.1; c1.position.set((i % 2) * 0.1 - 0.05, 2.42 + i * 0.016, Z.car + 0.45 - (i % 3) * 0.1); this.coils.add(c1); } this.car.add(this.coils);
  }
  onClick: () => void = () => {};

  /** Rebuild rope geometry when the design changes. */
  private layout(e: Elevator) {
    const key = `${e.p.sheaveRadius}|${e.p.roping}|${e.p.ropeCount}`; if (key === this.built) return; this.built = key;
    const r = e.p.sheaveRadius, n = e.p.ropeCount, zs = Z.live1 - r; this.sheave.position.set(this.cx, SHEAVE_Y, zs); this.sheave.scale.set(1, r / 0.25, r / 0.25); (this.disc.userData.g as THREE.Object3D).position.z = Z.live1 - 0.25;
    this.arc.build(zs, SHEAVE_Y, r, DEF_Z, DEF_Y, DEF_R, SHEAVE_Y - 0.05, DEF_Y - 0.05); this.arc.layout(n); const two = e.p.roping === 2;
    for (const f of Object.values(this.falls)) f.layout(n); this.falls.dead1.mesh.visible = this.falls.dead2.mesh.visible = this.carPulley.visible = this.cwtPulley.visible = two;
  }

  update(alpha: number, dt: number, o: { light: number; arrows: boolean; inside: boolean; mirrorOn: boolean; time: number }) {
    const e = this.sim.cars[this.id], h = e.hoist, q = this.sim.prev[this.id], L = (a: number, b: number) => a + (b - a) * alpha;
    const x = L(q.x, h.x), y = L(q.y, h.y), th = L(q.theta, h.theta), s = L(q.s, h.s), door = L(q.door, e.doors.pos), two = e.p.roping === 2, r = e.p.sheaveRadius;
    this.layout(e); this.carY = x; this.cwtY = y; this.car.position.y = x; this.cwt.position.y = y;
    // ropes
    const cut = h.ropesIntact, F = this.falls, travel = s; if (cut !== F.live1.mesh.count) { for (const f of Object.values(F)) f.layout(Math.max(0, cut)); this.arc.layout(Math.max(0, cut)); }
    const y1 = two ? x + CP_Y : x + 2.95, y2 = two ? y + WP_Y : y + 2.6;
    F.live1.set(y1, SHEAVE_Y - 0.04, travel); F.live2.set(y2, DEF_Y - 0.04, -travel); F.dead1.set(y1, MY + 0.16, 0); F.dead2.set(y2, MY + 0.16, 0); this.arc.scroll(travel);
    this.sheave.rotation.x = -th; (this.disc.userData.g as THREE.Object3D).rotation.x = -th; this.deflector.rotation.x = -travel / DEF_R; this.carPulley.rotation.x = x / CP_R; this.cwtPulley.rotation.x = -y / WP_R;
    this.gov[0].set(this.tension.position.y, MY + 0.62, x); this.gov[1].set(this.tension.position.y, MY + 0.62, -x); this.govWheel.rotation.x = -x / 0.13; (this.tension.userData.w as THREE.Object3D).rotation.x = -x / 0.13;
    for (const w of this.weights) w.rotation.x = w.userData.s * (0.25 + e.safety.flyweight * 0.95); this.govJaw.position.z = -0.62 + (e.safety.governorTripped ? 0.155 : 0.19);
    // travelling cable: fixed length, so the loop rises at half car speed
    const mid = TRAVEL / 2 + 0.5, Lc = mid + 1.6 * 2 - 0.2, b = (x - 0.45 + mid - Lc) / 2, c = this.cable; c.a.position.set(this.cx - 0.62, x - 0.45, -1.62); c.a.scale.y = Math.max(0.01, x - 0.45 - b); c.b.position.set(this.cx - 1.1, mid, -1.62); c.b.scale.y = Math.max(0.01, mid - b); c.loop.position.set(this.cx - 0.86, b, -1.62);
    // compensation chain
    const ch = this.chain, vis = e.p.compChain, cb = PIT + 0.75; for (const m of [ch.a, ch.b, ch.loop]) m.visible = vis; if (vis) { ch.a.position.set(this.cx + 0.25, x - 0.42, Z.car - 0.15); ch.b.position.set(this.cx + 0.25, y - 0.4, Z.cwt); const za = Z.car - 0.15; ch.a.scale.y = Math.max(0.01, x - 0.42 - cb); ch.b.scale.y = Math.max(0.01, y - 0.4 - cb); ch.loop.position.set(this.cx + 0.25, cb, (za + Z.cwt) / 2); ch.tex.repeat.y = 60; }
    // doors, door operator
    this.doors.forEach((m, i) => (m.position.x = (i ? 1 : -1) * (0.2775 + door * 0.555))); this.opWheel.rotation.z = -door * 8.5;
    // rollers, wedges, brake, rope brake, buffers
    for (const m of this.rollers) { const a = x / 0.05; if (m.userData.ax === 'x') m.rotation.x = m.position.z > 0 ? a : -a; else m.rotation.z = m.userData.s * -a; }
    const gear = e.safety.gearEngaged ? 1 : 0; for (const w of this.wedges) { w.position.y += (-0.05 + gear * 0.07 - w.position.y) * Math.min(1, dt * 30); w.position.z = w.userData.z * (0.034 - gear * 0.012); } for (const g of this.gearLinks) g.rotation.x += (gear * -0.35 - g.rotation.x) * Math.min(1, dt * 30);
    for (const c2 of this.calipers) { c2.position.x = (this.disc.userData.g as THREE.Object3D).position.x + c2.userData.s * e.brake.lift * 0.014; } for (const p of this.pads) p.scale.x = 0.25 + 0.75 * e.brake.pads;
    const glow = Math.max(0, (e.brake.temp - 180) / 350); this.discMat.emissive.setRGB(1, 0.22, 0.03); this.discMat.emissiveIntensity = glow * 1.8;
    this.motorMat.emissive.setRGB(1, 0.2, 0.05); this.motorMat.emissiveIntensity = Math.max(0, (e.motor.temp - 100) / 60) * 0.35;
    this.rbJaw.position.z += ((e.safety.ropeBrakeOn ? Z.live1 + 0.035 : Z.live1 + 0.1) - this.rbJaw.position.z) * Math.min(1, dt * 25);
    this.buffers[0].position.y = 0.9 - h.bufferCar; this.buffers[1].position.y = 0.9 - h.bufferCwt;
    this.limitArms[0].rotation.z = x < -SAFETY.finalLimit ? 0.6 : 0; this.limitArms[1].rotation.z = x > TRAVEL + SAFETY.finalLimit ? -0.6 : 0;
    const live = o.light > 0.02 || this.sim.power.live, ctrl = this.sim.power.live && e.fuseOk;
    if (ctrl && !e.motor.coolingBlocked) this.motorFan.rotation.x += dt * (e.motor.temp > 30 || e.state !== 'idle' ? 26 : 6); if (ctrl && e.levelComp !== undefined && this.fanOn) this.fan.rotation.y += dt * 22;
    this.sensors.forEach((m, f) => (m.emissiveIntensity = ctrl && Math.abs(x - f * FH) < 0.28 ? 2.2 : 0.08));
    // lighting and displays
    this.carLamp.emissiveIntensity = ctrl ? 1.5 : 0; this.emLamp.emissiveIntensity = !ctrl && this.sim.power.emergencyJ > 0 ? 3 : 0;
    this.mirror.visible = o.inside && o.mirrorOn; this.mirrorStatic.visible = !this.mirror.visible;
    this.buttons.forEach((b2, f) => { const on = e.carCalls[f] && ctrl; b2.mat.emissive.setHex(on ? 0xffb020 : 0xffffff); b2.mat.emissiveIntensity = on ? 2.4 : ctrl ? 0.4 : 0.02; });
    const arrow = h.v > 0.05 ? '▲' : h.v < -0.05 ? '▼' : ' ', over = e.overloaded, bad = !!e.driveFault || !e.safety.chainClosed || e.outOfService;
    this.display.text(over ? [['OVERLOAD', '#ff5a3c'], [`${e.loadCell.toFixed(0)} kg`]] : bad ? [['OUT OF', '#ff5a3c'], ['SERVICE', '#ff5a3c']] : [[`${arrow} ${floorName(e.floor)}`, '#ffd34a'], [`${Math.abs(h.v).toFixed(2)} m/s`]], ctrl || !!this.sim.rescue[this.id], true);
    const st = e.driveFault ? 'FAULT' : e.motor.tripped ? 'OVERTEMP' : !e.safety.chainClosed ? 'SAFETY OPEN' : e.state === 'idle' ? 'READY' : 'RUN'; const L2 = this.sim.power.links[this.id];
    if ((this.scrT -= dt) < 0) { this.scrT = 0.15; this.driveScreen.text([[st, st === 'READY' || st === 'RUN' ? '#52e07c' : '#ff5a3c'], [e.driveFault || `${h.v.toFixed(2)} m/s  ${e.motor.torque.toFixed(0)} N·m`], [`${e.motor.current.toFixed(1)} A  ${(e.pElec / 1000).toFixed(1)} kW`], [`DC ${L2.v.toFixed(0)} V  ${e.motor.temp.toFixed(0)} °C`]], ctrl); }
    const led = [ctrl, ctrl && e.safety.chainClosed, ctrl && e.doors.locked, ctrl && e.state !== 'idle', ctrl && e.brake.lift > 0.5, ctrl && (!!e.driveFault || !e.safety.chainClosed), live && L2.v > 400, ctrl && e.relevelling]; led.forEach((v, i) => (this.leds[i].emissiveIntensity = v ? 2.6 : 0.03));
    const rs = (e.state !== 'idle' ? 0b110101 : 0) | (e.brake.lift > 0.3 ? 0b1010 : 0) | (e.doors.cmd === 'open' ? 0b1100000 : 0b10000000) | (e.dir > 0 ? 0b100000000 : 0) | (e.dir < 0 ? 0b1000000000 : 0); if (rs !== this.relayState) { this.relayState = rs; this.onRelay(); } this.relays.forEach((m, i) => (m.position.y = 1.2 - Math.floor(i / 6) * 0.2 + (ctrl && (rs >> i) & 1 ? -0.012 : 0.012)));
    this.stackLamps[0].emissiveIntensity = ctrl && bad ? 2.5 : 0.03; this.stackLamps[1].emissiveIntensity = ctrl && e.mode !== 'auto' ? 2.5 : 0.03; this.stackLamps[2].emissiveIntensity = ctrl && !bad && e.mode === 'auto' ? 1.8 : 0.03;
    this.frays.visible = h.strandFactor < 1; this.oil.visible = h.muScale < 0.9; this.coils.children.forEach((m, i) => (m.visible = i < e.p.ropeCount - h.ropesIntact));
    // force arrows: 1 m per 10 kN
    const A = this.arrows, set = (a: THREE.ArrowHelper, on: boolean, px: number, py: number, pz: number, n: number, z = 0) => { a.visible = on && Math.abs(n) > 80; if (!a.visible) return; a.position.set(px, py, pz); if (z) a.setDirection(new THREE.Vector3(0, 0, Math.sign(n))); else a.setDirection(new THREE.Vector3(0, Math.sign(n), 0)); a.setLength(Math.min(4, Math.abs(n) / 10000) + 0.12, 0.2, 0.13); };
    const fz = -0.48; set(A.car[0], o.arrows, this.cx - 0.25, x + 3, fz, h.forces.rope); set(A.car[1], o.arrows, this.cx + 0.25, x - 0.3, fz, h.forces.weight); set(A.car[2], o.arrows, this.cx + 0.55, x + 1, fz, h.forces.friction + h.forces.other); set(A.car[3], o.arrows, this.cx - 0.6, x + 1, fz, h.forces.rope + h.forces.weight + h.forces.friction + h.forces.other);
    const R = e.p.roping, T2 = h.t2 * R; set(A.cwt[0], o.arrows, this.cx - 0.3, y + 2.9, -1.6, T2); set(A.cwt[1], o.arrows, this.cx + 0.3, y - 0.3, -1.6, -e.p.cwtMass * e.p.g); set(A.sheave[0], o.arrows, this.cx, SHEAVE_Y, Z.live1 + 0.06, -h.t1); set(A.sheave[1], o.arrows, this.cx, SHEAVE_Y, Z.live1 - 2 * r - 0.06, -h.t2); set(A.sheave[2], o.arrows, this.cx, SHEAVE_Y + r + 0.05, Z.live1 - r, e.motor.torque * -8, 1);
  }
  private scrT = 0; fanOn = true; onRelay: () => void = () => {};
}
