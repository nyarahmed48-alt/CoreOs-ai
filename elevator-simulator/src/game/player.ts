import * as THREE from 'three';
import { BUILDING, TRAVEL } from '../config';
import type { Simulation } from '../sim/simulation';
import { PLAN, Rect } from '../world/building';
import { MROOM } from '../world/rooms';
import type { ViewState, World } from '../world/world';
import { SHEAVE_Y, Z } from '../world/elevator3d';

const FH = BUILDING.floorHeight, SX = BUILDING.shaftX, EYE = 1.62, PIT = -BUILDING.pitDepth;
export type View = 'walk' | 'car' | 'roof' | 'cutaway' | 'machine' | 'gen' | 'orbit' | 'rope';
export const VIEWS: { id: View; name: string }[] = [{ id: 'walk', name: 'First person' }, { id: 'car', name: 'Car interior' }, { id: 'roof', name: 'Car roof' }, { id: 'cutaway', name: 'Shaft cutaway' }, { id: 'machine', name: 'Machine room' }, { id: 'gen', name: 'Generator room' }, { id: 'orbit', name: 'Free orbit' }, { id: 'rope', name: 'Follow a rope' }];
export type Zone = { kind: 'floor'; f: number } | { kind: 'machine' } | { kind: 'power' } | { kind: 'pit'; car: number } | { kind: 'car'; car: number } | { kind: 'roof'; car: number };

/** The player's body and every camera. */
export class Player {
  zone: Zone = { kind: 'floor', f: 0 }; x = 0; z = 6; yaw = 0; pitch = 0; view: View = 'walk'; car = 0;
  move = { x: 0, y: 0 }; run = false; bob = 0; cutDepth = -0.42; sensitivity = 1; /** Set while a sandbox game uses the walking keys for something else. */ still = false;
  private orb = { yaw: 0.6, pitch: 0.35, dist: 60, target: new THREE.Vector3(0, 20, 4) }; private look = { yaw: 0, pitch: 0 }; private ropeT = 3; private lastS = 0; private cut = { dy: 0, dist: 13, dx: 0, follow: true }; private smooth = new THREE.Vector3(); private snap = true;
  onZone: () => void = () => {};
  constructor(private sim: Simulation, private world: World) {}

  setView(v: View) {
    if (v === this.view && v !== 'rope') return; const was = this.view; this.view = v; this.snap = true; this.look = { yaw: 0, pitch: -0.05 };
    if (v === 'orbit') this.orb = { yaw: 0.75, pitch: 0.28, dist: 62, target: new THREE.Vector3(0, 21, 3) }; if (v === 'machine') this.orb = { yaw: this.car ? -0.5 : 0.5, pitch: 0.13, dist: 3.5, target: new THREE.Vector3(SX[this.car], PLAN.machine + 1.05, -1.3) }; if (v === 'gen') this.orb = { yaw: 0.5, pitch: 0.3, dist: 6.4, target: new THREE.Vector3(-4.7, PLAN.base + 1.0, 4.6) }; if (v === 'cutaway') { this.cut = { dy: 0, dist: this.world.camera.aspect < 1 ? 14 : 9.5, dx: 0, follow: true }; } if (v === 'rope') this.ropeT = 3;
    if (v === 'car') this.look = { yaw: 0.55, pitch: -0.12 }; if (was === 'roof' || v === 'roof') this.onZone();
  }
  goto(z: Zone) {
    this.view = 'walk'; this.zone = z; this.pitch = -0.05; this.snap = true;
    if (z.kind === 'floor') { this.x = 0; this.z = 4.2; this.yaw = 0; } else if (z.kind === 'machine') { this.x = 0; this.z = 3.2; this.yaw = 0; this.x = -0.0; this.z = 2.95; } else if (z.kind === 'power') { this.x = -1.2; this.z = 8.4; this.yaw = 0.55; } else if (z.kind === 'pit') { this.x = SX[z.car]; this.z = -0.5; this.yaw = 0; this.car = z.car; } else { this.x = SX[z.car]; this.z = z.kind === 'car' ? -0.8 : -0.75; this.yaw = z.kind === 'car' ? Math.PI : 0; this.car = z.car; } this.onZone();
  }
  /** Which car carries the player's weight, or −1. */
  get riding() { return this.zone.kind === 'car' || this.zone.kind === 'roof' ? this.zone.car : -1; }
  get floorY() { const z = this.zone; return z.kind === 'floor' ? z.f * FH : z.kind === 'machine' ? PLAN.machine : z.kind === 'power' ? PLAN.base : z.kind === 'pit' ? PIT : this.world.elevators[z.car].carY + (z.kind === 'roof' ? 2.4 : 0); }
  placeName() { const z = this.zone; return z.kind === 'floor' ? (z.f === 0 ? 'Lobby' : `Floor ${z.f + 1}`) : z.kind === 'machine' ? 'Machine room' : z.kind === 'power' ? 'Generator room' : z.kind === 'pit' ? `Pit ${z.car + 1}` : z.kind === 'car' ? `Car ${z.car + 1}` : `Roof of car ${z.car + 1}`; }

  /** Turn the view the way the pointer moves: right looks right, down looks down. Orbiting cameras swing round their subject instead. */
  drag(px: number, py: number, pan = false) {
    const k = 0.0042 * this.sensitivity, orbit = !pan && (this.view === 'orbit' || this.view === 'machine' || this.view === 'gen'), dx = orbit ? px : -px, dy = orbit ? py : -py;
    if (this.view === 'walk') { this.yaw += dx * k; this.pitch = THREE.MathUtils.clamp(this.pitch + dy * k, -1.45, 1.45); }
    else if (this.view === 'car' || this.view === 'roof' || this.view === 'rope') { this.look.yaw += dx * k; this.look.pitch = THREE.MathUtils.clamp(this.look.pitch + dy * k, -1.4, 1.4); }
    else if (this.view === 'cutaway') { this.cut.dy += dy * 0.0016 * this.cut.dist; this.cut.dx = THREE.MathUtils.clamp(this.cut.dx - dx * 0.0016 * this.cut.dist, -9, 9); this.cut.follow = true; }
    else if (pan) { const r = new THREE.Vector3(Math.cos(this.orb.yaw), 0, -Math.sin(this.orb.yaw)); this.orb.target.addScaledVector(r, -dx * 0.0016 * this.orb.dist); this.orb.target.y += dy * 0.0016 * this.orb.dist; }
    else { this.orb.yaw -= dx * 0.005; this.orb.pitch = THREE.MathUtils.clamp(this.orb.pitch + dy * 0.004, -0.2, 1.45); }
  }
  zoom(f: number) { if (this.view === 'cutaway') this.cut.dist = THREE.MathUtils.clamp(this.cut.dist * f, 2.5, 60); else if (this.view === 'rope') this.ropeT += (f - 1) * 6; else this.orb.dist = THREE.MathUtils.clamp(this.orb.dist * f, this.view === 'orbit' ? 12 : 1.6, this.view === 'orbit' ? 160 : 9); }

  update(dt: number) {
    if (this.still) void 0; else if (this.view === 'walk') this.walk(dt); else if ((this.view === 'machine' || this.view === 'gen' || this.view === 'orbit') && (this.move.x || this.move.y)) { const s = this.orb.dist * dt * 0.7, c = Math.cos(this.orb.yaw), n = Math.sin(this.orb.yaw); this.orb.target.x += (this.move.x * c - this.move.y * n) * s; this.orb.target.z += (-this.move.x * n - this.move.y * c) * s; }
    else if (this.view === 'cutaway') { this.cut.dy += this.move.y * dt * this.cut.dist * 0.6; this.cut.dx += this.move.x * dt * this.cut.dist * 0.5; } else if (this.view === 'rope') this.ropeT += this.move.y * dt * 2.5;
    const lvl = this.zone, p = this.sim.cars; this.sim.playerCar = this.riding; for (const i of [0, 1]) { this.sim.playerInDoor[i] = this.view === 'walk' && Math.abs(this.x - SX[i]) < 0.62 && this.z > -0.42 && this.z < 0.42 && ((lvl.kind === 'floor' && p[i].floor === lvl.f) || (lvl.kind === 'car' && lvl.car === i)); }
  }

  private walk(dt: number) {
    const sp = (this.run ? 4.2 : 2.3) * dt, mx = this.move.x, my = this.move.y, len = Math.min(1, Math.hypot(mx, my)); if (len > 0.05) { this.bob += dt * (this.run ? 12 : 8.5); const s = Math.sin(this.yaw), c = Math.cos(this.yaw), n = Math.hypot(mx, my) || 1; const dx = ((mx * c - my * s) / n) * sp * len, dz = ((-mx * s - my * c) / n) * sp * len; this.step(dx, 0); this.step(0, dz); }
    // A car leaving with the player in the doorway is impossible: the light curtain holds the doors.
  }
  private step(dx: number, dz: number) {
    const nx = this.x + dx, nz = this.z + dz, z = this.zone, R = 0.24; const blocked = (rs: Rect[]) => rs.some((r) => nx > r[0] - R && nx < r[2] + R && nz > r[1] - R && nz < r[3] + R);
    if (z.kind === 'floor') {
      const i = SX.findIndex((c) => Math.abs(nx - c) < 0.36), car = i >= 0 ? this.sim.cars[i] : null, open = car && car.doors.pos > 0.7 && car.floor === z.f && Math.abs(car.levelError) < 0.25;
      const minZ = open ? -0.3 : 0.5; if (nz < minZ && nz < this.z) return void 0; if (nz < 0.5 && !open) return; if (this.z < 0.5 && Math.abs(nx - SX[i >= 0 ? i : 0]) > 0.34) return;
      if (nx < PLAN.x0 + R || nx > PLAN.x1 - R || nz > PLAN.z1 - R || blocked(this.world.building.solids[z.f])) return; this.x = nx; this.z = nz; if (this.z < -0.05 && open) { this.zone = { kind: 'car', car: i }; this.car = i; this.onZone(); }
    } else if (z.kind === 'car') {
      const c = this.sim.cars[z.car], lx = nx - SX[z.car], open = c.doors.pos > 0.7 && Math.abs(c.levelError) < 0.25; if (nz > -0.38 && (!open || Math.abs(lx) > 0.36)) { if (nz > this.z || Math.abs(lx) > 0.36) return; } if (Math.abs(lx) > 0.62 || nz < -1.62) return; this.x = nx; this.z = nz; if (nz > 0.1) { this.zone = { kind: 'floor', f: c.floor }; this.onZone(); }
    } else if (z.kind === 'roof') { if (Math.abs(nx - SX[z.car]) > 0.66 || nz < -1.62 || nz > -0.45) return; this.x = nx; this.z = nz; }
    else if (z.kind === 'pit') { if (Math.abs(nx - SX[z.car]) > 0.95 || nz < -2.5 || nz > -0.3) return; if (Math.hypot(nx - SX[z.car], nz - Z.car) < 0.34 || Math.hypot(nx - SX[z.car], nz - Z.cwt) < 0.34) return; this.x = nx; this.z = nz; }
    else { const m = z.kind === 'machine', b = m ? [MROOM.x0, MROOM.z0, MROOM.x1, MROOM.z1] : [-10, 0.45, 10, 11]; if (nx < b[0] + R + 0.1 || nx > b[2] - R - 0.1 || nz < b[1] + R || nz > b[3] - R || blocked(m ? this.world.machine.solids : this.world.power.solids)) return; this.x = nx; this.z = nz; }
  }

  /** Position the camera and describe the view to the renderer. */
  camera(dt: number, arrows: boolean, hour: number): ViewState {
    const cam = this.world.camera, W = this.world, e = W.elevators[this.car]; const st: ViewState = { mode: this.view, cutaway: false, cutDepth: this.cutDepth, target: new THREE.Vector3(), insideCar: -1, space: 'floor', arrows, hour }; let fov = 68; cam.rotation.order = 'YXZ';
    if (this.view === 'walk') {
      const z = this.zone, by = Math.sin(this.bob) * 0.018 * Math.min(1, Math.hypot(this.move.x, this.move.y)); let y = this.floorY + EYE + by; if (z.kind === 'roof') y = Math.min(y, PLAN.machine - 0.35); cam.position.set(this.x, y, this.z); cam.rotation.set(this.pitch, this.yaw, 0); st.space = z.kind === 'machine' ? 'machine' : z.kind === 'power' ? 'power' : z.kind === 'pit' || z.kind === 'roof' ? 'shaft' : 'floor'; st.insideCar = z.kind === 'car' ? z.car : -1; if (z.kind === 'roof') st.mode = 'roof';
    } else if (this.view === 'car') { cam.position.set(e.cx - 0.62, e.carY + 1.72, -1.62); cam.rotation.set(this.look.pitch, Math.PI + 0.42 + this.look.yaw - 0.55, 0); fov = 78; st.insideCar = this.car; }
    else if (this.view === 'roof') { cam.position.set(e.cx - 0.55, Math.min(PLAN.machine - 0.3, e.carY + 3.95), -0.32); cam.rotation.set(this.look.pitch - 0.5, this.look.yaw - 0.42, 0); fov = 76; st.space = 'shaft'; }
    else if (this.view === 'cutaway') { const y = THREE.MathUtils.clamp(e.carY + 1.2 + this.cut.dy, -3.5, 45), want = new THREE.Vector3(e.cx * 0.35 + this.cut.dx, y, this.cut.dist); if (this.snap) this.smooth.copy(want); this.smooth.x += (want.x - this.smooth.x) * Math.min(1, dt * 8); this.smooth.z += (want.z - this.smooth.z) * Math.min(1, dt * 8); this.smooth.y = want.y; cam.position.copy(this.smooth); cam.rotation.set(0, 0, 0); fov = 50; st.cutaway = true; st.space = 'shaft'; }
    else if (this.view === 'rope') this.ropeCam(dt, st);
    else { const o = this.orb, t = o.target; if (this.view === 'machine') { t.x = THREE.MathUtils.clamp(t.x, -5, 5); t.z = THREE.MathUtils.clamp(t.z, -2, 3); } cam.position.set(t.x + Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist, t.y + Math.sin(o.pitch) * o.dist, t.z + Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist); if (this.view === 'machine') { cam.position.x = THREE.MathUtils.clamp(cam.position.x, -5.9, 5.9); cam.position.z = Math.max(-2.5, cam.position.z); cam.position.y = Math.max(PLAN.machine + 0.3, cam.position.y); } if (this.view === 'gen') { cam.position.x = THREE.MathUtils.clamp(cam.position.x, -9.7, 9.7); cam.position.z = THREE.MathUtils.clamp(cam.position.z, 0.8, 14); cam.position.y = THREE.MathUtils.clamp(cam.position.y, PLAN.base + 0.4, PLAN.base + 3.4); } if (this.view === 'orbit') cam.position.y = Math.max(1.2, cam.position.y); cam.lookAt(t); st.target.copy(t); st.space = this.view === 'machine' ? 'machine' : this.view === 'gen' ? 'power' : 'outside'; fov = 52; }
    if (this.view !== 'machine' && this.view !== 'gen' && this.view !== 'orbit') st.target.copy(cam.position).setZ(this.view === 'cutaway' ? -1 : cam.position.z);
    if (cam.aspect < 1) fov = Math.min(92, fov * 1.22); if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); } this.snap = false; return st;
  }

  /** Ride a mark on the rope: up from the car, over the sheave and deflector, down to the counterweight. */
  private ropeCam(dt: number, st: ViewState) {
    const cam = this.world.camera, e = this.world.elevators[this.car], c = this.sim.cars[this.car], r = c.p.sheaveRadius, s = c.hoist.s; this.ropeT += THREE.MathUtils.clamp(s - this.lastS, -1, 1); this.lastS = s; const y1 = e.carY + 3.1, up = SHEAVE_Y - y1, arc = Math.PI * r, y2 = e.cwtY + 3.1, down = SHEAVE_Y - y2, tot = up + arc + down; if (Math.abs(this.move.y) < 0.01 && c.hoist.v === 0) void dt; this.ropeT = this.ropeT > tot - 0.2 ? 0.3 : this.ropeT < 0.2 ? tot - 0.3 : this.ropeT;
    const p = new THREE.Vector3(e.cx, 0, 0), t = this.ropeT; if (t < up) p.set(e.cx, y1 + t, Z.live1); else if (t < up + arc) { const a = (t - up) / r; p.set(e.cx, SHEAVE_Y + Math.sin(a) * r, Z.live1 - r + Math.cos(a) * r); } else p.set(e.cx, SHEAVE_Y - (t - up - arc), Z.live2);
    const back = t > up + arc; const off = new THREE.Vector3(Math.sin(this.look.yaw + (back ? 1.35 : 0.5)) * 0.85, 0.12 - this.look.pitch * 0.6, Math.cos(this.look.yaw + (back ? 1.35 : 0.5)) * 0.85); cam.position.copy(p).add(off); cam.position.x = THREE.MathUtils.clamp(cam.position.x, e.cx - 1.05, e.cx + 1.05); cam.position.z = THREE.MathUtils.clamp(cam.position.z, -2.55, p.y > PLAN.machine ? 3 : -0.1); cam.lookAt(p); st.space = p.y > PLAN.machine - 1 ? 'machine' : 'shaft'; st.target.copy(p); void TRAVEL;
  }
}
