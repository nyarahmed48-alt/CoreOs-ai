import * as THREE from 'three';
import { clamp, damp, yawToDir } from '../core/math';
import { PITCH } from '../config/constants';

export type CameraMode = 'broadcast' | 'tele' | 'dynamic' | 'pro' | 'freekick' | 'replay' | 'menu' | 'goalkeeper' | 'trophy';
export const GAMEPLAY_CAMERAS: CameraMode[] = ['broadcast', 'tele', 'dynamic', 'pro'];
export const CAMERA_LABEL: Record<CameraMode, string> = {
  broadcast: 'Broadcast', tele: 'Tele Broadcast', dynamic: 'Dynamic', pro: 'Pro (Player)', freekick: 'Free-Kick Aim',
  replay: 'Replay', menu: 'Menu', goalkeeper: 'Behind Goal', trophy: 'Trophy',
};

export interface CameraContext {
  ball: THREE.Vector3;
  ballVel: THREE.Vector3;
  player: { pos: THREE.Vector3; yaw: number; vel: THREE.Vector3 } | null;
  /** +1 if the human team attacks +x */
  attackDir: number;
}

/**
 * Multi-mode camera rig with critically damped follow. All gameplay modes read
 * `groundRight/groundForward` to map stick input to world directions.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  mode: CameraMode = 'menu';
  private pos = new THREE.Vector3(0, 30, 60);
  private look = new THREE.Vector3();
  private fov = 35;
  private shakeAmt = 0;
  private shakeT = 0;
  private menuT = 0;
  // Replay / trophy orbit.
  orbitYaw = 0.6;
  orbitPitch = 0.35;
  orbitDist = 14;
  readonly orbitTarget = new THREE.Vector3();
  // Free-kick
  readonly fkBall = new THREE.Vector3();
  readonly fkAim = new THREE.Vector3();
  readonly groundRight = new THREE.Vector3(1, 0, 0);
  readonly groundForward = new THREE.Vector3(0, 0, -1);
  private snapNext = true;

  constructor() {
    this.camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.3, 2500);
    this.camera.position.copy(this.pos);
  }

  setMode(mode: CameraMode, snap = true): void {
    this.mode = mode;
    if (snap) this.snapNext = true;
  }

  cycleGameplay(): CameraMode {
    const i = GAMEPLAY_CAMERAS.indexOf(this.mode);
    const next = GAMEPLAY_CAMERAS[(i + 1) % GAMEPLAY_CAMERAS.length] ?? 'broadcast';
    this.setMode(next, false);
    return next;
  }

  shake(amount: number): void {
    this.shakeAmt = Math.max(this.shakeAmt, amount);
  }

  orbit(dx: number, dy: number): void {
    this.orbitYaw -= dx * 0.006;
    this.orbitPitch = clamp(this.orbitPitch + dy * 0.004, 0.05, 1.35);
  }

  zoom(d: number): void {
    this.orbitDist = clamp(this.orbitDist * (1 + d * 0.08), 4, 45);
  }

  update(dt: number, ctx: CameraContext): void {
    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();
    let desiredFov = 35;
    let lambda = 3.5;
    const b = ctx.ball;
    const dir = ctx.attackDir;

    switch (this.mode) {
      case 'broadcast': {
        const x = clamp(b.x * 0.88, -44, 44);
        desiredPos.set(x, 19 + Math.abs(b.z - 20) * 0.04, 47 + Math.max(0, b.z) * 0.15);
        desiredLook.set(clamp(b.x * 0.96 + ctx.ballVel.x * 0.25, -50, 50), 0, clamp(b.z * 0.55 - 2, -22, 18));
        desiredFov = 31;
        break;
      }
      case 'tele': {
        desiredPos.set(clamp(b.x * 0.7, -36, 36), 33, 78);
        desiredLook.set(clamp(b.x * 0.92, -50, 50), 0, clamp(b.z * 0.45, -20, 16));
        desiredFov = 23;
        break;
      }
      case 'dynamic': {
        const zOff = clamp(b.z * 0.45, -18, 18);
        desiredPos.set(b.x - dir * 17, 9.5, b.z * 0.7 + 12 + zOff * 0.2);
        desiredLook.set(b.x + dir * 9, 0.5, b.z * 0.85);
        desiredFov = 50;
        lambda = 3;
        break;
      }
      case 'pro': {
        const p = ctx.player;
        if (p) {
          const fwd = yawToDir(p.yaw);
          // keep camera behind the attacking direction blended with facing for stability
          const blend = new THREE.Vector3(dir, 0, 0).multiplyScalar(0.55).add(fwd.multiplyScalar(0.45)).normalize();
          desiredPos.copy(p.pos).addScaledVector(blend, -6.2).setY(2.9);
          desiredLook.copy(p.pos).addScaledVector(blend, 7).setY(1.0);
        } else {
          desiredPos.set(b.x - dir * 8, 3, b.z);
          desiredLook.copy(b);
        }
        desiredFov = 62;
        lambda = 5;
        break;
      }
      case 'freekick': {
        const toGoal = this.fkAim.clone().sub(this.fkBall).setY(0).normalize();
        desiredPos.copy(this.fkBall).addScaledVector(toGoal, -5.2).setY(2.1);
        desiredLook.copy(this.fkAim).setY(1.4);
        desiredFov = 48;
        lambda = 6;
        break;
      }
      case 'goalkeeper': {
        const gx = dir * PITCH.halfL;
        desiredPos.set(gx + dir * 9, 4.2, b.z * 0.2);
        desiredLook.set(b.x, 1, b.z);
        desiredFov = 55;
        lambda = 4;
        break;
      }
      case 'replay':
      case 'trophy': {
        if (this.mode === 'trophy') this.orbitYaw += dt * 0.25;
        const t = this.orbitTarget;
        desiredPos.set(
          t.x + Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist,
          t.y + Math.sin(this.orbitPitch) * this.orbitDist + 0.5,
          t.z + Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist,
        );
        desiredLook.copy(t);
        desiredFov = 42;
        lambda = 7;
        break;
      }
      case 'menu': {
        this.menuT += dt * 0.05;
        const r = 62;
        desiredPos.set(Math.sin(this.menuT) * r, 16 + Math.sin(this.menuT * 1.7) * 4, Math.cos(this.menuT) * r * 0.75);
        desiredLook.set(0, 2, 0);
        desiredFov = 38;
        lambda = 2;
        break;
      }
    }

    if (this.snapNext) {
      this.pos.copy(desiredPos);
      this.look.copy(desiredLook);
      this.fov = desiredFov;
      this.snapNext = false;
    } else {
      this.pos.x = damp(this.pos.x, desiredPos.x, lambda, dt);
      this.pos.y = damp(this.pos.y, desiredPos.y, lambda, dt);
      this.pos.z = damp(this.pos.z, desiredPos.z, lambda, dt);
      this.look.x = damp(this.look.x, desiredLook.x, lambda * 1.3, dt);
      this.look.y = damp(this.look.y, desiredLook.y, lambda * 1.3, dt);
      this.look.z = damp(this.look.z, desiredLook.z, lambda * 1.3, dt);
      this.fov = damp(this.fov, desiredFov, 3, dt);
    }

    this.camera.position.copy(this.pos);
    if (this.shakeAmt > 0.001) {
      this.shakeT += dt * 40;
      this.camera.position.x += Math.sin(this.shakeT * 1.3) * this.shakeAmt;
      this.camera.position.y += Math.sin(this.shakeT * 1.7) * this.shakeAmt;
      this.shakeAmt *= Math.exp(-dt * 6);
    }
    this.camera.lookAt(this.look);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }

    // Ground-plane basis for camera-relative controls.
    const fwd = new THREE.Vector3().subVectors(this.look, this.camera.position).setY(0);
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();
    this.groundForward.copy(fwd);
    this.groundRight.set(-fwd.z, 0, fwd.x);
  }

  /** Map stick input (x right, y up) to a world XZ direction (magnitude preserved). */
  stickToWorld(x: number, y: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(0, 0, 0).addScaledVector(this.groundRight, x).addScaledVector(this.groundForward, y);
  }
}
