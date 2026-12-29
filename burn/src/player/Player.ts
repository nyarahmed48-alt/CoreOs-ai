import * as THREE from 'three/webgpu';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Input } from './Input';
import { heightAt, WATER_Y } from '../world/World';

/** The player collides with the world but not with thrown matches. */
const LAYER = (0x0004 << 16) | 0x0001;

/** First-person walker on a Rapier character controller. */
export class Player {
  readonly pos = new THREE.Vector3(); yaw = 0; pitch = 0; private vy = 0; private bob = 0; private vel = new THREE.Vector2(); private body: RAPIER.RigidBody; private col: RAPIER.Collider; private ctl: RAPIER.KinematicCharacterController; private grounded = true; private eye = 1.66;
  constructor(readonly world: RAPIER.World) {
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()); this.col = world.createCollider(RAPIER.ColliderDesc.capsule(0.6, 0.28), this.body); this.col.setCollisionGroups(LAYER); this.ctl = world.createCharacterController(0.02); this.ctl.enableAutostep(0.28, 0.15, true); this.ctl.enableSnapToGround(0.25); this.ctl.setMaxSlopeClimbAngle(0.95);
  }
  place(x: number, z: number, yaw: number, pitch = -0.1) { this.pos.set(x, heightAt(x, z), z); this.yaw = yaw; this.pitch = pitch; this.body.setTranslation({ x, y: this.pos.y + 0.9, z }, true); this.vy = 0; this.world.step(); }
  update(dt: number, inp: Input, cam: THREE.PerspectiveCamera) {
    const l = inp.take(); this.yaw -= l.x * 0.0021; this.pitch = THREE.MathUtils.clamp(this.pitch - l.y * 0.0021, -1.45, 1.45);
    const sp = inp.sprint ? 5.2 : 2.7, m = inp.move, L = Math.max(1, Math.hypot(m.x, m.y)), s = Math.sin(this.yaw), c = Math.cos(this.yaw), tx = (m.x * c + m.y * s) / L * sp, tz = (-m.x * s + m.y * c) / L * sp, k = 1 - Math.exp(-dt * (this.grounded ? 11 : 2)); this.vel.x += (tx - this.vel.x) * k; this.vel.y += (tz - this.vel.y) * k;
    if (this.grounded && inp.jump) { this.vy = 4.3; this.grounded = false; } this.vy -= 12.5 * dt;
    this.ctl.computeColliderMovement(this.col, { x: this.vel.x * dt, y: this.vy * dt, z: this.vel.y * dt }, undefined, LAYER); const mv = this.ctl.computedMovement(), t = this.body.translation(); let nx = t.x + mv.x, nz = t.z + mv.z; this.grounded = this.ctl.computedGrounded(); if (this.grounded && this.vy < 0) this.vy = 0;
    // wade in a little, never swim off
    if (heightAt(nx, nz) < WATER_Y - 0.45) { nx = t.x; nz = t.z; } const R = Math.hypot(nx, nz); if (R > 62) { nx *= 62 / R; nz *= 62 / R; }
    const y = Math.max(t.y + mv.y, heightAt(nx, nz) + 0.88); this.body.setNextKinematicTranslation({ x: nx, y, z: nz }); this.world.timestep = Math.max(1e-3, dt); this.world.step();
    this.pos.set(nx, y - 0.88, nz); const v = this.vel.length(); this.bob += dt * v * 1.75; const a = Math.min(1, v / 2.7) * (this.grounded ? 1 : 0);
    cam.position.set(nx + Math.cos(this.bob) * 0.014 * a * c, y - 0.88 + this.eye + Math.abs(Math.sin(this.bob)) * 0.034 * a, nz - Math.cos(this.bob) * 0.014 * a * s); cam.rotation.set(this.pitch, this.yaw, Math.cos(this.bob) * 0.0022 * a, 'YXZ');
  }
}
