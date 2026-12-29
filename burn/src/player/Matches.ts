import * as THREE from 'three/webgpu';
import RAPIER from '@dimforge/rapier3d-compat';
import { MatchModel, matchbox, STICK } from './matchModel';
import { pinchHand, boxHand, gloveMaterial } from './hands';
import { WATER_Y, heightAt } from '../world/World';

const ease = (a: number, b: number, t: number) => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k); };
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), Q = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
type State = 'ready' | 'strike' | 'lit' | 'throw' | 'next';
interface Flying { m: MatchModel; body: RAPIER.RigidBody; age: number; life: number; used: boolean; out: boolean; landed: boolean; v: THREE.Vector3 }

export interface MatchHooks {
  spark(p: THREE.Vector3, n: number): void; strike(): void; toss(): void; land(v: number): void; hiss(): void;
  /** a lit match is touching something here */ heat(p: THREE.Vector3, dt: number): void; scorch(p: THREE.Vector3): void; /** inside needles that would hold it */ snag(p: THREE.Vector3): boolean;
}

const HOLD = 15, GROUND = 9, SIT = 0.012, STRIKE = 0.62;
/** Collision layers: matches never bump into the player. */
export const MATCH_GROUPS = (0x0002 << 16) | 0x0001;

/** Strike a match on the box, hold it to things, or throw it. */
export class Matches {
  readonly view = new THREE.Group(); readonly world = new THREE.Group(); readonly light = new THREE.PointLight(0xffb070, 0, 7, 2);
  state: State = 'ready'; private t = 0; private clock = 0; private box = new THREE.Group(); private hand = new THREE.Group(); private held: MatchModel; private pool: Flying[] = []; private show = 0; private reach = 0; private auto: THREE.Vector3 | null = null; private aim: THREE.Vector3 | null = null; private thrown = false; private lightAt = V(0, 0, 0);
  /** direction of the stick in hand space */ private dir = V(-0.34, 0.88, -0.33).normalize();
  private poseB = { p: V(0, 0, 0), q: new THREE.Quaternion() }; private poseH = { p: V(0, 0, 0), q: new THREE.Quaternion() };

  constructor(phys: RAPIER.World, private hooks: MatchHooks, noise: THREE.Data3DTexture, lut: THREE.DataTexture) {
    const glove = gloveMaterial(noise), add = (g: THREE.Group, geo: THREE.BufferGeometry) => { const m = new THREE.Mesh(geo, glove); m.frustumCulled = false; g.add(m); };
    add(this.hand, pinchHand()); add(this.box, boxHand()); this.box.add(matchbox()); this.held = new MatchModel(noise, lut); this.held.stick.quaternion.setFromUnitVectors(V(0, 1, 0), this.dir); this.held.stick.position.copy(this.dir).multiplyScalar(-SIT); this.hand.add(this.held.stick);
    this.view.add(this.box, this.hand); this.world.add(this.held.flame, this.light); this.view.visible = false;
    for (let i = 0; i < 8; i++) {
      const m = new MatchModel(noise, lut), body = phys.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setLinearDamping(0.25).setAngularDamping(1.2)); phys.createCollider(RAPIER.ColliderDesc.cuboid(0.005, STICK / 2, 0.005).setDensity(400).setFriction(1.1).setRestitution(0.16).setCollisionGroups(MATCH_GROUPS), body); body.setEnabled(false);
      m.stick.visible = false; m.stick.castShadow = true; this.world.add(m.stick, m.flame); this.pool.push({ m, body, age: 0, life: GROUND, used: false, out: false, landed: false, v: V(0, 0, 0) });
    }
  }

  get lit() { return this.state === 'lit'; }
  get busy() { return this.state !== 'ready'; }
  private go(s: State) { this.state = s; this.t = 0; }
  strike() { if (this.state !== 'ready') return; this.thrown = false; this.go('strike'); }
  /** Strike and, once it has caught, throw it at a point. */
  strikeAndThrow(at: THREE.Vector3) { if (this.state === 'lit') this.throwAt(at); else if (this.state === 'ready') { this.auto = at.clone(); this.strike(); } }
  throwAt(at: THREE.Vector3) { if (this.state !== 'lit') return; this.aim = at.clone(); this.thrown = false; this.go('throw'); this.hooks.toss(); }
  hide() { this.go('ready'); this.auto = null; this.held.reset(); }
  clear() { this.hide(); for (const f of this.pool) { f.used = false; f.body.setEnabled(false); f.m.reset(); f.m.stick.visible = f.m.flame.visible = false; } }
  /** Water puts out thrown matches too. */
  douse(p: THREE.Vector3, r: number) { for (const f of this.pool) if (f.used && !f.out && f.m.tip.distanceTo(p) < r) { f.out = true; this.hooks.hiss(); } }

  private release(cam: THREE.PerspectiveCamera) {
    const f = this.pool.find((x) => !x.used) ?? this.pool.reduce((a, b) => (b.age > a.age ? b : a)), h = this.held.stick; h.updateWorldMatrix(true, false);
    const q = h.getWorldQuaternion(new THREE.Quaternion()), mid = V(0, STICK / 2, 0).applyMatrix4(h.matrixWorld), d = this.aim!.clone().sub(mid), T = Math.min(1.5, Math.max(0.2, d.length() / 7.2));
    const v = V(d.x / T, d.y / T + 0.5 * 9.81 * T, d.z / T).multiplyScalar(1 + 0.12 * T), side = V(1, 0, 0).applyQuaternion(cam.quaternion);
    f.body.setEnabled(true); f.body.setGravityScale(1, true); f.body.setTranslation(mid, true); f.body.setRotation(q, true); f.body.setLinvel(v, true); f.body.setAngvel(side.multiplyScalar(-6.283 * 0.9 / T), true); f.used = true; f.out = false; f.landed = false; f.age = 0; f.v.copy(v); f.life = GROUND; f.m.reset(); f.m.copyFrom(this.held); f.m.stick.visible = true; this.held.reset();
  }

  /** `reach` extends the arm to hold the flame to something. */
  update(dt: number, simDt: number, cam: THREE.PerspectiveCamera, o: { visible: boolean; reach: boolean; wind: THREE.Vector3; gain: number; amb: THREE.Color; light: number }) {
    this.t += dt; this.clock += dt; const t = this.t, c = this.clock;
    if (this.state === 'strike') {
      if (!this.thrown && t > 0.27) { this.thrown = true; this.hooks.strike(); }
      if (t > 0.3 && t < 0.52 && Math.random() < dt * 34) this.hooks.spark(this.held.tip, 0.5);
      if (t >= 0.49 && this.held.burnt === 0) { this.held.burnt = 0.03; this.held.flare = 1; this.held.lit = 0.35; this.hooks.spark(this.held.tip, 2.5); }
      if (t >= STRIKE + 0.42) this.go('lit');
    } else if (this.state === 'lit') { if (this.auto && t > 0.25) { const a = this.auto; this.auto = null; this.throwAt(a); } else if (this.held.burnt >= 1) { this.thrown = true; this.go('next'); } }
    else if (this.state === 'throw') { if (!this.thrown && t > 0.2) { this.thrown = true; this.release(cam); } if (t > 0.5) this.go('next'); }
    else if (this.state === 'next' && t > 0.42) { this.held.reset(); this.go('ready'); }
    const burning = this.held.burnt > 0 && this.held.burnt < 1 && this.state !== 'next'; if (burning) this.held.burnt = Math.min(1, this.held.burnt + simDt / HOLD);
    this.pose(dt, cam, o.visible || this.state !== 'ready', o.reach, c); this.view.updateWorldMatrix(true, true);
    this.held.stick.visible = !(this.state === 'throw' && this.thrown) && this.state !== 'next'; this.held.update(dt, burning, o.wind, o.gain, o.amb); if (!this.view.visible) this.held.flame.visible = false;

    let best = burning ? this.held : null as MatchModel | null;
    for (const f of this.pool) {
      if (!f.used) continue; f.age += simDt; const p = f.body.translation(), r = f.body.rotation(), v = f.body.linvel(), sp = Math.hypot(v.x, v.y, v.z);
      f.m.stick.quaternion.set(r.x, r.y, r.z, r.w); f.m.stick.position.set(0, -STICK / 2, 0).applyQuaternion(f.m.stick.quaternion).add(p as any); const g = heightAt(p.x, p.z);
      // a match weighs nothing: the first knock takes most of its speed
      if (Math.hypot(v.x - f.v.x, v.y - f.v.y, v.z - f.v.z) > 1.3) { f.body.setLinvel({ x: v.x * 0.22, y: v.y * 0.22, z: v.z * 0.22 }, true); f.body.setAngvel({ x: 0, y: 3, z: 0 }, true); v.x *= 0.22; v.y *= 0.22; v.z *= 0.22; } f.v.set(v.x, v.y, v.z);
      // branches catch about one match in two on the way through
      if (!f.landed && f.age > 0.15 && Math.random() < simDt * 7 && this.hooks.snag(p as THREE.Vector3)) { f.landed = true; f.body.setLinvel({ x: 0, y: 0, z: 0 }, true); f.body.setGravityScale(0, true); f.body.setAngvel({ x: 0, y: 0, z: 0 }, true); this.hooks.land(0.4); }
      if (!f.landed && f.age > 0.05 && sp < 2.4 && f.age > 0.18) { f.landed = true; this.hooks.land(sp); if (!f.out) this.hooks.spark(f.m.tip, 0.8); }
      if (f.landed) f.m.stick.position.y -= 0.0035;
      if (p.y < WATER_Y + 0.01 && g < WATER_Y) { if (!f.out) { f.out = true; this.hooks.hiss(); } if (p.y < WATER_Y - 0.4) { f.used = false; f.body.setEnabled(false); f.m.stick.visible = f.m.flame.visible = false; continue; } }
      if (!f.out) { f.m.burnt = Math.min(1, Math.max(0.03, f.m.burnt + simDt / f.life * 0.9)); if (f.m.burnt >= 1) f.out = true; if (f.landed) { this.hooks.heat(f.m.tip, simDt); if (f.m.tip.y - g < 0.05) this.hooks.scorch(f.m.tip); } if (!best || (best === f.m)) best = f.m; }
      f.m.update(Math.max(simDt, 1e-4), !f.out, o.wind, o.gain, o.amb);
    }
    // one light serves whichever match matters: the one in the hand, else the last thrown
    if (best) { this.lightAt.copy(best.tip); if (best === this.held) this.lightAt.add(V(-0.02, 0.1, -0.07).applyQuaternion(cam.quaternion)); else this.lightAt.y += 0.07; } this.light.position.copy(this.lightAt);
    const flick = 0.86 + 0.14 * Math.sin(c * 17 + Math.sin(c * 7.3) * 2.4), want = best ? (0.24 * best.lit + best.flare * 0.5) * flick * o.light : 0; this.light.intensity += (want - this.light.intensity) * Math.min(1, dt * 22);
  }

  /** Keyframed hands, in camera space, fitted to the field of view so they sit right on any screen. */
  private pose(dt: number, cam: THREE.PerspectiveCamera, visible: boolean, reach: boolean, c: number) {
    this.show += ((visible ? 1 : 0) - this.show) * Math.min(1, dt * 8); this.view.visible = this.show > 0.02; this.reach += ((reach ? 1 : 0) - this.reach) * Math.min(1, dt * 7);
    const th = Math.tan(cam.fov * Math.PI / 360), fit = 0.577 / th, sx = Math.min(1, th * cam.aspect * fit / 0.92), t = this.t, s = this.state, drop = (1 - this.show) * -0.24;
    const boxRest = V(-0.125 * sx, -0.158, -0.29), boxUp = V(-0.05 * sx, -0.066, -0.285), boxAway = V(-0.19 * sx, -0.34, -0.25), rest = V(0.12 * sx, -0.158, -0.3), hold = V(0.098 * sx, -0.088, -0.3), away = V(0.17 * sx, -0.34, -0.22), qRest = Q(0.12, 0.1, 0.42), qHold = Q(0, 0, 0), qb = Q(-0.12, 0.3, 0.1);
    const B = this.poseB, H = this.poseH; B.q.copy(qb); B.p.copy(boxRest); H.p.copy(rest); H.q.copy(qRest);
    if (s === 'strike') {
      const up = ease(0, 0.25, t), leave = ease(STRIKE - 0.02, STRIKE + 0.38, t); B.p.lerp(boxUp, up).lerp(boxAway, ease(STRIKE, STRIKE + 0.45, t)); B.q.slerp(Q(0.32, 0.12, 0.06), up);
      const sweep = ease(0.29, 0.5, t), qs = Q(0.1, 0.12, 1.22), head = V(-0.031 + 0.072 * sweep, 0.0245, 0.002).applyQuaternion(B.q).add(V(0, 0, 0).copy(boxRest).lerp(boxUp, up)); head.y += 0.03 * (1 - ease(0.14, 0.27, t));
      const strikeP = head.sub(this.dir.clone().multiplyScalar(STICK - SIT + 0.0022).applyQuaternion(qs)); H.p.lerp(strikeP, up).lerp(hold, leave); H.p.y += Math.sin(leave * Math.PI) * 0.018; H.q.slerp(qs, up).slerp(qHold, leave);
    } else if (s === 'lit') { B.p.copy(boxAway); H.p.copy(hold); H.q.copy(qHold); }
    else if (s === 'throw') { B.p.copy(boxAway); const back = ease(0, 0.12, t), fwd = ease(0.12, 0.25, t), end = ease(0.27, 0.5, t); H.p.copy(hold).add(V(0.035 * back, 0.05 * back, 0.085 * back)).lerp(V(0.03 * sx, -0.02, -0.42), fwd).lerp(away, end); H.q.copy(qHold).slerp(Q(0.62, 0, -0.18), back).slerp(Q(-0.85, 0.1, 0.12), fwd); }
    else if (s === 'next') { const k = ease(0, 0.42, t); B.p.copy(boxAway).lerp(boxRest, k); H.p.copy(away).lerp(rest, k); if (!this.pool.some((f) => f.used && f.age < 1)) H.p.copy(hold).lerp(away, ease(0, 0.2, t)).lerp(rest, ease(0.2, 0.42, t)); }
    if (this.reach > 0.001 && s === 'lit') { H.p.lerp(V(0.03 * sx, -0.058, -0.42), this.reach); H.q.slerp(Q(-0.42, 0.12, 0.1), this.reach); }
    const br = Math.sin(c * 1.15) * 0.0013; H.p.y += drop + br + Math.sin(c * 2.3) * 0.0005; H.p.x += Math.sin(c * 0.8) * 0.0009; B.p.y += drop + Math.sin(c * 1.1 + 0.6) * 0.0012;
    this.view.position.z = -(fit - 1) * 0.29; this.box.position.copy(B.p); this.box.quaternion.copy(B.q); this.hand.position.copy(H.p); this.hand.quaternion.copy(H.q);
  }
}
