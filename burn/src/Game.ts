import * as THREE from 'three/webgpu';
import RAPIER from '@dimforge/rapier3d-compat';
import { FluidSim, type SimGrid, type SolidPrim } from './fire/FluidSim';
import { VolumeRenderer } from './fire/VolumeRenderer';
import { FireWorld } from './fire/FireWorld';
import { Embers } from './fire/Embers';
import { View } from './core/View';
import { makeNoiseVolume, lerp, clamp01 } from './core/noise';
import { makeBlackbodyLUT } from './core/blackbody';
import { makeWorley, type BurnShared } from './burn/burnShader';
import { makeLog, makeDrum, makeBush, makeCampfire, type Prop } from './burn/props';
import { World, CAMP, YARD, heightAt, type TimeOfDay } from './world/World';
import { Input } from './player/Input';
import { Player } from './player/Player';
import { Matches } from './player/Matches';
import { TreeFires } from './burn/trees';
import { loadPhotos } from './world/textures';
import { FireAudio } from './audio/Audio';

export type Mode = 'title' | 'yard' | 'camp';
export type Quality = 'low' | 'medium' | 'high' | 'ultra';
interface Preset { grid: SimGrid; steps: number; vol: number; dpr: number; grass: number; trees: number; shadow: number; fireShadow: number; fireShadowSize: number; embers: number; leaves: number; aa: boolean }
export const PRESETS: Record<Quality, Preset> = {
  low: { grid: { nx: 48, ny: 72, nz: 48, iterations: 7 }, steps: 40, vol: 0.42, dpr: 1, grass: 3600, trees: 90, shadow: 1024, fireShadow: 1, fireShadowSize: 256, embers: 400, leaves: 1500, aa: false },
  medium: { grid: { nx: 72, ny: 104, nz: 72, iterations: 9 }, steps: 56, vol: 0.5, dpr: 1.25, grass: 8000, trees: 150, shadow: 2048, fireShadow: 1, fireShadowSize: 512, embers: 900, leaves: 2200, aa: true },
  high: { grid: { nx: 96, ny: 136, nz: 96, iterations: 11 }, steps: 76, vol: 0.5, dpr: 1.5, grass: 15000, trees: 210, shadow: 2048, fireShadow: 2, fireShadowSize: 512, embers: 1600, leaves: 2800, aa: true },
  ultra: { grid: { nx: 128, ny: 176, nz: 128, iterations: 14 }, steps: 104, vol: 0.66, dpr: 2, grass: 24000, trees: 260, shadow: 4096, fireShadow: 3, fireShadowSize: 1024, embers: 2600, leaves: 3400, aa: true },
};
const STEP = 1 / 60;
const ringRadius = (r: number) => Math.max(0.23, r * 1.32 + 0.06);

export class Game {
  renderer!: THREE.WebGPURenderer; camera = new THREE.PerspectiveCamera(55, 1, 0.05, 900); view!: View; world!: World; fire!: FireWorld; sim: FluidSim | null = null; embers!: Embers; input: Input; player!: Player; matches!: Matches; trees!: TreeFires; audio = new FireAudio();
  mode: Mode = 'title'; time: TimeOfDay = 'night'; size = 0.42; endless = true; timeScale = 1; webgpu = false; paused = false; quality: Quality;
  private shared!: BurnShared; private uTime = THREE.TSL.uniform(0); private yard: Prop[] = []; private campfire?: ReturnType<typeof makeCampfire>; private ring?: THREE.Mesh; private yardGroup = new THREE.Group(); private acc = 0; private ray = new THREE.Raycaster();
  private lightT = 0; private pressed = false; private holdT = 0; private canThrow = false; private sit = { yaw: 0, pitch: 0, zoom: 1, tYaw: 0, tPitch: 0, tZoom: 1 }; private t = 0; private heat = 0; private avg = 16; private scaleIdx = 0; private scaleT = 0; private rapier!: RAPIER.World; private volume!: VolumeRenderer; autoScale = true; fps = 60; /** share of the screen the campfire panel covers; the fire is framed above it */ covered = 0; private lift = 0;

  constructor(private canvas: HTMLCanvasElement, quality: Quality) { this.quality = quality; this.input = new Input(canvas); }

  async init(progress: (p: number, s: string) => void) {
    const q = PRESETS[this.quality], params = new URLSearchParams(location.search), breathe = (p: number, s: string) => { progress(p, s); return new Promise((r) => setTimeout(r, 16)); };
    await breathe(0.05, 'Starting the renderer');
    const r = this.renderer = new THREE.WebGPURenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance', forceWebGL: params.has('webgl') });
    r.toneMapping = THREE.ACESFilmicToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; await r.init(); this.webgpu = (r.backend as any).isWebGPUBackend === true;
    await breathe(0.15, 'Mixing air and turbulence'); const noise = makeNoiseVolume(48), lut = makeBlackbodyLUT(), worley = makeWorley(); this.shared = { noise, worley, lut, time: this.uTime };
    await breathe(0.25, 'Loading bark, soil and stone'); await loadPhotos(r);
    await breathe(0.35, 'Growing the forest'); const proto = new THREE.Scene(); this.fire = new FireWorld(proto, this.webgpu ? q.fireShadow : 0, q.fireShadowSize);
    this.world = new World(r, noise, this.fire.scorch, this.fire.scorchOrigin, this.fire.scorchSize, { grass: q.grass, trees: q.trees, shadow: q.shadow }); const scene = this.world.scene; for (const l of this.fire.lights) scene.add(l);
    await breathe(0.65, 'Stacking firewood'); if (this.webgpu) this.sim = new FluidSim(q.grid, noise);
    const srcA = this.sim?.sourceA ?? THREE.TSL.instancedArray(new Float32Array(4096), 'vec4'), srcB = this.sim?.sourceB ?? THREE.TSL.instancedArray(new Float32Array(4096), 'vec4');
    if (!this.sim) { (srcA as any).setPBO(true); (srcB as any).setPBO(true); this.fallbackSrc = [srcA, srcB]; }
    this.view = new View(r, (depth) => { const v = new VolumeRenderer(this.sim, noise, lut, depth); v.steps.value = q.steps; v.scale = q.vol; return this.volume = v; }, q.aa, this.sim ? (depth) => { const v = new VolumeRenderer(null, noise, lut, depth); v.steps.value = Math.round(q.steps * 0.7); v.scale = q.vol * 0.7; return v; } : undefined);
    this.trees = new TreeFires(this.world, this.fire, this.shared);
    this.embers = new Embers(q.embers, this.sim, srcA, srcB, noise, lut); scene.add(this.embers.mesh); scene.add(this.camera, this.yardGroup);
    await breathe(0.8, 'Setting out things to burn'); await RAPIER.init(); this.rapier = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); this.buildColliders();
    this.yard = [makeLog(this.shared), makeDrum(this.shared), makeBush(this.shared, q.leaves)]; const at: [number, number, number][] = [[-1.55, 0.35, 0.32], [0.15, -0.85, 0.4], [1.6, 0.3, 0]];
    this.yard.forEach((p, i) => { p.group.position.set(YARD.x + at[i][0], heightAt(YARD.x + at[i][0], YARD.z + at[i][1]) + (i === 0 ? 0.12 : 0), YARD.z + at[i][1]); p.group.rotation.y = at[i][2]; this.yardGroup.add(p.group); p.burnable.updateTransform(); });
    const body = this.rapier.createRigidBody(RAPIER.RigidBodyDesc.fixed()), P = (i: number) => this.yard[i].group.position; this.rapier.createCollider(RAPIER.ColliderDesc.capsule(0.76, 0.19).setTranslation(P(0).x, P(0).y, P(0).z).setRotation(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.32, Math.PI / 2))), body); this.rapier.createCollider(RAPIER.ColliderDesc.cylinder(0.375, 0.29).setTranslation(P(1).x, P(1).y + 0.375, P(1).z), body); this.rapier.createCollider(RAPIER.ColliderDesc.cylinder(0.5, 0.3).setTranslation(P(2).x, P(2).y + 0.5, P(2).z), body);
    this.player = new Player(this.rapier); this.fire.events = { pop: (p, s) => this.embers.pop(p, s), steam: (n) => this.audio.steam(n) };
    this.matches = new Matches(this.rapier, { spark: (p, n) => this.embers.pop(p, n), strike: () => this.audio.strike(), toss: () => this.audio.toss(), land: (v) => this.audio.tick(v), hiss: () => this.audio.sizzle(), snag: (p) => !!this.trees.at(p, true), scorch: (p) => this.fire.scorchAt(p.x, p.z, 3), heat: (p, dt) => this.matchHeat(p, dt) }, noise, lut);
    this.camera.add(this.matches.view); scene.add(this.matches.world); this.input.onTap = (x, y) => this.tapAt(x, y);
    this.setTime('night'); this.setMode('title'); new ResizeObserver(() => this.resize()).observe(this.canvas);
    await breathe(0.92, 'Compiling shaders'); this.frame(1 / 60); await breathe(1, 'Ready');
  }
  private fallbackSrc?: any[];

  private buildColliders() {
    const n = 96, S = 140, h = new Float32Array((n + 1) * (n + 1)); for (let c = 0; c <= n; c++) for (let r = 0; r <= n; r++) h[c * (n + 1) + r] = heightAt((c / n - 0.5) * S, (r / n - 0.5) * S);
    const b = this.rapier.createRigidBody(RAPIER.RigidBodyDesc.fixed()); this.rapier.createCollider(RAPIER.ColliderDesc.heightfield(n, n, h, { x: S, y: 1, z: S }), b); for (const t of this.world.trunks) if (Math.hypot(t.x, t.z) < 66) this.rapier.createCollider(RAPIER.ColliderDesc.cylinder(3, t.r).setTranslation(t.x, heightAt(t.x, t.z) + 2, t.z), b);
    this.rapier.createCollider(RAPIER.ColliderDesc.cylinder(0.9, 1.3).setTranslation(-4.7, 0.7, -2.9), b);
  }

  // --- modes -----------------------------------------------------------------
  setMode(m: Mode) {
    this.mode = m; const yard = m === 'yard'; this.matches.clear(); this.trees.reset(); this.simOn = null; this.pressed = this.canThrow = this.input.tapped = false; this.fire.clear(); this.lightT = 0; this.input.wantLock = yard; this.input.enabled = m !== 'title'; if (!yard) this.input.release(); if (this.view) this.resize();
    if (yard) {
      this.fire.setScorchArea(YARD.x, YARD.z); for (const p of this.yard) { p.burnable.reset(this.fire.dryness); this.fire.add(p.burnable); } this.placeSim(new THREE.Vector3(YARD.x, -0.03, YARD.z - 0.1), 5.9); this.solids(this.yard); this.player.place(YARD.x - 0.2, YARD.z + 4.3, 0.02, -0.16); this.world.focus(YARD); this.fire.flameGain = 0.15; if (this.sim) this.sim.uTau.value = 0.46;
    } else { this.fire.setScorchArea(CAMP.x, CAMP.z); this.buildCampfire(m === 'title'); this.world.focus(CAMP); this.sit = { yaw: 0, pitch: 0, zoom: 1, tYaw: 0, tPitch: 0, tZoom: 1 }; }
  }
  private placeSim(c: THREE.Vector3, w: number) { this.sim?.place(c, w, this.renderer); this.volume.uFocus.value.copy(c).add(new THREE.Vector3(0, 0.6, 0)); this.simW = w; this.simC.copy(c);
    // thin small flames are optically denser per metre than a bonfire
    this.volume.uFlameSigma.value = 15 / Math.pow(w, 0.75); for (const b of this.fire.burnables) b.plume = 0; }
  /** A burning match resting on something: slow, small and close, but enough for dry wood and oil. */
  private matchHeat(p: THREE.Vector3, dt: number) {
    if (this.trees.heat(p, 1, 620, dt * this.fire.spreadSpeed)) return;
    const c = this.campfire; if (this.mode === 'camp' && c) { if (Math.hypot(p.x - CAMP.x, p.z - CAMP.z) < c.radius * 1.1 && p.y < c.group.position.y + c.height && !this.campLit) this.lightT = 2.6; return; }
    this.fire.igniteAt(p.clone().setY(p.y + 0.09), 0.24, 760, dt * this.fire.spreadSpeed);
  }
  /** Tapping the scene strikes a match by the campfire, or throws the lit one at that spot. */
  private tapAt(x: number, y: number) {
    if ((this.mode === 'camp' || (!this.input.touch && !this.input.wantLock)) && this.matches.state === 'ready') { this.matches.strike(); return; } if (!this.matches.lit) return;
    const r = this.canvas.getBoundingClientRect(), d = new THREE.Vector3((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2, 0.5).unproject(this.camera).sub(this.camera.position).normalize(); this.throwMatch(d);
  }
  throwMatch(d = this.camera.getWorldDirection(new THREE.Vector3())) { if (this.matches.lit) this.matches.throwAt(this.aim(d, 13, true) ?? this.camera.position.clone().addScaledVector(d, 11)); }
  private pileBody?: RAPIER.RigidBody;
  private pileColliders(c: { radius: number; height: number }) {
    if (this.pileBody) this.rapier.removeRigidBody(this.pileBody); const b = this.pileBody = this.rapier.createRigidBody(RAPIER.RigidBodyDesc.fixed()), y = heightAt(0, 0), ring = ringRadius(c.radius);
    this.rapier.createCollider(RAPIER.ColliderDesc.cone(c.height * 0.36, c.radius * 0.85).setTranslation(CAMP.x, y + c.height * 0.36, CAMP.z), b); for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; this.rapier.createCollider(RAPIER.ColliderDesc.ball(ring * 0.2).setTranslation(CAMP.x + Math.cos(a) * ring, y + 0.02, CAMP.z + Math.sin(a) * ring), b); }
  }
  /** the burning tree the gas simulation covers, or null for the yard or campfire */
  private simOn: THREE.Vector3 | null = null; private simT = 0; private box = new THREE.Box3();
  private home() { if (this.mode !== 'yard') return; this.placeSim(new THREE.Vector3(YARD.x, -0.03, YARD.z - 0.1), 5.9); this.solids(this.yard); this.fire.flameGain = 0.15; if (this.sim) { this.sim.uTau.value = 0.46; this.sim.uSmokeSigma.value = 9; } }
  /** The one fluid simulation goes where the biggest fire is; everything outside it falls back to plumes. */
  private focusFire(dt: number) {
    if (!this.sim) return; this.simT += dt; const cam = this.camera.position, score = (b: { power: number; center: THREE.Vector3 }) => b.power / Math.max(9, b.center.distanceToSquared(cam));
    if (this.mode === 'yard' && this.simT > 3) {
      let tree = null as (typeof this.trees.fires)[number] | null, best = 0, base = 0, now = 0; for (const p of this.yard) base = Math.max(base, score(p.burnable));
      for (const f of this.trees.fires) { const s = f.burnable.active ? score(f.burnable) : 0; if (this.simOn && this.simOn.x === f.tree.x && this.simOn.z === f.tree.z) now = s; if (s > best) { best = s; tree = f; } }
      if (!this.simOn) now = base; if (Math.max(best, base) > now * 2 + 0.0008) {
        this.simT = 0; if (base >= best) { this.simOn = null; this.home(); }
        else { const t = tree!.tree, w = Math.max(8, t.height * 1.05); this.simOn = new THREE.Vector3(t.x, t.y, t.z); this.placeSim(new THREE.Vector3(t.x, t.y - 0.1, t.z), w); this.sim.setSolids([]); this.sim.uTau.value = 0.62; this.sim.uSmokeSigma.value = 36 / w; this.fire.flameGain = 0.21; this.volume.uFlameSigma.value *= 0.8; }
      }
    }
    const o = this.sim.uOrigin.value, s = this.sim.uSize.value; let any = false;
    for (const b of this.fire.burnables) { const c = b.center, inside = c.x > o.x && c.z > o.z && c.x < o.x + s.x && c.z < o.z + s.z && (b.tall === 0 || this.simOn !== null), want = inside && this.simT > 0.35 ? 0 : 1; if (!inside) b.plume = 1; else b.plume += (want - b.plume) * Math.min(1, dt * 2.2); if (b.active && b.plume > 0.02) any = true; }
    const far = this.view.far!; if (any) { const ps = this.fire.plumes(); far.setWind(this.fire.wind); far.setPlumes(ps, FireWorld.plumeBox(ps, this.box)); this.view.farOn = ps.length > 0; } else this.view.farOn = false;
  }
  private simW = 5; private simC = new THREE.Vector3();
  private solids(ps: Prop[]) { const l: SolidPrim[] = []; for (const p of ps) { p.group.updateWorldMatrix(true, false); for (const s of p.solids) l.push({ center: s.center.clone().applyMatrix4(p.group.matrixWorld), axis: s.axis.clone().transformDirection(p.group.matrixWorld), radius: s.radius, half: s.half }); } this.sim?.setSolids(l); }

  private buildCampfire(lit: boolean) {
    if (this.campfire) { this.world.scene.remove(this.campfire.group); this.campfire.group.traverse((o: any) => { o.geometry?.dispose(); o.material?.dispose?.(); }); } if (this.ring) { this.world.scene.remove(this.ring); this.ring.geometry.dispose(); }
    const s = this.size, c = this.campfire = makeCampfire(this.shared, s); c.group.position.copy(CAMP); c.group.position.y = heightAt(0, 0); this.world.scene.add(c.group); this.pileColliders(c); c.burnable.updateTransform(); c.burnable.endless = this.endless; this.ring = this.world.ring(ringRadius(c.radius)); this.world.scene.add(this.ring); this.fire.clear(); this.fire.add(c.burnable);
    this.placeSim(new THREE.Vector3(CAMP.x, -0.02, CAMP.z), lerp(1.45, 6.6, Math.pow(s, 1.1))); this.solids([c]); this.fire.flameGain = lerp(0.27, 0.21, clamp01(s * 2.4)); this.volume.uFlameSigma.value *= 0.85; if (this.sim) this.sim.uTau.value = lerp(0.4, 0.5, s); if (lit) this.prelight();
  }
  /** Jump a fresh pile straight to a well-established fire. */
  private prelight() { const c = this.campfire!, p = new THREE.Vector3(0, c.height * 0.16, 0); for (let i = 0; i < 45; i++) { if (i < 30) this.fire.igniteAt(p, c.radius * 0.7, 900, 1 / 15); this.fire.tick(1 / 5); } }

  setSize(s: number) { this.size = s; const lit = (this.campfire?.burnable.power ?? 0) > 0.001 || this.lightT > 0; this.buildCampfire(lit); }
  setEndless(v: boolean) { this.endless = v; if (this.campfire) this.campfire.burnable.endless = v; }
  /** Strikes a match and tosses it into the tinder, which is what lights the pile. */
  lightCampfire() { const c = this.campfire!; this.matches.strikeAndThrow(new THREE.Vector3(CAMP.x + c.radius * 0.12, c.group.position.y + c.height * 0.3, CAMP.z + c.radius * 0.35)); }
  addLogs() { const b = this.campfire!.burnable; for (const i of b.live) { if (b.fuel[i] < 0.75) { b.fuel[i] = 0.75 + Math.random() * 0.25; b.ash[i] *= 0.2; if (b.state[i] > 2) b.state[i] = 2; } } this.embers.pop(new THREE.Vector3(0, this.campfire!.height * 0.4, 0), 4); }
  douse() { const c = this.campfire; if (!c) return; this.lightT = 0; this.fire.douse(new THREE.Vector3(0, c.height * 0.4, 0), c.height + c.radius, 1); for (const i of c.burnable.live) c.burnable.wet[i] = Math.min(c.burnable.wet[i], 0.12); }
  get campLit() { return (this.campfire?.burnable.power ?? 0) > 0.0006 || this.lightT > 0; }
  reset() { this.trees.reset(); this.fire.reset(); this.matches.clear(); if (this.simOn) { this.simOn = null; this.home(); } for (const b of this.fire.burnables) b.upload(); this.placeSim(this.simC.clone(), this.simW); }

  setTime(t: TimeOfDay) { this.time = t; this.world.setTime(t); const l = this.world.look; this.renderer.toneMappingExposure = l.exposure; this.view.uBloom.value = l.bloom; this.volume.uFlame.value = l.flame; this.volume.uSunCol.value.copy(l.smokeSun); this.volume.uAmbient.value.copy(l.smokeAmb); const fv = this.view.far; if (fv) { fv.uFlame.value = l.flame; fv.uFlameSigma.value = 2.4; fv.uSunCol.value.copy(l.smokeSun); fv.uAmbient.value.copy(l.smokeAmb); } this.sim?.uSunDir.value.copy(l.dir); this.fire.lightScale = l.fireLight; this.audio.nightLevel = t === 'night' ? 1 : 0; this.world.focus(this.mode === 'yard' ? YARD : CAMP); }

  // --- frame -----------------------------------------------------------------
  resize() { const q = PRESETS[this.quality], w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight, k = [1, 0.85, 0.72, 0.6, 0.5][this.scaleIdx], d = Math.min(devicePixelRatio, q.dpr) * k; this.renderer.setPixelRatio(d); this.renderer.setSize(w, h, false); this.view.setSize(Math.floor(w * d), Math.floor(h * d)); this.camera.aspect = w / h; const tall = this.tall; this.camera.fov = this.mode === 'yard' ? lerp(60, 72, tall) : lerp(44, 62, tall); this.camera.updateProjectionMatrix(); }

  /** 0 on wide screens, 1 on a phone held upright; tablets fall in between. */
  private get tall() { return clamp01((1.25 - this.camera.aspect) / 0.75); }

  private adapt(ms: number, dt: number) {
    this.avg += (Math.min(ms, 120) - this.avg) * 0.06; this.fps = 1000 / this.avg; this.scaleT += dt; if (!this.autoScale || this.scaleT < 1.6) return;
    if (this.avg > 21 && this.scaleIdx < 4) { this.scaleIdx++; this.scaleT = 0; this.volume.steps.value = Math.max(32, Math.round(this.volume.steps.value * 0.88)); this.world.setGrassFraction(1 - this.scaleIdx * 0.16); this.resize(); } else if (this.avg < 12.5 && this.scaleIdx > 0 && this.scaleT > 9) { this.scaleIdx--; this.scaleT = 0; this.resize(); }
  }

  /** Move every simulation forward without drawing. */
  simulate(dt: number) {
    const f = this.fire; if (this.lightT > 0 && this.campfire) { this.lightT -= dt; f.igniteAt(new THREE.Vector3(this.campfire.radius * 0.12, this.campfire.height * 0.12, this.campfire.radius * 0.1), Math.max(0.09, this.campfire.radius * 0.42), 620, dt); }
    f.update(dt, this.sim); this.trees.update(dt, f.wind); this.focusFire(dt); this.acc += dt; const n = this.acc > STEP * 1.8 ? 2 : 1, h = Math.min(1 / 30, this.acc / n);
    if (this.sim && this.acc >= STEP * 0.98) { this.acc = 0; this.sim.uWind.value.copy(f.wind); /* stones shelter a small fire */ if (this.mode !== 'yard') this.sim.uWind.value.multiplyScalar(lerp(0.3, 1, clamp01(this.size * 1.6))); for (let i = 0; i < n; i++) this.sim.step(this.renderer, h); this.sim.updateLight(this.renderer); }
    if (!this.sim) { const p = f.plumes(), w = this.simW / 2, c = this.simC; this.volume.setWind(f.wind); this.volume.setPlumes(p, new THREE.Box3(new THREE.Vector3(c.x - w, c.y, c.z - w), new THREE.Vector3(c.x + w, c.y + this.simW * 1.35, c.z + w)).union(p.some((x) => x.height > 3) ? FireWorld.plumeBox(p, new THREE.Box3()) : new THREE.Box3())); const [A, B] = this.fallbackSrc!; f.copySources(A.value.array, B.value.array); A.value.needsUpdate = B.value.needsUpdate = true; if (A.value.pbo) { A.value.pboNode && (A.value.pbo.needsUpdate = true); B.value.pbo && (B.value.pbo.needsUpdate = true); } }
    this.embers.update(this.renderer, dt, f.n, f.wind); this.uTime.value += dt; this.world.update(dt, f.wind);
  }

  frame(dt: number) {
    this.t += dt; const inp = this.input, cam = this.camera; let reach = false; inp.poll();
    if (this.mode === 'yard') {
      this.player.update(dt, inp, cam); const act = inp.ignite || inp.tapped, M = this.matches;
      // press strikes; with a match lit, a quick press throws it and holding reaches out with it
      if (act && !this.pressed) { this.holdT = 0; this.canThrow = M.lit; M.strike(); } if (act) this.holdT += dt; if (!act && this.pressed && this.canThrow && this.holdT < 0.24) this.throwMatch(); this.pressed = act; inp.tapped = false;
      reach = act && M.lit && this.holdT > 0.24; if (reach) { const hit = this.aim(cam.getWorldDirection(new THREE.Vector3()), 2.6, true); if (hit) { this.fire.igniteAt(hit, 0.17, 520, dt * this.timeScale); this.trees.heat(hit, 1, 700, dt * this.timeScale); } }
      if (inp.water) { const hit = this.aim(cam.getWorldDirection(new THREE.Vector3()), 9, true); if (hit) { if (this.trees.at(hit, true, 0.4)) this.fire.douse(hit, 1.6, dt * 1.6); this.fire.douse(hit, 0.36, dt * 2.6); this.matches.douse(hit, 0.4); } }
    } else { this.seatCamera(dt); this.rapier.timestep = Math.max(1e-3, dt); this.rapier.step(); }
    cam.updateMatrixWorld(); const lk = this.world.look; this.matches.update(dt, dt * this.timeScale, cam, { visible: this.mode === 'yard', reach, wind: this.fire.wind, gain: lk.flame / 3, amb: this.volume.uAmbient.value, light: lk.fireLight }); if (!this.paused) this.simulate(dt * this.timeScale);
    this.heat += (this.fire.heatNear(cam.position) - this.heat) * Math.min(1, dt * 2); this.view.uHeat.value = Math.max(0, this.heat - 0.35) * 0.9;
    const fc = this.fire.lights.reduce((a, l) => (l.intensity > a.intensity ? l : a)), rel = fc.position.clone().applyMatrix4(cam.matrixWorldInverse); this.audio.update(dt, { power: this.fire.totalPower, glow: this.fire.totalGlow, kind: this.fire.maxKind, dist: rel.length(), pan: clamp01(rel.x / Math.max(1, rel.length()) * 0.5 + 0.5) * 1.4 - 0.7, wind: this.fire.windStrength });
    this.view.render(this.world.scene, cam, dt);
  }
  tick(ms: number) { const dt = Math.min(ms / 1000, 1 / 15); this.adapt(ms, ms / 1000); this.frame(dt); }

  private aim(d: THREE.Vector3, far: number, trees = false) { this.ray.set(this.camera.position, d); this.ray.far = far; const h = this.ray.intersectObject(this.mode === 'yard' ? this.yardGroup : this.campfire!.group, true)[0]; if (h) return h.point; for (let t = 0.3; t < far; t += 0.05) { const p = this.camera.position.clone().addScaledVector(d, t); if (p.y < heightAt(p.x, p.z) || (trees && this.trees.at(p, true))) return p; } return null; }

  private seatCamera(dt: number) {
    const l = this.input.take(), s = this.sit; s.tYaw = THREE.MathUtils.clamp(s.tYaw - l.x * 0.0016, -1.15, 1.15); s.tPitch = THREE.MathUtils.clamp(s.tPitch - l.y * 0.0016, -0.32, 0.62); s.tZoom = THREE.MathUtils.clamp(s.tZoom + l.zoom * 0.05, 0.62, 1.5); const k = 1 - Math.exp(-dt * 5); s.yaw += (s.tYaw - s.yaw) * k; s.pitch += (s.tPitch - s.pitch) * k; s.zoom += (s.tZoom - s.zoom) * k;
    const tall = lerp(1, 1.22, this.tall), d = lerp(1.6, 7.2, Math.pow(this.size, 0.95)) * s.zoom * tall, title = this.mode === 'title', a = title ? Math.sin(this.t * 0.05) * 0.12 : 0, h = lerp(0.82, 1.62, this.size), br = Math.sin(this.t * 0.9) * 0.0045;
    this.camera.position.set(Math.sin(a + 0.12) * d, h + br, Math.cos(a + 0.12) * d); this.camera.position.y = Math.max(this.camera.position.y, heightAt(this.camera.position.x, this.camera.position.z) + 0.5);
    const ly = lerp(0.36, 1.35, this.size) + 0.06 * this.tall, yaw = Math.atan2(this.camera.position.x, this.camera.position.z) + (title && this.camera.aspect > 1.1 ? 0.24 : 0), lift = this.lift += ((title ? 0 : this.covered) - this.lift) * k, pitch = Math.atan2(ly - h, d) - lift * 0.42 * this.camera.fov * Math.PI / 180; this.camera.rotation.set(pitch + s.pitch, yaw + s.yaw, Math.sin(this.t * 0.37) * 0.0015, 'YXZ');
  }
}
