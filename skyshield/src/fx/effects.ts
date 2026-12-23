import * as THREE from 'three';
import type { Game } from '../core/game';
import { Particles } from './particles';
import { softPuff, craterTexture, flameTexture, scorchTexture } from '../world/textures';
import { rand, clamp } from '../core/rng';

export type Material = 'concrete' | 'metal' | 'glass' | 'gas' | 'electric' | 'ground' | 'air';
export interface Fire { id: number; pos: THREE.Vector3; intensity: number; radius: number; building?: number; gas: boolean; suppress: number; age: number; facility?: string; acc: number; spots: THREE.Vector3[]; normal: THREE.Vector3; spreadT: number }

interface Debris { x: number; y: number; z: number; vx: number; vy: number; vz: number; rx: number; ry: number; rz: number; wx: number; wy: number; wz: number; s: number; life: number; settled: boolean; smoke: number }
interface Shock { mesh: THREE.Mesh; t: number; dur: number; r: number; active: boolean }
interface Flash { light: THREE.PointLight; t: number; dur: number; i0: number }
interface Tracer { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number }

export class Effects {
  smoke: Particles; fire: Particles;
  fires: Fire[] = []; private fireId = 1;
  private debris: Debris[] = []; private debrisMesh: THREE.InstancedMesh; private dCur = 0;
  private shocks: Shock[] = []; private flashes: Flash[] = [];
  private craters: THREE.Mesh[] = []; private crCur = 0; private scorches: THREE.Mesh[] = []; private scCur = 0;
  private tracers: Tracer[] = []; private tracerGeo: THREE.BufferGeometry; private tracerLines: THREE.LineSegments; private trCur = 0;
  private arcGeo: THREE.BufferGeometry; private arcLines: THREE.LineSegments; private arcs: { a: THREE.Vector3; b: THREE.Vector3; life: number }[] = [];
  private rain: THREE.LineSegments; private rainPos: Float32Array;
  shake = 0; aberration = 0; heat = 0;
  wind = new THREE.Vector3(3, 0, 1.2);
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private v = new THREE.Vector3(); private s = new THREE.Vector3();
  private qMul: number; private fireLights: THREE.PointLight[] = [];

  constructor(private game: Game) {
    const prof = game.profile; this.qMul = prof.particles / 9000;
    this.smoke = new Particles(Math.floor(prof.particles * 0.58), softPuff(4), false);
    this.fire = new Particles(Math.floor(prof.particles * 0.42), flameTexture(), true);
    game.scene.add(this.smoke.mesh, this.fire.mesh);
    // debris chunks
    const dg = new THREE.DodecahedronGeometry(0.5, 0); dg.scale(1.4, 0.7, 1);
    this.debrisMesh = new THREE.InstancedMesh(dg, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), prof.debris);
    this.debrisMesh.castShadow = true; this.debrisMesh.receiveShadow = true; this.debrisMesh.frustumCulled = false;
    for (let i = 0; i < prof.debris; i++) { this.debris.push({ x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, s: 0, life: 0, settled: true, smoke: 0 }); this.m.makeScale(0, 0, 0); this.debrisMesh.setMatrixAt(i, this.m); this.debrisMesh.setColorAt(i, new THREE.Color(0.6, 0.6, 0.6)); }
    game.scene.add(this.debrisMesh);
    // shockwaves
    const sg = new THREE.SphereGeometry(1, 32, 16);
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        uniforms: { uA: { value: 0 } },
        vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
varying float vF; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vec3 n = normalize(normalMatrix*normal); vF = pow(1.0-abs(dot(n, normalize(-mv.xyz))), 3.0); gl_Position = projectionMatrix*mv;
#include <logdepthbuf_vertex>
}`,
        fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uA; varying float vF; void main(){
#include <logdepthbuf_fragment>
gl_FragColor = vec4(vec3(1.0,0.95,0.88)*vF*uA, vF*uA); }` });
      const mesh = new THREE.Mesh(sg, mat); mesh.visible = false; mesh.renderOrder = 12; game.scene.add(mesh);
      this.shocks.push({ mesh, t: 0, dur: 1, r: 1, active: false });
    }
    // flash lights (fixed count so shaders never recompile)
    const nl = prof.shadows ? 4 : 2;
    for (let i = 0; i < nl; i++) { const l = new THREE.PointLight(0xffaa55, 0, 600, 1.6); game.scene.add(l); this.flashes.push({ light: l, t: 1, dur: 1, i0: 0 }); }
    // dynamic fire lights: a fixed pool reassigned each frame to the strongest nearby fires
    for (let i = 0; i < (prof.shadows ? 5 : 2); i++) { const l = new THREE.PointLight(0xff7a30, 0, 220, 1.4); game.scene.add(l); this.fireLights.push(l); }
    // craters
    const ct = craterTexture(); const cm = new THREE.MeshStandardMaterial({ map: ct, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -4 });
    const sm = new THREE.MeshStandardMaterial({ map: scorchTexture(), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3 });
    for (let i = 0; i < 48; i++) { const c = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sm); c.rotation.x = -Math.PI / 2; c.visible = false; c.renderOrder = 1; game.scene.add(c); this.scorches.push(c); }
    for (let i = 0; i < 48; i++) { const c = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), cm); c.rotation.x = -Math.PI / 2; c.visible = false; c.renderOrder = 1; game.scene.add(c); this.craters.push(c); }
    // tracers
    const TN = 600; this.tracerGeo = new THREE.BufferGeometry(); this.tracerGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TN * 6), 3).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < TN; i++) this.tracers.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0 });
    this.tracerLines = new THREE.LineSegments(this.tracerGeo, new THREE.LineBasicMaterial({ color: new THREE.Color(4, 2.2, 0.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.tracerLines.frustumCulled = false; game.scene.add(this.tracerLines);
    // electrical arcs
    this.arcGeo = new THREE.BufferGeometry(); this.arcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(64 * 8 * 6), 3).setUsage(THREE.DynamicDrawUsage));
    this.arcLines = new THREE.LineSegments(this.arcGeo, new THREE.LineBasicMaterial({ color: new THREE.Color(2.5, 3, 6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.arcLines.frustumCulled = false; game.scene.add(this.arcLines);
    // rain (follows camera)
    const RN = 5000; this.rainPos = new Float32Array(RN * 6); const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < RN; i++) { const x = rand(-120, 120), y = rand(0, 160), z = rand(-120, 120); this.rainPos.set([x, y, z, x + 0.3, y - 2.2, z + 0.1], i * 6); }
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0x9aa6b2, transparent: true, opacity: 0.35, depthWrite: false })); this.rain.frustumCulled = false; this.rain.visible = false; game.scene.add(this.rain);
  }

  private n(base: number) { return Math.max(1, Math.round(base * this.qMul)); }
  qN(base: number) { return this.n(base); }

  // ------------------------------------------------------------------ PRIMITIVES
  flash(pos: THREE.Vector3, intensity: number, color = 0xffaa55, dur = 0.35) {
    let best = this.flashes[0]; for (const f of this.flashes) if (f.light.intensity / (f.i0 || 1) < best.light.intensity / (best.i0 || 1)) best = f;
    intensity = Math.min(intensity, 30000); const sz = Math.min(90, Math.sqrt(intensity) * 1.2);
    best.light.position.copy(pos); best.light.color.setHex(color); best.light.distance = Math.min(1500, Math.sqrt(intensity) * 18); best.i0 = intensity; best.t = 0; best.dur = dur; best.light.intensity = intensity;
    this.fire.emit({ x: pos.x, y: pos.y, z: pos.z, life: dur * 0.6, size0: sz, size1: sz * 1.5, r: 1.5, g: 1.2, b: 0.9, a: 0.9, a1: 0, fadeIn: 0 });
  }
  shockwave(pos: THREE.Vector3, radius: number, dur = 0.9) {
    const s = this.shocks.find(s => !s.active) ?? this.shocks[0];
    s.active = true; s.t = 0; s.dur = dur; s.r = radius; s.mesh.position.copy(pos); s.mesh.visible = true;
    const camD = this.game.camera.position.distanceTo(pos);
    if (camD < radius * 6) { const k = clamp(1 - camD / (radius * 6), 0, 1); this.shake = Math.max(this.shake, k * 1.4); this.aberration = Math.max(this.aberration, k); }
  }
  scorch(x: number, z: number, r: number) { const c = this.scorches[this.scCur]; this.scCur = (this.scCur + 1) % this.scorches.length; c.position.set(x, 0.11 + this.scCur * 0.002, z); c.scale.setScalar(r * 2); c.rotation.z = Math.random() * 6; c.visible = true; }
  crater(x: number, z: number, r: number) {
    const c = this.craters[this.crCur]; this.crCur = (this.crCur + 1) % this.craters.length;
    c.position.set(x, 0.12 + this.crCur * 0.002, z); c.scale.setScalar(r * 2); c.rotation.z = Math.random() * 6; c.visible = true;
  }
  debrisBurst(pos: THREE.Vector3, count: number, speed: number, kind: Material, size = 1) {
    const col = new THREE.Color();
    for (let k = 0; k < count; k++) {
      const i = this.dCur; this.dCur = (this.dCur + 1) % this.debris.length; const d = this.debris[i];
      const a = Math.random() * Math.PI * 2, up = rand(0.2, 1);
      d.x = pos.x; d.y = pos.y; d.z = pos.z; d.vx = Math.cos(a) * speed * rand(0.3, 1); d.vz = Math.sin(a) * speed * rand(0.3, 1); d.vy = up * speed;
      d.wx = rand(-8, 8); d.wy = rand(-8, 8); d.wz = rand(-8, 8); d.s = size * (kind === 'glass' ? rand(0.15, 0.4) : rand(0.4, 1.8)); d.life = rand(25, 60); d.settled = false; d.smoke = kind === 'metal' ? rand(1, 3) : kind === 'concrete' && Math.random() < 0.22 ? 5 : 0;
      if (kind === 'concrete' || kind === 'ground') col.setRGB(rand(0.45, 0.65), rand(0.43, 0.6), rand(0.4, 0.55)); else if (kind === 'metal') col.setRGB(0.18, 0.18, 0.2); else if (kind === 'glass') col.setRGB(0.5, 0.7, 0.8); else col.setRGB(0.3, 0.28, 0.25);
      this.debrisMesh.setColorAt(i, col);
    }
    this.debrisMesh.instanceColor!.needsUpdate = true;
  }
  scatterRubble(x: number, z: number, w: number, d: number, n: number) {
    const col = new THREE.Color();
    for (let k = 0; k < n; k++) { const i = this.dCur; this.dCur = (this.dCur + 1) % this.debris.length; const b = this.debris[i];
      b.x = x + rand(-w, w) * 0.75; b.z = z + rand(-d, d) * 0.75; b.y = this.game.city.heightAt(b.x, b.z) + 0.3; b.vx = b.vy = b.vz = 0; b.settled = true; b.s = rand(0.8, 2.5); b.life = 600; b.rx = rand(0, 6); b.ry = rand(0, 6); b.rz = rand(0, 6); b.smoke = 0;
      col.setRGB(rand(0.5, 0.62), rand(0.48, 0.58), rand(0.44, 0.52)); this.debrisMesh.setColorAt(i, col); this.writeDebris(i); }
    this.debrisMesh.instanceColor!.needsUpdate = true; this.debrisMesh.instanceMatrix.needsUpdate = true;
  }
  smokePuff(pos: THREE.Vector3, size: number, dark = 0.3, life = 4, vy = 2) {
    this.smoke.emit({ x: pos.x + rand(-1, 1) * size * 0.2, y: pos.y, z: pos.z + rand(-1, 1) * size * 0.2, vx: rand(-1, 1), vy, vz: rand(-1, 1), life, size0: size * 0.5, size1: size * 2, r: dark, g: dark, b: dark, a: 0.7, a1: 0, drag: 0.6, buoy: 0.5 });
  }
  dustCloud(pos: THREE.Vector3, radius: number, n: number) {
    for (let k = 0; k < this.n(n); k++) { const a = Math.random() * 6.28, sp = rand(0.3, 1) * radius * 0.6;
      const c = rand(0.36, 0.47);
      this.smoke.emit({ x: pos.x + rand(-3, 3), y: pos.y + rand(0, 6), z: pos.z + rand(-3, 3), vx: Math.cos(a) * sp, vy: rand(1, 5), vz: Math.sin(a) * sp, life: rand(12, 26), size0: radius * 0.2, size1: radius * rand(0.6, 1.1), r: c, g: c * 0.95, b: c * 0.86, a: 0.8, a1: 0, drag: 0.8, buoy: 0.15, fadeIn: 0.05 }); }
  }
  glass(pos: THREE.Vector3, n: number) {
    for (let k = 0; k < this.n(n); k++) this.fire.emit({ x: pos.x + rand(-6, 6), y: pos.y + rand(-4, 4), z: pos.z + rand(-6, 6), vx: rand(-6, 6), vy: rand(-2, 4), vz: rand(-6, 6), life: rand(1.5, 3.5), size0: 0.35, size1: 0.2, r: 0.9, g: 1.1, b: 1.3, a: 0.9, a1: 0.1, grav: 1, drag: 0.2, fadeIn: 0, wind: 0.1 });
    this.debrisBurst(pos, Math.min(12, Math.ceil(n / 5)), 6, 'glass');
  }
  sparks(pos: THREE.Vector3, n: number, speed = 20, blue = false) {
    for (let k = 0; k < this.n(n); k++) { const a = Math.random() * 6.28, u = rand(-0.2, 1);
      this.fire.emit({ x: pos.x, y: pos.y, z: pos.z, vx: Math.cos(a) * speed * rand(0.2, 1), vy: u * speed, vz: Math.sin(a) * speed * rand(0.2, 1), life: rand(0.5, 1.6), size0: 0.5, size1: 0.15, r: blue ? 1.2 : 2.5, g: blue ? 1.6 : 1.3, b: blue ? 3 : 0.4, a: 1, a1: 0, grav: 1, drag: 0.4, fadeIn: 0, wind: 0 }); }
  }
  arc(a: THREE.Vector3, b: THREE.Vector3, life = 0.25) { if (this.arcs.length > 60) this.arcs.shift(); this.arcs.push({ a: a.clone(), b: b.clone(), life }); }
  tracer(from: THREE.Vector3, dir: THREE.Vector3, speed: number) {
    const t = this.tracers[this.trCur]; this.trCur = (this.trCur + 1) % this.tracers.length;
    t.x = from.x; t.y = from.y; t.z = from.z; t.vx = dir.x * speed; t.vy = dir.y * speed; t.vz = dir.z * speed; t.life = 1.6;
  }
  trail(pos: THREE.Vector3, size: number, kind: 'smoke' | 'rocket' | 'contrail' | 'plasma' | 'shock' | 'steam', vel?: THREE.Vector3) {
    switch (kind) {
      case 'smoke': this.smoke.emit({ x: pos.x, y: pos.y, z: pos.z, vx: rand(-0.5, 0.5), vy: rand(0, 1), vz: rand(-0.5, 0.5), life: rand(5, 9), size0: size, size1: size * 6, r: 0.82, g: 0.82, b: 0.82, a: 0.55, a1: 0, drag: 1.2, buoy: 0.2, fadeIn: 0.02 }); break;
      case 'contrail': this.smoke.emit({ x: pos.x, y: pos.y, z: pos.z, life: rand(10, 16), size0: size, size1: size * 5, r: 1, g: 1, b: 1, a: 0.35, a1: 0, drag: 0.5, fadeIn: 0.02 }); break;
      case 'rocket': this.fire.emit({ x: pos.x, y: pos.y, z: pos.z, life: 0.12, size0: size * 2.2, size1: size, r: 2.2, g: 1.3, b: 0.5, a: 1, a1: 0, fadeIn: 0 });
        this.smoke.emit({ x: pos.x, y: pos.y, z: pos.z, vx: rand(-1, 1), vy: rand(-1, 1), vz: rand(-1, 1), life: rand(6, 11), size0: size * 1.2, size1: size * 8, r: 0.78, g: 0.77, b: 0.75, a: 0.6, a1: 0, drag: 1.2, buoy: 0.25, fadeIn: 0.02 }); break;
      case 'plasma': this.fire.emit({ x: pos.x, y: pos.y, z: pos.z, life: rand(0.25, 0.6), size0: size * 4, size1: size * 1.5, r: 2.6, g: 1.6, b: 1.2, a: 1, a1: 0, fadeIn: 0 });
        this.smoke.emit({ x: pos.x, y: pos.y, z: pos.z, life: rand(8, 14), size0: size, size1: size * 7, r: 0.9, g: 0.85, b: 0.8, a: 0.4, a1: 0, drag: 0.6, fadeIn: 0.02 }); break;
      case 'shock': if (vel) for (let k = 1; k <= 4; k++) this.fire.emit({ x: pos.x - vel.x * k * 0.004, y: pos.y - vel.y * k * 0.004, z: pos.z - vel.z * k * 0.004, life: 0.05, size0: size * (1.3 - k * 0.2), size1: size * 0.5, r: 1.4, g: 1.6, b: 2.6, a: 1, a1: 0, fadeIn: 0 }); break;
      case 'steam': this.smoke.emit({ x: pos.x + rand(-2, 2), y: pos.y, z: pos.z + rand(-2, 2), vx: rand(-1, 1), vy: rand(3, 6), vz: rand(-1, 1), life: rand(3, 6), size0: size, size1: size * 4, r: 0.78, g: 0.78, b: 0.8, a: 0.32, a1: 0, drag: 0.6, buoy: 1 }); break;
    }
  }

  // ------------------------------------------------------------------ COMPOSITE EFFECTS
  /** Ground / building detonation. size ≈ blast radius in metres. */
  explosion(pos: THREE.Vector3, size: number, mat: Material = 'concrete', ground = true, secondary = false) {
    const g = this.game; this.heat = Math.max(this.heat, 0.8);
    this.flash(pos.clone().setY(pos.y + size * 0.3), size * size * 6, mat === 'electric' ? 0x9fc4ff : 0xffb070, 0.25 + size * 0.01);
    this.shockwave(pos, size * 2.4, 0.5 + size * 0.012);
    const nf = this.n(18 + size * 1.2), ns = this.n(14 + size);
    for (let k = 0; k < nf; k++) { const a = Math.random() * 6.28, el = Math.random() * 1.4, sp = rand(0.3, 1) * size * 0.9;
      this.fire.emit({ x: pos.x, y: pos.y + size * 0.15, z: pos.z, vx: Math.cos(a) * Math.cos(el) * sp, vy: Math.sin(el) * sp + size * 0.3, vz: Math.sin(a) * Math.cos(el) * sp, life: rand(0.5, 1.4) + size * 0.012, size0: size * 0.35, size1: size * rand(0.6, 1.1), r: 2.6, g: rand(1.1, 1.6), b: 0.35, r1: 0.6, g1: 0.18, b1: 0.05, a: 1, a1: 0, drag: 2.2, buoy: 4, fadeIn: 0 }); }
    for (let k = 0; k < ns; k++) { const a = Math.random() * 6.28, sp = rand(0.2, 0.7) * size * 0.6; const c = mat === 'concrete' || mat === 'ground' ? rand(0.32, 0.45) : rand(0.08, 0.16);
      this.smoke.emit({ x: pos.x, y: pos.y + rand(0, size * 0.4), z: pos.z, vx: Math.cos(a) * sp, vy: rand(2, 6) + size * 0.12, vz: Math.sin(a) * sp, life: rand(10, 22) + size * 0.1, size0: size * 0.4, size1: size * rand(1.2, 2.2), r: c, g: c * 0.96, b: c * 0.9, a: 0.85, a1: 0, drag: 0.9, buoy: 0.6, fadeIn: 0.04 }); }
    this.sparks(pos, 14 + size * 0.6, size * 1.2);
    if (ground && pos.y < 3) { this.crater(pos.x, pos.z, size * 0.55); this.scorch(pos.x, pos.z, size * 1.5); this.dustCloud(pos, size * 1.4, 8 + size * 0.25);
      // ground-hugging dust ring racing outward with the shock front
      for (let k = 0; k < this.n(26 + size * 0.4); k++) { const a = k / (26 + size * 0.4) * 6.283 + rand(-0.1, 0.1), sp = size * rand(1.6, 2.4); const c = rand(0.4, 0.52);
        this.smoke.emit({ x: pos.x + Math.cos(a) * size * 0.3, y: 1.5, z: pos.z + Math.sin(a) * size * 0.3, vx: Math.cos(a) * sp, vy: rand(0.5, 2), vz: Math.sin(a) * sp, life: rand(4, 8), size0: size * 0.25, size1: size * 0.9, r: c, g: c * 0.94, b: c * 0.85, a: 0.7, a1: 0, drag: 1.6, fadeIn: 0.02 }); } }
    // fiery tongues thrown out of the fireball
    for (let k = 0; k < this.n(8 + size * 0.15); k++) { const a = Math.random() * 6.28, el = rand(0.1, 1.2), sp = size * rand(0.6, 1.4);
      this.fire.emit({ x: pos.x, y: pos.y + size * 0.2, z: pos.z, vx: Math.cos(a) * Math.cos(el) * sp, vy: Math.sin(el) * sp, vz: Math.sin(a) * Math.cos(el) * sp, life: rand(0.5, 1.1), size0: size * 0.22, size1: size * 0.05, r: 3, g: 1.5, b: 0.4, r1: 1, g1: 0.15, b1: 0, a: 1, a1: 0, drag: 1.6, grav: 0.3, fadeIn: 0, stretch: 1.8 }); }
    // secondary cook-off blasts after large detonations
    if (!secondary && size > 18) { const n = Math.min(5, 1 + Math.floor(size / 18)); for (let k = 0; k < n; k++) g.after(rand(0.5, 3.8), () => { const p = pos.clone().add(new THREE.Vector3(rand(-1, 1) * size * 0.9, 0, rand(-1, 1) * size * 0.9)); p.y = Math.max(0.5, Math.min(pos.y, g.city.heightAt(p.x, p.z) + 1)); this.explosion(p, size * rand(0.18, 0.32), mat === 'electric' ? 'electric' : 'concrete', p.y < 3, true); }); }
    this.debrisBurst(pos, Math.min(40, 6 + Math.floor(size * 0.5)), 10 + size * 0.4, mat === 'gas' ? 'metal' : mat === 'electric' ? 'metal' : 'concrete');
    if (size > 40 && !secondary) this.mushroom(pos, size);
    if (mat === 'electric') { for (let k = 0; k < 6; k++) this.arc(pos.clone().add(new THREE.Vector3(rand(-8, 8), rand(2, 14), rand(-8, 8))), pos.clone().add(new THREE.Vector3(rand(-12, 12), rand(0, 4), rand(-12, 12))), rand(0.2, 0.8)); this.sparks(pos, 60, 30, true); }
    g.audio.explosion(pos, size, mat);
    if (!secondary) g.director.event(pos, size * (mat === 'gas' ? 2 : 1), mat === 'gas' ? 'GAS EXPLOSION' : 'IMPACT');
  }
  airburst(pos: THREE.Vector3, size: number) {
    this.flash(pos, size * size * 10, 0xffd0a0, 0.18); this.shockwave(pos, size * 3, 0.45);
    for (let k = 0; k < this.n(16); k++) { const a = Math.random() * 6.28, b = rand(-1.2, 1.2), sp = rand(0.4, 1) * size * 2;
      this.fire.emit({ x: pos.x, y: pos.y, z: pos.z, vx: Math.cos(a) * Math.cos(b) * sp, vy: Math.sin(b) * sp, vz: Math.sin(a) * Math.cos(b) * sp, life: rand(0.3, 0.8), size0: size, size1: size * 1.8, r: 2.6, g: 1.5, b: 0.5, r1: 0.5, g1: 0.1, b1: 0, a: 1, a1: 0, drag: 3, fadeIn: 0 }); }
    for (let k = 0; k < this.n(10); k++) this.smoke.emit({ x: pos.x + rand(-2, 2) * size * 0.3, y: pos.y, z: pos.z + rand(-2, 2) * size * 0.3, vx: rand(-2, 2), vy: rand(-1, 1), vz: rand(-2, 2), life: rand(8, 16), size0: size, size1: size * 3.2, r: 0.12, g: 0.11, b: 0.1, a: 0.85, a1: 0, drag: 1, fadeIn: 0.03 });
    // falling burning fragments with smoke trails
    for (let k = 0; k < this.n(12); k++) { const a = Math.random() * 6.28, sp = rand(10, 40);
      this.fire.emit({ x: pos.x, y: pos.y, z: pos.z, vx: Math.cos(a) * sp, vy: rand(-5, 25), vz: Math.sin(a) * sp, life: rand(2, 4.5), size0: 1.2, size1: 0.4, r: 2.6, g: 1.4, b: 0.4, a: 1, a1: 0.3, grav: 1, drag: 0.3, fadeIn: 0 }); }
    this.debrisBurst(pos, 5, 25, 'metal', 0.6);
    this.game.audio.explosion(pos, size * 0.8, 'air');
  }
  mushroom(pos: THREE.Vector3, size: number) {
    for (let k = 0; k < this.n(40); k++) { const t = k / 40; const c = rand(0.18, 0.32);
      this.smoke.emit({ x: pos.x + rand(-1, 1) * size * 0.2, y: pos.y + size * 0.2, z: pos.z + rand(-1, 1) * size * 0.2, vx: rand(-2, 2) * (0.5 + t), vy: size * (0.25 + t * 0.65), vz: rand(-2, 2) * (0.5 + t), life: rand(16, 30), size0: size * 0.6, size1: size * (1.5 + t * 1.6), r: c, g: c * 0.93, b: c * 0.85, a: 0.85, a1: 0, drag: 0.45 + t * 0.2, buoy: 0, fadeIn: 0.05 });
      if (k % 3 === 0) this.fire.emit({ x: pos.x, y: pos.y + size * 0.2, z: pos.z, vx: rand(-3, 3), vy: size * (0.2 + t * 0.6), vz: rand(-3, 3), life: rand(1.5, 3.5), size0: size * 0.7, size1: size * 1.3, r: 2.4, g: 0.9, b: 0.25, r1: 0.4, g1: 0.08, b1: 0, a: 0.9, a1: 0, drag: 0.6, fadeIn: 0 }); }
  }
  /** Boiling-liquid expanding-vapour explosion: huge rising fireball from a pressurised tank. */
  bleve(pos: THREE.Vector3, size: number) {
    this.flash(pos, size * size * 20, 0xff9040, 1.2); this.shockwave(pos, size * 3.5, 1.1);
    for (let k = 0; k < this.n(110); k++) { const a = Math.random() * 6.28, el = rand(-0.2, 1.4), sp = rand(0.2, 1) * size * 0.8;
      this.fire.emit({ x: pos.x, y: pos.y + size * 0.3, z: pos.z, vx: Math.cos(a) * Math.cos(el) * sp, vy: Math.sin(el) * sp + size * 0.4, vz: Math.sin(a) * Math.cos(el) * sp, life: rand(2, 4.5), size0: size * 0.5, size1: size * rand(0.9, 1.5), r: 2.3, g: rand(0.75, 1.15), b: 0.18, r1: 0.6, g1: 0.1, b1: 0.01, a: 0.75, a1: 0, drag: 1.1, buoy: 6, fadeIn: 0 }); }
    for (let k = 0; k < this.n(60); k++) this.smoke.emit({ x: pos.x + rand(-1, 1) * size * 0.3, y: pos.y + size * rand(0.4, 1.4), z: pos.z + rand(-1, 1) * size * 0.3, vx: rand(-3, 3), vy: rand(6, 16), vz: rand(-3, 3), life: rand(20, 40), size0: size * 0.8, size1: size * 3, r: 0.07, g: 0.06, b: 0.06, a: 0.9, a1: 0, drag: 0.5, buoy: 0.8, fadeIn: 0.08 });
    this.debrisBurst(pos, 30, 45, 'metal', 2);
    this.game.audio.explosion(pos, size * 1.6, 'gas');
    this.game.director.event(pos, size * 3, 'BLEVE');
  }

  /** Thermite / incendiary burst: blinding white-hot shower of burning fragments and white smoke, no blast wave. */
  incendiary(pos: THREE.Vector3, r: number) {
    this.flash(pos.clone().setY(pos.y + 3), 2500, 0xfff0d0, 0.25); this.heat = Math.max(this.heat, 0.7);
    for (let k = 0; k < this.n(40 + r); k++) { const a = Math.random() * 6.28, sp = rand(4, 16) * (0.5 + r / 40);
      this.fire.emit({ x: pos.x, y: pos.y + 1, z: pos.z, vx: Math.cos(a) * sp, vy: rand(4, 16), vz: Math.sin(a) * sp, life: rand(1.2, 2.6), size0: rand(0.8, 1.6), size1: 0.4, r: 3, g: 2.6, b: 1.8, r1: 2.6, g1: 0.9, b1: 0.15, a: 1, a1: 0.4, grav: 1, drag: 0.3, fadeIn: 0 });
      if (k % 3 === 0) this.smoke.emit({ x: pos.x, y: pos.y + 1, z: pos.z, vx: Math.cos(a) * sp * 0.3, vy: rand(3, 7), vz: Math.sin(a) * sp * 0.3, life: rand(6, 12), size0: 2, size1: 9, r: 0.82, g: 0.82, b: 0.8, a: 0.55, a1: 0, drag: 0.6, buoy: 0.5, fadeIn: 0.05 }); }
    for (let k = 0; k < this.n(12); k++) this.fire.emit({ x: pos.x + rand(-2, 2), y: pos.y + 0.5, z: pos.z + rand(-2, 2), vy: rand(1, 3), life: rand(0.6, 1.2), size0: r * 0.25, size1: r * 0.35, r: 3, g: 2, b: 0.8, a: 0.8, a1: 0, fadeIn: 0, stretch: 1.6 });
    this.scorch(pos.x, pos.z, r * 0.6); this.game.audio.explosion(pos, 7, 'gas');
  }
  /** Fuel-tank fireball of a hit vehicle. */
  carExplosion(pos: THREE.Vector3) {
    this.flash(pos.clone().setY(2), 1500, 0xffa050, 0.3); this.shockwave(pos.clone().setY(1), 9, 0.35);
    for (let k = 0; k < this.n(22); k++) { const a = Math.random() * 6.28, sp = rand(2, 7);
      this.fire.emit({ x: pos.x, y: 1.2, z: pos.z, vx: Math.cos(a) * sp, vy: rand(5, 12), vz: Math.sin(a) * sp, life: rand(0.6, 1.3), size0: 2.6, size1: 4.5, r: 3, g: 1.6, b: 0.4, r1: 0.8, g1: 0.12, b1: 0, a: 1, a1: 0, drag: 2, buoy: 4, fadeIn: 0 }); }
    for (let k = 0; k < this.n(10); k++) this.smoke.emit({ x: pos.x, y: 3, z: pos.z, vx: rand(-1, 1), vy: rand(4, 8), vz: rand(-1, 1), life: rand(8, 14), size0: 3, size1: 10, r: 0.06, g: 0.06, b: 0.06, a: 0.85, a1: 0, drag: 0.6, buoy: 0.6, fadeIn: 0.05 });
    this.debrisBurst(pos.clone().setY(1), 5, 9, 'metal', 0.5); this.scorch(pos.x, pos.z, 6);
    this.game.audio.explosion(pos, 9, 'gas');
  }
  /** Pressurised gas fire surging: a rolling fireball puff. */
  private flareUp(f: Fire) {
    const p = f.pos; for (let k = 0; k < this.n(18); k++) this.fire.emit({ x: p.x + rand(-3, 3), y: p.y + f.radius * rand(0.5, 1.5), z: p.z + rand(-3, 3), vx: rand(-4, 4), vy: rand(10, 22), vz: rand(-4, 4), life: rand(1, 2), size0: f.radius * 0.5, size1: f.radius * 0.95, r: 2.4, g: 1, b: 0.22, r1: 0.5, g1: 0.08, b1: 0, a: 0.8, a1: 0, drag: 1, buoy: 5, fadeIn: 0 });
    this.flash(p.clone().setY(p.y + f.radius), 5000, 0xff8030, 0.5); this.game.audio.explosion(p, f.radius * 0.6, 'gas');
  }
  /** Building fires creep up storeys and along the facade, scorching soot streaks above each burning window. */
  private spread(f: Fire, dt: number) {
    if (f.building === undefined || f.gas) return; const b = this.game.city.buildings[f.building]; if (!b || b.state >= 3) return;
    f.spreadT += dt * f.intensity * (f.suppress ? 0.1 : 1);
    if (f.spreadT < 7 || f.spots.length >= 9) return; f.spreadT = 0;
    const base = f.spots[Math.floor(Math.random() * f.spots.length)]; const p = base.clone();
    if (Math.random() < 0.6) p.y = Math.min(b.def.h - 1.5, p.y + 3.6); else { const along = new THREE.Vector3(-f.normal.z, 0, f.normal.x); p.addScaledVector(along, rand(-1, 1) * 7); p.x = clamp(p.x, b.def.x - b.def.w / 2, b.def.x + b.def.w / 2); p.z = clamp(p.z, b.def.z - b.def.d / 2, b.def.z + b.def.d / 2); }
    if (f.spots.some(s => s.distanceTo(p) < 2)) return;
    f.spots.push(p); this.game.city.soot(b, p);
    if (Math.random() < 0.5) this.glass(p, 10); // windows blow out as the fire reaches them
  }

  // ------------------------------------------------------------------ FIRES
  addFire(pos: THREE.Vector3, intensity: number, radius: number, building?: number, gas = false, facility?: string, normal?: THREE.Vector3): number {
    const f: Fire = { id: this.fireId++, pos: pos.clone(), intensity, radius: Math.max(4, radius), building, gas, suppress: 0, age: 0, facility, acc: 0, spots: [pos.clone()], normal: normal?.clone() ?? new THREE.Vector3(), spreadT: 0 };
    this.fires.push(f); this.game.events.emit('fireStarted', f); return f.id;
  }
  removeFire(id: number) { const i = this.fires.findIndex(f => f.id === id); if (i >= 0) this.fires.splice(i, 1); }
  fireById(id: number) { return this.fires.find(f => f.id === id); }

  update(dt: number, rdt: number) {
    const g = this.game; const wx = this.wind.x, wz = this.wind.z;
    // fires
    const pressure = g.infra.water; const night = g.sky.night;
    let heat = 0;
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i]; f.age += dt;
      const gasFed = f.gas && g.infra.gasPressure > 0.15 && f.age < 240;
      if (f.suppress > 0) f.intensity -= f.suppress * dt * 0.05 * (0.15 + 0.85 * pressure) * (gasFed ? 0.15 : 1);
      else if (!gasFed) f.intensity = Math.min(1, f.intensity + dt * 0.006 * (g.sky.raining ? -2 : 1));
      f.suppress = 0;
      if (f.building !== undefined) { const b = g.city.buildings[f.building]; if (b && b.state < 3) { b.hp -= f.intensity * dt * 0.12; if (b.hp <= 0) g.city.startCollapse(b); } }
      if (f.intensity <= 0.03) { for (let k = 0; k < 10; k++) this.trail(f.pos, f.radius * 0.5, 'steam'); this.fires.splice(i, 1); g.events.emit('fireOut', f); continue; }
      const I = f.intensity, R = f.radius;
      this.spread(f, dt);
      f.acc += dt * (f.gas ? 55 : 30) * I * this.qMul * (0.6 + Math.min(R, 30) / 25) * (0.6 + f.spots.length * 0.15);
      while (f.acc > 1) {
        f.acc -= 1;
        const sp = f.spots[Math.floor(Math.random() * f.spots.length)] ?? f.pos; const r = f.spots.length > 1 ? Math.min(R, 10) : R; const nx = f.normal.x, nz = f.normal.z;
        const bx = sp.x + nx * 1.2, by = sp.y, bz = sp.z + nz * 1.2; const k = Math.random();
        if (f.gas) { // roaring pressurised jet: tall stretched tongues over a white-hot base
          this.fire.emit({ x: bx + rand(-1, 1) * r * 0.12, y: by, z: bz + rand(-1, 1) * r * 0.12, vx: rand(-2, 2), vy: rand(28, 50) * I, vz: rand(-2, 2), life: rand(0.7, 1.4), size0: r * 0.4, size1: r * 0.7, r: 2.5, g: 1.3, b: 0.35, r1: 1.1, g1: 0.18, b1: 0.02, a: 0.85, a1: 0, drag: 0.35, fadeIn: 0.04, stretch: rand(2.2, 3.4) });
          if (k < 0.25) this.fire.emit({ x: bx, y: by + 1, z: bz, vy: rand(8, 14), life: 0.35, size0: r * 0.5, size1: r * 0.3, r: 3.2, g: 2.8, b: 2, a: 1, a1: 0, fadeIn: 0 });
        } else if (k < 0.5) { // flame tongues licking upward out of windows / debris
          this.fire.emit({ x: bx + rand(-1, 1) * r * 0.4, y: by + rand(-0.5, 1), z: bz + rand(-1, 1) * r * 0.4, vx: nx * rand(0.5, 2) + rand(-0.6, 0.6), vy: rand(3.5, 8) * (0.5 + I), vz: nz * rand(0.5, 2) + rand(-0.6, 0.6), life: rand(0.55, 1.15), size0: r * 0.3 * (0.5 + I), size1: r * 0.12, r: 2.9, g: 1.45, b: 0.38, r1: 1.4, g1: 0.18, b1: 0.02, a: 1, a1: 0, drag: 0.5, buoy: 3, fadeIn: 0.08, wind: 0.45, stretch: rand(1.5, 2.4) });
        } else if (k < 0.62) { // white-yellow core
          this.fire.emit({ x: bx + rand(-1, 1) * r * 0.2, y: by, z: bz + rand(-1, 1) * r * 0.2, vy: rand(1, 3), life: rand(0.3, 0.55), size0: r * 0.28, size1: r * 0.18, r: 3.2, g: 2.5, b: 1.3, a: 0.9, a1: 0, fadeIn: 0.05, stretch: 1.3 });
        } else if (k < 0.72) { // embers carried by the wind
          this.fire.emit({ x: bx + rand(-1, 1) * r * 0.4, y: by + r * 0.3, z: bz + rand(-1, 1) * r * 0.4, vx: rand(-1.5, 1.5), vy: rand(4, 11), vz: rand(-1.5, 1.5), life: rand(1.8, 4), size0: rand(0.25, 0.5), size1: 0.12, r: 3, g: 1.2, b: 0.25, a: 1, a1: 0, drag: 0.35, buoy: 0.6, wind: 1.2, fadeIn: 0 });
        } else if (k < 0.8) { // fire-lit glow at the base of the smoke
          this.fire.emit({ x: bx, y: by + r * 0.6, z: bz, vy: rand(2, 4), life: rand(0.8, 1.4), size0: r * 0.9, size1: r * 1.5, r: 0.55 * I, g: 0.16 * I, b: 0.02, a: 0.55, a1: 0, fadeIn: 0.2, wind: 0.5 });
        }
        if (Math.random() < (f.gas ? 0.28 : 0.5)) { const c = rand(0.05, 0.13) * (f.suppress ? 2.6 : 1);
          this.smoke.emit({ x: bx + rand(-1, 1) * r * 0.3, y: by + r * 0.45 + (f.gas ? r : 0), z: bz + rand(-1, 1) * r * 0.3, vx: nx * 1.5 + rand(-1, 1), vy: rand(5, 10) * (0.5 + I), vz: nz * 1.5 + rand(-1, 1), life: rand(12, 24), size0: r * 0.45, size1: r * rand(1.8, 3.4) * (0.6 + I), r: c + 0.06 * night, g: c + 0.02 * night, b: c * 0.95, a: 0.78, a1: 0, drag: 0.4, buoy: 0.8, fadeIn: 0.05 }); }
      }
      if (f.gas && Math.random() < dt * 0.12 * I) this.flareUp(f);
      if (Math.random() < dt * 2) this.sparks(f.spots[0] ?? f.pos, 2, 6);
      const cd = g.camera.position.distanceTo(f.pos); if (cd < 120) heat = Math.max(heat, (1 - cd / 120) * I);
    }
    this.heat = heat;
    const cp = g.camera.position; const ranked = this.fires.length > this.fireLights.length ? [...this.fires].sort((a, b) => b.intensity * b.radius / (1 + a.pos.distanceTo(cp) * 0.002) - a.intensity * a.radius / (1 + b.pos.distanceTo(cp) * 0.002)) : this.fires;
    this.fireLights.forEach((l, i) => { const f = ranked[i]; if (!f) { l.intensity = 0; return; } l.position.copy(f.pos).addScaledVector(f.normal, 9).y += f.radius * 0.4 + 3; l.intensity = f.intensity * (f.gas ? 14000 : 2600) * (0.7 + Math.random() * 0.6) * (0.25 + night) * (0.7 + Math.min(f.spots.length, 6) * 0.1); l.distance = 70 + f.radius * 6; });
    // flashes
    for (const f of this.flashes) { if (f.t >= f.dur) { f.light.intensity = 0; continue; } f.t += rdt; f.light.intensity = f.i0 * Math.pow(1 - Math.min(1, f.t / f.dur), 2); }
    // fire lights: keep the strongest flash slot hinting the biggest fire at night
    void night;
    // shockwaves
    for (const s of this.shocks) { if (!s.active) continue; s.t += dt; const t = s.t / s.dur; if (t >= 1) { s.active = false; s.mesh.visible = false; continue; }
      const r = s.r * (1 - Math.pow(1 - t, 2.2)); s.mesh.scale.setScalar(Math.max(0.1, r)); ((s.mesh.material as THREE.ShaderMaterial).uniforms.uA.value = (1 - t) * 0.9); }
    // debris physics
    const city = g.city; let dirty = false;
    for (let i = 0; i < this.debris.length; i++) {
      const d = this.debris[i]; if (d.settled) { if (d.life < 600) { d.life -= dt; if (d.life <= 0 && d.s > 0) { d.s = 0; this.writeDebris(i); dirty = true; } } continue; }
      d.vy -= 9.81 * dt; const drag = Math.exp(-0.15 * dt); d.vx *= drag; d.vz *= drag;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.rx += d.wx * dt; d.ry += d.wy * dt; d.rz += d.wz * dt;
      if (d.smoke > 0 && Math.random() < dt * 20) this.trail(this.v.set(d.x, d.y, d.z), 0.6, 'smoke');
      if (d.smoke >= 5 && Math.random() < dt * 40) this.fire.emit({ x: d.x, y: d.y, z: d.z, life: rand(0.2, 0.45), size0: d.s * 1.6, size1: d.s * 0.4, r: 2.8, g: 1.3, b: 0.3, a: 1, a1: 0, fadeIn: 0 });
      const gh = city.heightAt(d.x, d.z) + d.s * 0.3;
      if (d.y < gh) {
        if (d.y < gh - 4) { d.vx *= -0.3; d.vz *= -0.3; d.x -= d.vx * dt * 2; d.z -= d.vz * dt * 2; } // hit a wall: bounce back
        else { d.y = gh; d.vy = -d.vy * 0.28; d.vx *= 0.55; d.vz *= 0.55; d.wx *= 0.5; d.wy *= 0.5; d.wz *= 0.5;
          if (Math.abs(d.vy) < 1.2 && d.vx * d.vx + d.vz * d.vz < 2) { d.settled = true; d.vy = 0; } }
      }
      this.writeDebris(i); dirty = true;
    }
    if (dirty) this.debrisMesh.instanceMatrix.needsUpdate = true;
    // tracers
    const tp = this.tracerGeo.attributes.position.array as Float32Array;
    for (let i = 0; i < this.tracers.length; i++) { const t = this.tracers[i]; const o = i * 6;
      if (t.life <= 0) { tp[o] = tp[o + 3] = 0; tp[o + 1] = tp[o + 4] = -999; tp[o + 2] = tp[o + 5] = 0; continue; }
      t.life -= dt; t.vy -= 9.81 * dt; t.x += t.vx * dt; t.y += t.vy * dt; t.z += t.vz * dt;
      tp[o] = t.x; tp[o + 1] = t.y; tp[o + 2] = t.z; tp[o + 3] = t.x - t.vx * 0.028; tp[o + 4] = t.y - t.vy * 0.028; tp[o + 5] = t.z - t.vz * 0.028; }
    this.tracerGeo.attributes.position.needsUpdate = true;
    // arcs: jagged polylines, regenerated every frame for flicker
    const ap = this.arcGeo.attributes.position.array as Float32Array; ap.fill(0); let ao = 0;
    for (let i = this.arcs.length - 1; i >= 0; i--) { const a = this.arcs[i]; a.life -= rdt; if (a.life <= 0) { this.arcs.splice(i, 1); continue; }
      let px = a.a.x, py = a.a.y, pz = a.a.z;
      for (let k = 1; k <= 8 && ao < ap.length - 6; k++) { const t = k / 8; const j = k === 8 ? 0 : 1.4;
        const nx = a.a.x + (a.b.x - a.a.x) * t + rand(-j, j), ny = a.a.y + (a.b.y - a.a.y) * t + rand(-j, j), nz = a.a.z + (a.b.z - a.a.z) * t + rand(-j, j);
        ap.set([px, py, pz, nx, ny, nz], ao); ao += 6; px = nx; py = ny; pz = nz; } }
    this.arcGeo.attributes.position.needsUpdate = true;
    // rain
    if (this.rain.visible) { const cp = g.camera.position; const rp = this.rainPos; const fall = 70 * rdt;
      for (let i = 0; i < rp.length; i += 6) { rp[i + 1] -= fall; rp[i + 4] -= fall; if (rp[i + 1] < cp.y - 60 || rp[i + 1] < 0) { const x = cp.x + rand(-120, 120), y = cp.y + rand(30, 100), z = cp.z + rand(-120, 120); rp[i] = x; rp[i + 1] = y; rp[i + 2] = z; rp[i + 3] = x + 0.3; rp[i + 4] = y - 2.2; rp[i + 5] = z + 0.1; } }
      this.rain.geometry.attributes.position.needsUpdate = true; }
    // particle sims (use simulation dt so slow-mo affects them)
    const light = g.sky.ambientLevel;
    this.smoke.uniforms.uLight.value.setScalar(light);
    const fog = g.scene.fog as THREE.FogExp2; this.smoke.uniforms.uFogColor.value.copy(fog.color); this.smoke.uniforms.uFogDensity.value = fog.density; this.fire.uniforms.uFogDensity.value = fog.density * 0.5;
    this.smoke.update(dt, wx, wz); this.fire.update(dt, wx * 0.5, wz * 0.5);
    this.shake = Math.max(0, this.shake - rdt * 1.8); this.aberration = Math.max(0, this.aberration - rdt * 1.2);
  }
  private writeDebris(i: number) {
    const d = this.debris[i]; this.e.set(d.rx, d.ry, d.rz); this.q.setFromEuler(this.e);
    this.m.compose(this.v.set(d.x, d.y, d.z), this.q, this.s.setScalar(d.s)); this.debrisMesh.setMatrixAt(i, this.m);
  }
  setRain(on: boolean) { this.rain.visible = on; }
}
