import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BUILDING, SAFETY } from '../config';
import type { Simulation } from '../sim/simulation';
import { Building, PLAN } from './building';
import { Controls3D } from './controls3d';
import { Effects } from './effects';
import { Elevator3D, Z } from './elevator3d';
import { ControlApi, Registry } from './interact';
import { Kit } from './kit';
import { canvasTexture, M, plate } from './materials';
import { People3D } from './people3d';
import { Post } from './post';
import { ropeGlow } from './ropes3d';
import { MachineRoom, PowerRoom } from './rooms';

export type Quality = 'low' | 'medium' | 'high';
export interface ViewState { mode: string; cutaway: boolean; cutDepth: number; target: THREE.Vector3; insideCar: number; space: 'floor' | 'shaft' | 'machine' | 'power' | 'outside'; arrows: boolean; hour: number; }
interface Fixture { x: number; y: number; z: number; color: number; power: number; range: number; level: () => number; dyn?: () => number; }
const Q = { low: { lights: 3, shadow: 0, post: false, ao: false, dpr: 1.5, samples: 0, mirror: false }, medium: { lights: 5, shadow: 1024, post: true, ao: false, dpr: 1.25, samples: 2, mirror: true }, high: { lights: 7, shadow: 2048, post: true, ao: true, dpr: 1.75, samples: 4, mirror: true } };

export class World {
  scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(65, 1, 0.05, 900); renderer: THREE.WebGLRenderer; reg = new Registry(); controls: Controls3D;
  building: Building; elevators: Elevator3D[]; machine: MachineRoom; power: PowerRoom; people: People3D; fx = new Effects(); private post: Post | null = null;
  quality: Quality = 'medium'; private pool: THREE.PointLight[] = []; private key: THREE.SpotLight; private sun: THREE.DirectionalLight; private hemi: THREE.HemisphereLight; private fixtures: Fixture[] = []; private sky: THREE.Mesh; private city!: THREE.InstancedMesh; private cityMat!: THREE.MeshStandardMaterial; private outside = new THREE.Group(); private clip = new THREE.Plane(new THREE.Vector3(0, 0, -1), -0.42);
  time = 0; private dprScale = 1; private slow = 0; private w = 1; private h = 1; frameMs = 16; private highlight: THREE.Object3D | null = null; private box: THREE.BoxHelper;
  onRelay: () => void = () => {}; onStairs: () => void = () => {}; onClick: () => void = () => {};

  constructor(canvas: HTMLCanvasElement, private sim: Simulation, api: ControlApi, benchCar: () => number) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); const r = this.renderer; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.95; r.shadowMap.type = THREE.PCFShadowMap;
    const pm = new THREE.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; pm.dispose();
    this.controls = new Controls3D(this.reg, api); const stairs = () => this.onStairs();
    this.building = new Building(sim, this.reg, stairs); this.building.onClick = () => this.onClick(); this.elevators = [0, 1].map((i) => { const e = new Elevator3D(sim, i, this.reg, this.controls); e.onRelay = () => this.onRelay(); e.onClick = () => this.onClick(); return e; });
    this.machine = new MachineRoom(sim, this.reg, this.controls, stairs, benchCar); this.power = new PowerRoom(sim, this.reg, this.controls, stairs); this.people = new People3D(sim);
    this.scene.add(this.building.group, ...this.elevators.map((e) => e.group), this.machine.group, this.power.group, this.people.group, this.fx.group, this.outside);
    this.hemi = new THREE.HemisphereLight(0xcfdcea, 0x5a5348, 0.4); this.scene.add(this.hemi); this.sun = new THREE.DirectionalLight(0xfff0d6, 2.5); this.sun.shadow.camera.left = -34; this.sun.shadow.camera.right = 34; this.sun.shadow.camera.top = 34; this.sun.shadow.camera.bottom = -34; this.sun.shadow.camera.far = 190; this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.05; this.scene.add(this.sun, this.sun.target);
    this.key = new THREE.SpotLight(0xfff0da, 0, 14, 1.25, 0.75, 1.6); this.key.shadow.camera.near = 0.15; this.key.shadow.bias = -0.0012; this.key.shadow.normalBias = 0.02; this.scene.add(this.key, this.key.target);
    this.sky = this.buildSky(); this.buildCity(); this.collectFixtures(); this.renderer.setClearColor(0x171b1e); this.buildSection();
    this.box = new THREE.BoxHelper(new THREE.Object3D(), 0xf0b90f); this.box.visible = false; (this.box.material as THREE.LineBasicMaterial).depthTest = false; this.scene.add(this.box); this.setQuality('medium');
  }

  /** Cut floor slabs and level marks beside the shafts, drawn only in the cutaway view. */
  private section = new THREE.Group();
  private buildSection() {
    const k = new Kit(0.4); for (let f = 0; f <= BUILDING.floors; f++) for (const s of [-1, 1]) { k.box(M.concrete, 7.2, 0.26, 0.5, s * 6.45, f * BUILDING.floorHeight - 0.13, -0.75); if (f < BUILDING.floors) k.box(M.plasterDark, 0.16, BUILDING.floorHeight - 0.26, 0.5, s * 2.93, f * BUILDING.floorHeight + 1.62, -0.75); }
    this.section.add(k.build()); for (let f = 0; f < BUILDING.floors; f++) for (const s of [-1, 1]) { const n = plate(f ? String(f + 1) : 'L', 0.62, 0.62, { bg: '#f0b90f', fg: '#17191b' }); n.position.set(s * 3.55, f * BUILDING.floorHeight + 1.5, -0.55); this.section.add(n); } this.scene.add(this.section);
  }
  private collectFixtures() {
    const P = this.sim.power, live = () => P.lightLevel, em = (l: () => number, every: boolean) => () => Math.max(l(), P.emergencyLight && every ? 0.2 : 0);
    this.building.fixtures.forEach((f, i) => this.fixtures.push({ ...f, color: 0xffecd2, power: 6, range: 13, level: em(live, i % 3 === 1) }));
    this.machine.fixtures.forEach((f, i) => this.fixtures.push({ ...f, color: 0xf3f6ff, power: 7, range: 12, level: em(live, i % 3 === 0) })); this.power.fixtures.forEach((f, i) => this.fixtures.push({ ...f, color: 0xf3f6ff, power: 13, range: 13, level: em(live, i % 4 === 0) }));
    this.elevators.forEach((e, i) => { this.fixtures.push({ x: e.cx, y: 2.12, z: -1, color: 0xfff0d8, power: 1.7, range: 5, level: () => (P.live && this.sim.cars[i].fuseOk ? 1 : P.emergencyJ > 0 ? 0.16 : 0), dyn: () => e.carY }); for (let y = 1.8; y < 43; y += 3.5) this.fixtures.push({ x: e.cx - 0.95, y, z: -0.45, color: 0xffd9a0, power: 5, range: 7, level: () => (P.live ? 1 : 0) }); });
    this.fixtures.push({ x: this.power.resistorPos.x, y: this.power.resistorPos.y, z: this.power.resistorPos.z + 0.8, color: 0xff4a12, power: 14, range: 6, level: () => Math.max(0, (P.resistorTemp - 200) / 260) });
  }
  private buildSky() {
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, clipping: false, uniforms: { top: { value: new THREE.Color() }, bot: { value: new THREE.Color() }, sun: { value: new THREE.Vector3() }, sc: { value: new THREE.Color() }, night: { value: 0 } }, vertexShader: 'varying vec3 d; void main(){ d=normalize(position); vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }', fragmentShader: 'varying vec3 d; uniform vec3 top,bot,sun,sc; uniform float night; float h(vec3 p){return fract(sin(dot(floor(p),vec3(12.99,78.23,37.7)))*43758.5);} void main(){ vec3 n=normalize(d); float k=pow(clamp(n.y*1.3+.08,0.,1.),.55); vec3 c=mix(bot,top,k); float s=max(0.,dot(n,sun)); c+=sc*(pow(s,500.)*6.+pow(s,9.)*.22); c+=night*step(.9975,h(n*170.))*vec3(.8,.85,1.)*smoothstep(.05,.4,n.y); gl_FragColor=vec4(c,1.); }' });
    const s = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 18), m); s.frustumCulled = false; s.renderOrder = -10; this.outside.add(s); return s;
  }
  private buildCity() {
    const win = canvasTexture(128, 256, (g, w, h) => { g.fillStyle = '#0a0b0d'; g.fillRect(0, 0, w, h); for (let y = 6; y < h; y += 14) for (let x = 6; x < w; x += 12) { const v = Math.abs(Math.sin(x * 12.7 + y * 7.3) * 43758) % 1; g.fillStyle = v > 0.55 ? `rgba(255,${200 + v * 40},${130 + v * 80},${0.5 + v * 0.5})` : 'rgba(60,70,85,.35)'; g.fillRect(x, y, 7, 8); } });
    const wall = canvasTexture(128, 256, (g, w, h) => { g.fillStyle = '#a7a39b'; g.fillRect(0, 0, w, h); for (let y = 6; y < h; y += 14) for (let x = 6; x < w; x += 12) { g.fillStyle = '#4d5a66'; g.fillRect(x, y, 7, 8); } });
    this.cityMat = new THREE.MeshStandardMaterial({ map: wall, emissiveMap: win, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.8 }); const n = 170; this.city = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.cityMat, n); const m = new THREE.Matrix4(), c = new THREE.Color(); let s = 77; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i++) { const a = rnd() * 6.283, d = 48 + rnd() * 210, w = 12 + rnd() * 16, h = 10 + rnd() ** 2 * 62; m.compose(new THREE.Vector3(Math.cos(a) * d, -0.3, Math.sin(a) * d), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.round(rnd() * 3) * 0.12), new THREE.Vector3(w, h, 12 + rnd() * 16)); this.city.setMatrixAt(i, m); this.city.setColorAt(i, c.setHSL(0.08 + rnd() * 0.06, 0.08, 0.3 + rnd() * 0.3)); } this.city.frustumCulled = false; this.outside.add(this.city);
    // ground with a hole for the basement so the pit and power room stay visible in section
    const road = canvasTexture(256, 256, (g) => { g.fillStyle = '#4b4d4c'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(${i % 2 ? 0 : 220},${i % 2 ? 0 : 220},${i % 2 ? 0 : 210},.07)`; g.fillRect((i * 97) % 256, (i * 57) % 251, 2, 2); } }); road.repeat.set(60, 60); const shape = new THREE.Shape([[-420, -420], [420, -420], [420, 420], [-420, 420]].map(([x, y]) => new THREE.Vector2(x, y))); shape.holes.push(new THREE.Path([[-10.1, -11.1], [10.1, -11.1], [10.1, 2.9], [-10.1, 2.9]].map(([x, y]) => new THREE.Vector2(x, y)))); const g = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2); road.repeat.set(0.12, 0.12); const gm = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: road, roughness: 0.95 })); gm.position.y = -0.14; gm.receiveShadow = true; this.outside.add(gm);
  }

  setQuality(q: Quality) {
    this.quality = q; const c = Q[q], r = this.renderer; r.shadowMap.enabled = c.shadow > 0; this.key.castShadow = this.sun.castShadow = c.shadow > 0; if (c.shadow) for (const l of [this.key, this.sun]) { l.shadow.mapSize.set(c.shadow, c.shadow); l.shadow.map?.dispose(); l.shadow.map = null; }
    while (this.pool.length > c.lights) { const l = this.pool.pop()!; this.scene.remove(l); l.dispose(); } while (this.pool.length < c.lights) { const l = new THREE.PointLight(0xffffff, 0, 12, 1.7); this.pool.push(l); this.scene.add(l); }
    this.post?.dispose(); this.post = null; this.dprScale = 1; this.scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m && !Array.isArray(m)) m.needsUpdate = true; }); this.resize(this.w, this.h);
  }
  resize(w: number, h: number) { this.w = w; this.h = h; const c = Q[this.quality], dpr = Math.min(window.devicePixelRatio || 1, c.dpr) * this.dprScale; this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); const W = Math.max(2, Math.floor(w * dpr)), H = Math.max(2, Math.floor(h * dpr)); if (c.post) { if (this.post) this.post.setSize(W, H); else this.post = new Post(this.renderer, W, H, c.samples); } }

  setHighlight(o: THREE.Object3D | null) { if (o === this.highlight) return; this.highlight = o; this.box.visible = false; if (o && !(o as THREE.InstancedMesh).isInstancedMesh) { this.box.setFromObject(o); this.box.visible = true; } }

  render(alpha: number, dt: number, simDt: number, v: ViewState) {
    this.adapt(dt); /* before drawing: resizing clears the canvas */ this.time += dt; const { sim, camera: cam } = this, P = sim.power, c = Q[this.quality], light = P.lightLevel;
    this.building.update(alpha, light); this.elevators.forEach((e, i) => { e.fanOn = this.fans[i]; e.update(alpha, simDt, { light, arrows: v.arrows, inside: v.insideCar === i && v.mode !== 'roof', mirrorOn: c.mirror, time: this.time }); });
    this.machine.update(P.live); this.power.update(simDt, this.time); this.people.update(this.elevators, sim.cars.map((k, i) => ({ car: i, kg: k.extraLoad }))); this.controls.update(dt, P.live ? 1 : P.emergencyJ > 0 ? 0.3 : 0);
    if (this.highlight && this.box.visible) this.box.update();
    // visibility by area
    const s = v.space, wide = v.mode === 'orbit' || v.cutaway; this.building.setFocus(v.target.y, wide, c.lights > 5 ? 2 : c.lights > 3 ? 1 : 0); this.elevators.forEach((e) => { e.front.visible = !v.cutaway; }); this.machine.group.visible = wide || s === 'machine' || s === 'shaft'; this.machine.front.visible = !v.cutaway && !(v.mode === 'machine'); this.machine.roof.visible = !(v.mode === 'machine'); this.power.group.visible = wide || s === 'power'; this.power.front.visible = !v.cutaway && v.mode !== 'gen'; this.building.group.visible = s !== 'power' || wide; this.outside.visible = wide || s === 'floor' || v.insideCar >= 0; this.building.facade.visible = v.mode === 'orbit' || s === 'floor'; this.outside.visible &&= !v.cutaway; this.section.visible = v.cutaway;
    for (const [i, e] of this.elevators.entries()) e.group.visible = wide || v.insideCar === i || (s !== 'power' && (s !== 'floor' || (this.sim.cars[i].doors.pos > 0.005 && Math.abs(e.carY + 1.5 - v.target.y) < 5))); // closed landing doors hide the whole shaft
    this.city.visible = s !== 'shaft' && !v.cutaway;
    if (v.cutaway) { this.clip.constant = v.cutDepth; this.renderer.clippingPlanes = [this.clip]; } else if (this.renderer.clippingPlanes.length) this.renderer.clippingPlanes = [];
    this.lighting(v, light, dt);
    // effects
    const G = P.gen; this.fx.update(simDt, cam.position, { exhaust: this.power.exhaustPos.set(-6.1, 45.4, 11.35), smoke: G.rpm > 200 ? G.smoke : 0, shaftLight: P.live ? (v.cutaway ? 0.3 : 1) : 0, height: this.h * this.renderer.getPixelRatio(), inShaft: s === 'shaft' || v.cutaway || s === 'machine' });
    for (const [i, e] of this.elevators.entries()) { const k = sim.cars[i], y = e.carY - 0.25; if (k.hoist.gearForce > 500 && Math.abs(k.hoist.v) > 0.08 && simDt > 0) for (const q of [-1, 1]) this.fx.spark(new THREE.Vector3(e.cx + q * 1.02, y, Z.car), Math.ceil(4 * Math.min(1, simDt * 60))); if (k.hoist.slipHeat > 1500 && simDt > 0 && Math.random() < 0.35) this.fx.puff(new THREE.Vector3(e.cx, 44.6, -1.45), 0.15, 1, 0.07); if (k.brake.temp > 230 && Math.random() < 0.12 && simDt > 0) this.fx.puff(new THREE.Vector3(e.cx + (i ? -0.62 : 0.62), 44.5, -1.45), 0.2, 1, 0.05); }
    if (this.post) { this.post.heat = [{ p: this.power.radiatorPos, k: (G.coolant - 55) / 35, r: 1.1 }, { p: this.power.resistorPos, k: (P.resistorTemp - 110) / 150, r: 1.2 }, { p: this.power.exhaustPos, k: G.rpm > 400 ? 0.8 : 0, r: 1.4 }]; this.post.render(this.scene, cam, c.ao, this.time); } else { this.renderer.setRenderTarget(null); this.renderer.render(this.scene, cam); }
  }
  fans = [true, true];

  private lighting(v: ViewState, light: number, dt: number) {
    const t = v.hour, elev = Math.sin(((t - 6) / 12) * Math.PI), day = THREE.MathUtils.smoothstep(elev, -0.12, 0.3), az = ((t - 12) / 12) * Math.PI; const dir = new THREE.Vector3(Math.sin(az) * -0.9, Math.max(0.12, elev), 0.75).normalize();
    const u = (this.sky.material as THREE.ShaderMaterial).uniforms, dusk = Math.max(0, 1 - Math.abs(elev) * 4); u.top.value.setRGB(0.012 + day * 0.16, 0.018 + day * 0.33, 0.045 + day * 0.62); u.bot.value.setRGB(0.03 + day * 0.62 + dusk * 0.32, 0.035 + day * 0.7 + dusk * 0.12, 0.06 + day * 0.76); u.sun.value.copy(dir); u.sc.value.setRGB(day * 1.2, day * (0.95 - dusk * 0.4), day * (0.7 - dusk * 0.5)); u.night.value = 1 - day;
    this.cityMat.emissiveIntensity = (1 - day) * 0.5; ropeGlow(v.cutaway ? 1.1 : 0); M.glass.emissive.setHex(0xffc27d); M.glass.emissiveIntensity = v.mode === 'orbit' ? light * (1 - day) * 1.5 : 0; M.ceiling.emissiveIntensity = v.mode === 'orbit' ? light * (0.75 - day * 0.45) : 0; const out = v.space === 'floor' || v.mode === 'orbit' || v.cutaway || v.insideCar >= 0; const indoorDim = v.space === 'floor' && v.mode !== 'orbit';
    this.sun.visible = out; this.sun.intensity = day * (v.cutaway ? 1.2 : 2.6); this.sun.color.setRGB(1, 0.94 - dusk * 0.3, 0.84 - dusk * 0.5); const f = v.mode === 'orbit' ? new THREE.Vector3(0, 20, 4) : v.target; this.sun.target.position.copy(f); this.sun.position.copy(f).addScaledVector(dir, 90);
    this.hemi.intensity = v.cutaway ? 0.35 : out ? 0.06 + day * (indoorDim || v.insideCar >= 0 ? 0.3 : 0.9) : 0.05 + 0.12 * light; this.scene.environmentIntensity = v.cutaway ? 0.2 + 0.2 * light : (v.mode === 'orbit' ? 0.12 + day * 0.4 : indoorDim || v.insideCar >= 0 ? 0.03 + day * 0.07 : 0.03) + (v.space === 'machine' ? 0.17 : v.space === 'power' ? 0.36 : v.insideCar >= 0 ? 0.13 : 0.16) * light + (this.sim.power.emergencyLight ? 0.03 : 0);
    M.lamp.emissiveIntensity = 0.02 + light * 1.15; M.lampShaft.emissiveIntensity = this.sim.power.live ? 2.2 : 0; this.building.exitLamps.emissiveIntensity = this.sim.power.live || this.sim.power.emergencyJ > 0 ? 1.6 : 0;
    // give the nearest working fixtures real lights
    const ref = v.mode === 'walk' || v.mode === 'car' || v.mode === 'roof' ? this.camera.position : v.target; const near = this.fixtures.map((q) => { const y = q.y + (q.dyn?.() ?? 0), l = q.level(); return { q, y, l, d: Math.hypot(q.x - ref.x, (y - ref.y) * 1.5, q.z - ref.z) / Math.sqrt(0.15 + l) }; }).filter((a) => a.l > 0.01).sort((a, b) => a.d - b.d);
    this.pool.forEach((p, i) => { const n = near[i]; if (!n) { p.intensity = 0; return; } const same = Math.abs(p.position.x - n.q.x) + Math.abs(p.position.z - n.q.z) + Math.abs(p.position.y - n.y) < 0.6; if (!same) p.intensity *= Math.exp(-dt * 14); if (same || p.intensity < 0.4) { p.position.set(n.q.x, n.y, n.q.z); p.color.setHex(n.q.color); p.distance = n.q.range; p.intensity += (n.q.power * n.l * (v.cutaway ? 0.6 : 1) - p.intensity) * Math.min(1, dt * 9); } });
    const k = near[0]; if (k && (v.space === 'machine' || v.space === 'power' || v.space === 'floor') && !v.cutaway && v.mode !== 'orbit') { this.key.visible = true; const p = this.key.position; if (Math.hypot(p.x - k.q.x, p.z - k.q.z, p.y - k.y - 0.2) > 0.5) this.key.intensity *= Math.exp(-dt * 14); if (this.key.intensity < 1.5) { p.set(k.q.x, k.y + 0.2, k.q.z); this.key.target.position.set(k.q.x + 0.01, k.y - 3, k.q.z + 0.4); this.key.intensity = 1.6; } if (Math.hypot(p.x - k.q.x, p.z - k.q.z) < 0.6) this.key.intensity += ((v.space === 'floor' ? 11 : v.space === 'machine' ? 13 : 24) * k.l - this.key.intensity) * Math.min(1, dt * 8); } else { this.key.visible = false; this.key.intensity = 0; }
  }
  /** Lower the internal resolution if frames stay slow, raise it again when there is headroom. */
  private adapt(dt: number) { this.frameMs += (dt * 1000 - this.frameMs) * 0.05; if (this.frameMs > 24) this.slow += dt; else if (this.frameMs < 15) this.slow -= dt * 0.25; else this.slow *= 0.98; if (this.slow > 2.5 && this.dprScale > 0.55) { this.dprScale *= 0.85; this.slow = 0; this.resize(this.w, this.h); } else if (this.slow < -6 && this.dprScale < 1) { this.dprScale = Math.min(1, this.dprScale / 0.9); this.slow = 0; this.resize(this.w, this.h); } }

  private ray = new THREE.Raycaster();
  pick(ndc: THREE.Vector2, maxDist: number) {
    this.camera.updateMatrixWorld(); this.ray.setFromCamera(ndc, this.camera); this.ray.far = maxDist; const vis = this.reg.objects.filter((o) => { let p: THREE.Object3D | null = o; while (p) { if (!p.visible) return false; p = p.parent; } return true; });
    const hits = this.ray.intersectObjects(vis, true); const clipZ = this.renderer.clippingPlanes.length ? this.clip.constant : 1e9; for (const h of hits) { if (h.point.z > clipZ) continue; const f = Registry.find(h.object); if (f) { /* prefer a control sitting just in front of a panel */ const c = hits.find((k) => k.distance < h.distance + 0.09 && k.point.z <= clipZ && Registry.find(k.object)?.act.press); if (c && !f.act.press) return { ...Registry.find(c.object)!, hit: c }; return { ...f, hit: h }; } } return null;
  }
}
export const LEVELS = { buffer: SAFETY.bufferGap, fh: BUILDING.floorHeight, plan: PLAN };
