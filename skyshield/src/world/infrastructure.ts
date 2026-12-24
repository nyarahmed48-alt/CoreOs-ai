import * as THREE from 'three';
import { std } from '../core/materials';
import type { Game } from '../core/game';
import { Kit, MAT, EMIT } from '../models/kit';
import type { FacilitySite, FacilityKind } from './city';
import { clamp, rand } from '../core/rng';
import { textTexture } from './textures';

export interface Tank { pos: THREE.Vector3; r: number; hp: number; alive: boolean; mesh?: THREE.Object3D; sphere: boolean }
export interface Facility {
  id: number; kind: FacilityKind; name: string; pos: THREE.Vector3; w: number; d: number; h: number;
  hp: number; maxHp: number; district: number; node: number; group: THREE.Group; lights: THREE.Mesh[];
  tanks: Tank[]; tripped: number; fire?: number; repairing: boolean; beds?: number; occupied?: number; units?: number; emitters: THREE.Vector3[];
}

const VALUE: Partial<Record<FacilityKind, number>> = { powerplant: 9, substation: 6, gasfield: 8, tankfarm: 5, water: 6, comms: 5, hospital: 4, fire: 3, police: 3, dot: 2, school: 2 };

export class Infrastructure {
  list: Facility[] = [];
  districtPower: number[] = [1, 1, 1, 1, 1];
  plantOutput = 1; gasPressure = 1; water = 1; comms = 1; grid = 1;
  private litMat = std({ color: 0x222222, emissive: 0xfff0d0, emissiveIntensity: 1.6 });
  private steamT = 0;

  constructor(private game: Game) {}

  build(sites: FacilitySite[]) {
    sites.forEach((s, i) => { if (s.kind === 'park') return; const f = this.make(s, i); this.list.push(f); this.game.scene.add(f.group); this.game.city.stampHeight(f.pos.x, f.pos.z, f.w / 2 * 0.8, f.d / 2 * 0.8, f.h); });
  }
  byKind(k: FacilityKind) { return this.list.filter(f => f.kind === k); }
  online(f: Facility) { return f.hp / f.maxHp > 0.3 && f.tripped <= 0; }
  value(f: Facility) { return VALUE[f.kind] ?? 1; }

  private make(s: FacilitySite, id: number): Facility {
    const k = new Kit(); const lights: THREE.Mesh[] = []; const tanks: Tank[] = []; const emitters: THREE.Vector3[] = [];
    let h = 10; let hp = 300; const W = s.w, D = s.d;
    const yard = (m: THREE.Material = MAT.darkConcrete) => k.box(W, 0.4, D, m, 0, 0.2, 0);
    const fence = () => { for (const [x, z, w, d] of [[0, D / 2, W, 0.2], [0, -D / 2, W, 0.2], [W / 2, 0, 0.2, D], [-W / 2, 0, 0.2, D]]) k.box(w || 0.2, 2.4, d || 0.2, MAT.steel, x, 1.2, z); };
    let extra: THREE.Object3D[] = [];
    switch (s.kind) {
      case 'powerplant': {
        hp = 2600; h = 60; yard();
        k.box(120, 34, 50, MAT.offwhite, -40, 17, 0); k.box(122, 4, 52, MAT.darkSteel, -40, 36, 0); // turbine hall
        k.box(60, 22, 40, MAT.grey, 50, 11, -50); // boiler house
        for (let i = 0; i < 3; i++) { k.cyl(3.5, 5, 140, MAT.white, 30 + i * 18, 70, 40, 0, 0, 0, 14); for (let b = 0; b < 3; b++) k.cyl(3.6 + (2 - b) * 0.4, 3.7 + (2 - b) * 0.45, 8, MAT.red, 30 + i * 18, 110 + b * 12, 40); emitters.push(new THREE.Vector3(30 + i * 18, 141, 40)); }
        for (const x of [-100, -30]) { k.lathe([[38, 0], [30, 30], [22, 75], [24, 105], [27, 120]], MAT.concrete, x, 0, 75, 28); emitters.push(new THREE.Vector3(x, 120, 75)); }
        for (let i = 0; i < 6; i++) { k.box(6, 6, 8, MAT.gunmetal, 90, 3, -100 + i * 14); k.box(0.6, 22, 0.6, MAT.steel, 110, 11, -100 + i * 14); k.box(18, 0.5, 0.5, MAT.steel, 110, 21, -100 + i * 14); }
        fence(); break;
      }
      case 'substation': {
        hp = 420; h = 12; yard();
        for (let i = 0; i < 3; i++) { const x = -W * 0.3 + i * W * 0.3; k.box(7, 6, 5, MAT.gunmetal, x, 3, -D * 0.15); for (let f = 0; f < 6; f++) k.box(0.15, 5, 5.6, MAT.darkSteel, x - 3 + f * 1.2, 3, -D * 0.15); for (let c = 0; c < 3; c++) k.cyl(0.25, 0.35, 3, MAT.white, x - 2 + c * 2, 7.5, -D * 0.15, 0, 0, 0, 8); }
        for (let i = 0; i < 4; i++) { const z = D * 0.15 + (i % 2) * 10; const x = -W * 0.35 + i * W * 0.23; k.box(0.5, 14, 0.5, MAT.steel, x - 4, 7, z); k.box(0.5, 14, 0.5, MAT.steel, x + 4, 7, z); k.box(9, 0.5, 0.5, MAT.steel, x, 13.5, z); }
        fence();
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), new THREE.MeshBasicMaterial({ map: textTexture('DANGER HV', '#000', '#f2c40c') })); sign.position.set(0, 1.6, D / 2 + 0.15); extra.push(sign);
        break;
      }
      case 'gasfield': {
        hp = 3000; h = 50; yard(MAT.concrete);
        for (let i = 0; i < 5; i++) { const x = -120 + i * 42, z = -80; k.sphere(14, MAT.tankWhite, x, 18, z, 1, 1, 1, 16); for (let l = 0; l < 6; l++) { const a = l / 6 * 6.28; k.cyl(0.6, 0.6, 18, MAT.steel, x + Math.cos(a) * 11, 9, z + Math.sin(a) * 11); } tanks.push({ pos: new THREE.Vector3(x, 18, z), r: 14, hp: 140, alive: true, sphere: true }); }
        for (let i = 0; i < 6; i++) { const x = -110 + (i % 3) * 48, z = 20 + Math.floor(i / 3) * 50; k.cyl(18, 18, 16, MAT.tankWhite, x, 8, z, 0, 0, 0, 20); k.cyl(18.2, 18.2, 0.6, MAT.steel, x, 16.2, z, 0, 0, 0, 20); tanks.push({ pos: new THREE.Vector3(x, 8, z), r: 18, hp: 160, alive: true, sphere: false }); }
        for (let i = 0; i < 4; i++) { k.cyl(2.5, 2.5, 50 + i * 8, MAT.steel, 70 + i * 12, 25 + i * 4, -40, 0, 0, 0, 10); for (let r = 0; r < 5; r++) k.cyl(3.2, 3.2, 0.6, MAT.gunmetal, 70 + i * 12, 8 + r * 9, -40, 0, 0, 0, 10); }
        k.cyl(1.2, 1.6, 75, MAT.red, 140, 37.5, 100); emitters.push(new THREE.Vector3(140, 76, 100));
        for (let i = 0; i < 8; i++) k.cyl(0.7, 0.7, 260, MAT.amberPaint, 0, 3 + (i % 4) * 1.6, -15 + Math.floor(i / 4) * 3, 0, 0, Math.PI / 2, 8); // pipe rack
        for (let i = 0; i < 10; i++) k.box(0.5, 9, 0.5, MAT.steel, -125 + i * 27, 4.5, -13.5);
        fence(); break;
      }
      case 'tankfarm': {
        hp = 900; h = 18; yard(MAT.concrete);
        for (let i = 0; i < 6; i++) { const x = -W * 0.3 + (i % 3) * W * 0.3, z = -D * 0.22 + Math.floor(i / 3) * D * 0.44; const r = Math.min(W, D) * 0.13; k.cyl(r, r, 14, MAT.tankWhite, x, 7, z, 0, 0, 0, 18); tanks.push({ pos: new THREE.Vector3(x, 7, z), r, hp: 110, alive: true, sphere: false }); }
        fence(); break;
      }
      case 'water': {
        hp = 900; h = 40; yard();
        for (let i = 0; i < 4; i++) { const x = -W * 0.25 + (i % 2) * W * 0.5, z = -D * 0.2 + Math.floor(i / 2) * D * 0.4; k.cyl(14, 14, 3, MAT.concrete, x, 1.5, z, 0, 0, 0, 20); k.cyl(13.2, 13.2, 0.2, MAT.water, x, 3, z, 0, 0, 0, 20); k.box(26, 0.4, 0.6, MAT.steel, x, 3.6, z); }
        k.box(26, 10, 16, MAT.offwhite, 0, 5, 0); k.sphere(9, MAT.tankWhite, W * 0.3, 34, D * 0.35, 1, 0.8, 1, 16);
        for (let l = 0; l < 4; l++) { const a = l / 4 * 6.28 + 0.78; k.cyl(0.6, 0.6, 30, MAT.steel, W * 0.3 + Math.cos(a) * 6, 15, D * 0.35 + Math.sin(a) * 6); }
        fence(); break;
      }
      case 'comms': {
        hp = 380; h = 140; yard();
        for (let i = 0; i < 14; i++) { const y = i * 10, w2 = 4.5 - i * 0.28; for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.box(0.4, 10.4, 0.4, MAT.red, sx * w2, y + 5, sz * w2);
          k.box(w2 * 2, 0.25, 0.25, i % 2 ? MAT.white : MAT.red, 0, y + 10, w2); k.box(w2 * 2, 0.25, 0.25, i % 2 ? MAT.white : MAT.red, 0, y + 10, -w2); k.box(0.25, 0.25, w2 * 2, MAT.red, w2, y + 10, 0); k.box(0.25, 0.25, w2 * 2, MAT.red, -w2, y + 10, 0); }
        for (let a = 0; a < 3; a++) k.cyl(1.4, 1.4, 0.4, MAT.white, Math.cos(a * 2.1) * 2, 110 + a * 6, Math.sin(a * 2.1) * 2, Math.PI / 2, a * 2.1, 0, 16);
        k.box(10, 4, 8, MAT.offwhite, 14, 2, 10); fence();
        for (const y of [70, 141]) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), EMIT.red); l.position.set(0, y, 0); lights.push(l); }
        break;
      }
      case 'hospital': {
        hp = 1200; h = 40; yard(MAT.concrete);
        const bw = W * 0.7, bd = D * 0.45; k.box(bw, 36, bd, MAT.white, 0, 18, -D * 0.12); k.box(W * 0.35, 18, D * 0.35, MAT.offwhite, -W * 0.2, 9, D * 0.27);
        for (let f = 0; f < 9; f++) { const win = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.2, 1.3, bd + 0.2), this.litMat); win.position.set(0, 3 + f * 3.9, -D * 0.12); lights.push(win); }
        k.cyl(9, 9, 0.6, MAT.gunmetal, 0, 36.4, -D * 0.12, 0, 0, 0, 20);
        const H = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshBasicMaterial({ map: textTexture('H', '#ffffff', '#c41a14', 128, 128) })); H.rotation.x = -Math.PI / 2; H.position.set(0, 36.75, -D * 0.12); extra.push(H);
        const cross = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshBasicMaterial({ map: textTexture('+', '#ff2020', '#ffffff', 128, 128) })); cross.position.set(0, 30, -D * 0.12 + bd / 2 + 0.2); extra.push(cross);
        break;
      }
      case 'fire': { hp = 500; h = 16; yard(MAT.concrete); k.box(W * 0.6, 10, D * 0.45, MAT.rust, 0, 5, -D * 0.1);
        for (let i = 0; i < 3; i++) k.box(5, 6, 0.3, MAT.offwhite, -7 + i * 7, 3, -D * 0.1 + D * 0.225 + 0.1); k.box(5, 22, 5, MAT.rust, W * 0.25, 11, -D * 0.2); break; }
      case 'police': { hp = 520; h = 18; yard(MAT.concrete); k.box(W * 0.6, 16, D * 0.5, MAT.navy, 0, 8, 0); k.box(W * 0.62, 1, D * 0.52, MAT.offwhite, 0, 16.5, 0); k.cyl(0.15, 0.15, 14, MAT.steel, W * 0.35, 7, D * 0.3); break; }
      case 'dot': { hp = 400; h = 14; yard(); k.sphere(14, MAT.concrete, -W * 0.2, 0, 0, 1, 0.8, 1, 16); k.box(W * 0.35, 9, D * 0.5, MAT.amberPaint, W * 0.22, 4.5, 0); break; }
      case 'school': { hp = 500; h = 12; yard(MAT.concrete); k.box(W * 0.7, 10, D * 0.2, MAT.rust, 0, 5, -D * 0.3); k.box(W * 0.2, 10, D * 0.5, MAT.rust, -W * 0.25, 5, 0); k.box(W * 0.5, 0.1, D * 0.4, MAT.leaf, W * 0.15, 0.45, D * 0.2); break; }
      default: yard();
    }
    const group = k.build(); for (const l of lights) group.add(l); for (const e of extra) group.add(e);
    group.position.set(s.x, 0, s.z);
    for (const t of tanks) t.pos.add(group.position); for (const e of emitters) e.add(group.position);
    const f: Facility = { id, kind: s.kind, name: s.name, pos: new THREE.Vector3(s.x, h * 0.5, s.z), w: W, d: D, h, hp, maxHp: hp, district: s.district, node: s.node, group, lights, tanks, tripped: 0, repairing: false, emitters };
    if (s.kind === 'hospital') { f.beds = 160; f.occupied = Math.floor(rand(60, 95)); }
    if (s.kind === 'fire' || s.kind === 'police' || s.kind === 'dot') f.units = s.kind === 'dot' ? 4 : 3;
    // floating label
    return f;
  }

  /** Damage facilities within radius. Returns facilities hit. */
  blast(pos: THREE.Vector3, radius: number, power: number) {
    const hit: Facility[] = [];
    for (const f of this.list) {
      const dx = Math.max(0, Math.abs(pos.x - f.pos.x) - f.w / 2), dz = Math.max(0, Math.abs(pos.z - f.pos.z) - f.d / 2);
      const d = Math.hypot(dx, dz, Math.max(0, pos.y - f.h)); if (d > radius) continue;
      const k = Math.pow(1 - d / radius, 1.3); const was = this.online(f);
      f.hp = Math.max(0, f.hp - power * k); hit.push(f);
      for (const t of f.tanks) { if (!t.alive) continue; const td = Math.max(0, t.pos.distanceTo(pos) - t.r); if (td > radius) continue; t.hp -= power * Math.pow(1 - td / radius, 1.2); if (t.hp <= 0) this.ruptureTank(f, t, 0); }
      if (f.kind === 'substation' || f.kind === 'powerplant') { this.game.fx.sparks(pos, 80, 35, true); for (let i = 0; i < 8; i++) this.game.fx.arc(pos.clone().add(new THREE.Vector3(rand(-10, 10), rand(2, 16), rand(-10, 10))), pos.clone().add(new THREE.Vector3(rand(-14, 14), rand(0, 8), rand(-14, 14))), rand(0.3, 1.4)); }
      if (f.fire === undefined && k > 0.2) f.fire = this.game.fx.addFire(new THREE.Vector3(pos.x, Math.max(2, Math.min(pos.y, f.h)), pos.z), 0.7, Math.min(30, f.w * 0.15), undefined, f.kind === 'gasfield' || f.kind === 'tankfarm', f.name);
      if (was && !this.online(f)) this.game.events.emit('facilityDown', f);
      this.updateVisual(f);
    }
    return hit;
  }

  /** A tank rupture produces a BLEVE fireball and can chain to neighbouring tanks. */
  private ruptureTank(f: Facility, t: Tank, delay: number) {
    t.alive = false;
    this.game.after(delay, () => {
      const g = this.game; const size = t.r * (t.sphere ? 4.2 : 3.2);
      g.fx.bleve(t.pos, size);
      g.fx.addFire(t.pos.clone().setY(t.sphere ? 4 : t.pos.y), 1, t.r * 1.5, undefined, true, f.name);
      g.city.blast(t.pos, size * 1.3, 320); g.traffic.blast(t.pos, size); g.peds.blast(t.pos, size * 1.2); g.defense.blast(t.pos, size, 400);
      f.hp = Math.max(0, f.hp - f.maxHp * 0.22);
      const tankMesh = t.mesh; void tankMesh;
      // chain reaction: neighbours within reach take heat damage and may rupture after a delay
      for (const o of f.tanks) { if (!o.alive) continue; const dd = o.pos.distanceTo(t.pos); if (dd < size * 1.4) { o.hp -= 220 * (1 - dd / (size * 1.4)) + rand(0, 60); if (o.hp <= 0) this.ruptureTank(f, o, rand(1.2, 4)); } }
      g.events.emit('bleve', f, t); this.updateVisual(f);
    });
  }

  private updateVisual(f: Facility) {
    const r = f.hp / f.maxHp;
    if (r < 0.3 && !f.group.userData.ruined) {
      f.group.userData.ruined = true;
      f.group.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && (m.material as any).color && !(m.material as any).userData?.dark) { const mm = (m.material as THREE.MeshStandardMaterial).clone(); mm.color.multiplyScalar(0.35); mm.userData.dark = true; m.material = mm; } });
      f.group.rotation.z = rand(-0.02, 0.02); f.group.position.y = -0.6;
    }
  }

  update(dt: number) {
    const g = this.game;
    const plant = this.byKind('powerplant')[0]; const field = this.byKind('gasfield')[0];
    const tanksAll = field ? field.tanks : []; const aliveFrac = tanksAll.length ? tanksAll.filter(t => t.alive).length / tanksAll.length : 1;
    this.gasPressure = field ? clamp((field.hp / field.maxHp) * 1.2, 0, 1) * (0.45 + 0.55 * aliveFrac) : 1;
    const gasFactor = this.gasPressure > 0.3 ? 1 : 0.4; // plant falls back to oil reserve
    this.plantOutput = plant && this.online(plant) ? clamp(plant.hp / plant.maxHp * 1.2, 0, 1) * gasFactor : 0;
    // cascading overload trips when generation is weak
    const subs = this.byKind('substation');
    for (const s of subs) { if (s.tripped > 0) { s.tripped -= dt; if (s.tripped <= 0) g.events.emit('facilityUp', s); }
      else if (this.plantOutput > 0 && this.plantOutput < 0.65 && Math.random() < dt * 0.02 * (1 - this.plantOutput)) { s.tripped = rand(18, 40); g.events.emit('cascadeTrip', s); g.fx.sparks(s.pos, 60, 30, true); for (let i = 0; i < 5; i++) g.fx.arc(s.pos.clone().add(new THREE.Vector3(rand(-10, 10), 12, rand(-10, 10))), s.pos.clone().add(new THREE.Vector3(rand(-10, 10), 1, rand(-10, 10))), 0.6); } }
    for (let d = 0; d < 5; d++) { const s = subs.find(x => x.district === d) ?? subs[d]; const on = this.plantOutput > 0.25 && (!s || this.online(s)); const tgt = on ? 1 : 0;
      this.districtPower[d] = tgt === 1 ? Math.min(1, this.districtPower[d] + dt * 0.8) : Math.max(0, this.districtPower[d] - dt * 3); }
    this.grid = this.districtPower.reduce((a, b) => a + b, 0) / 5 * (this.plantOutput > 0 ? 1 : 0);
    const wp = this.byKind('water')[0]; this.water = wp ? clamp((wp.hp / wp.maxHp) * 1.1, 0, 1) * ((this.districtPower[wp.district] ?? 1) > 0.5 ? 1 : 0.55) : 1;
    const ct = this.byKind('comms'); this.comms = ct.length ? clamp(0.25 + 0.75 * ct.filter(c => this.online(c)).length / ct.length, 0, 1) * (this.grid > 0.2 ? 1 : 0.7) : 1;
    for (let d = 0; d < 5; d++) g.cityUniforms.uPower.value[d] = this.districtPower[d];
    // facility lights: hospitals switch to amber generators when grid power is lost
    const blink = Math.sin(g.time * 3) > 0.6; this.litMat.emissiveIntensity = 0.08 + g.sky.night * 1.5;
    for (const f of this.list) {
      const pw = f.district < 0 ? this.plantOutput : this.districtPower[f.district] ?? 1;
      if (f.kind === 'hospital') for (const l of f.lights) l.material = pw > 0.5 ? this.litMat : (this.online(f) ? EMIT.amber : EMIT.dim);
      if (f.kind === 'comms') for (const l of f.lights) l.visible = blink && this.online(f);
      // repairs
      if (f.repairing && f.hp < f.maxHp) { f.hp = Math.min(f.maxHp, f.hp + f.maxHp * 0.02 * dt); if (f.hp / f.maxHp > 0.8) for (const t of f.tanks) if (!t.alive) { t.alive = true; t.hp = 60; } } // crews recommission isolated tanks/lines
    }
    // damaged electrical plant keeps arcing and popping transformers
    for (const f of this.list) { if ((f.kind !== 'substation' && f.kind !== 'powerplant') || f.hp / f.maxHp > 0.5) continue;
      if (Math.random() < dt * 0.6) { const p = f.pos.clone().add(new THREE.Vector3(rand(-f.w, f.w) * 0.35, rand(2, 10), rand(-f.d, f.d) * 0.35)); g.fx.arc(p, p.clone().add(new THREE.Vector3(rand(-8, 8), rand(-6, 2), rand(-8, 8))), rand(0.15, 0.5)); g.fx.sparks(p, 20, 18, true); }
      if (Math.random() < dt * 0.08) { const p = f.pos.clone().add(new THREE.Vector3(rand(-f.w, f.w) * 0.3, 4, rand(-f.d, f.d) * 0.3)); g.fx.explosion(p, rand(6, 11), 'electric', false, true); } }
    // emissions: steam from cooling towers, smoke from stacks, gas flare
    this.steamT += dt;
    if (this.steamT > 0.12) { this.steamT = 0;
      if (plant && this.online(plant)) for (const e of plant.emitters) g.fx.trail(e, e.y > 130 ? 4 : 14, 'steam');
      if (field && this.gasPressure > 0.1) { const e = field.emitters[0]; g.fx.fire.emit({ x: e.x, y: e.y + 3, z: e.z, vx: rand(-1, 1) + g.fx.wind.x * 0.5, vy: rand(8, 14), vz: rand(-1, 1), life: rand(0.5, 1), size0: 7, size1: 3, r: 2.6, g: 1.3, b: 0.3, a: 1, a1: 0, fadeIn: 0.05 }); }
    }
  }

  serialize() { return this.list.map(f => [Math.round(f.hp), f.tanks.map(t => (t.alive ? 1 : 0))]); }
  restore(data: any[]) { data.forEach(([hp, tanks]: [number, number[]], i: number) => { const f = this.list[i]; if (!f) return; f.hp = hp; tanks.forEach((a, k) => { if (f.tanks[k]) f.tanks[k].alive = !!a; }); this.updateVisual(f); }); }
}
