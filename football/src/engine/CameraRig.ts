import * as THREE from 'three';
import { clamp, damp, smoothstep, yawToDir } from '../core/math';

const _lead = new THREE.Vector3();

/** Critically damped spring (Game Programming Gems 4 smoothDamp). */
function smoothDamp(cur: number, target: number, vel: number, time: number, dt: number): { v: number; vel: number } {
  const omega = 2 / Math.max(0.0001, time);
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (vel + omega * change) * dt;
  const nv = (vel - omega * temp) * exp;
  return { v: target + (change + temp) * exp, vel: nv };
}

function smoothDampVec(cur: THREE.Vector3, target: THREE.Vector3, vel: THREE.Vector3, time: number, dt: number): void {
  const rx = smoothDamp(cur.x, target.x, vel.x, time, dt);
  const ry = smoothDamp(cur.y, target.y, vel.y, time, dt);
  const rz = smoothDamp(cur.z, target.z, vel.z, time, dt);
  cur.set(rx.v, ry.v, rz.v);
  vel.set(rx.vel, ry.vel, rz.vel);
}
import { PITCH } from '../config/constants';

export type CameraMode = 'broadcast' | 'wide' | 'tele' | 'dynamic' | 'pro' | 'freekick' | 'replay' | 'menu' | 'goalkeeper' | 'trophy';
export const GAMEPLAY_CAMERAS: CameraMode[] = ['broadcast', 'wide', 'tele', 'dynamic', 'pro'];
export const CAMERA_LABEL: Record<CameraMode, string> = {
  broadcast: 'Broadcast', wide: 'Wide (Co-op)', tele: 'Tele Broadcast', dynamic: 'Dynamic', pro: 'Pro (Player)', freekick: 'Free-Kick Aim',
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
  private readonly posVel = new THREE.Vector3();
  private readonly lookVel = new THREE.Vector3();
  private fovVel = 0;
  private readonly lead = new THREE.Vector3();
  private readonly lastCtxBall = new THREE.Vector3();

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

    // smoothed look-ahead: frame where the ball is going, not where it was
    const leadTarget = _lead.copy(ctx.ballVel).setY(0).multiplyScalar(0.55);
    if (leadTarget.length() > 9) leadTarget.setLength(9);
    this.lead.x = damp(this.lead.x, leadTarget.x, 2.2, dt);
    this.lead.z = damp(this.lead.z, leadTarget.z, 2.2, dt);
    const fx = b.x + this.lead.x, fz = b.z + this.lead.z;
    // drama: tighten near either box, widen for long fast balls
    const nearGoal = smoothstep(32, 12, PITCH.halfL - Math.abs(fx));
    const fast = smoothstep(14, 26, ctx.ballVel.length());
    this.lastCtxBall.copy(b);

    switch (this.mode) {
      case 'broadcast': {
        const towardGoal = Math.sign(fx || 1) * nearGoal * 7;
        const x = clamp(fx * 0.86 + towardGoal * 0.6, -44, 44);
        desiredPos.set(x, 18.5 - nearGoal * 3 + fast * 3 + Math.max(0, -fz) * 0.06, 46 - nearGoal * 6 + fast * 4 + Math.max(0, fz) * 0.18);
        desiredLook.set(clamp(fx + towardGoal, -50, 50), 0.4, clamp(fz * 0.6 - 2, -22, 20));
        desiredFov = 31 - nearGoal * 4 + fast * 5;
        lambda = 4;
        break;
      }
      case 'wide': {
        const x = clamp(fx * 0.75, -38, 38);
        desiredPos.set(x, 34, 58);
        desiredLook.set(clamp(fx * 0.92, -48, 48), 0, clamp(fz * 0.45, -18, 14));
        desiredFov = 38 + fast * 3;
        lambda = 3;
        break;
      }
      case 'tele': {
        desiredPos.set(clamp(fx * 0.7, -36, 36), 33, 78);
        desiredLook.set(clamp(fx * 0.92, -50, 50), 0, clamp(fz * 0.45, -20, 16));
        desiredFov = 23 - nearGoal * 2 + fast * 3;
        break;
      }
      case 'dynamic': {
        const zOff = clamp(fz * 0.45, -18, 18);
        desiredPos.set(fx - dir * (17 - nearGoal * 4), 9.5 - nearGoal * 1.5, fz * 0.7 + 12 + zOff * 0.2);
        desiredLook.set(fx + dir * 9, 0.5, fz * 0.85);
        desiredFov = 50 + fast * 6;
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
      this.posVel.set(0, 0, 0);
      this.lookVel.set(0, 0, 0);
      this.fovVel = 0;
      this.snapNext = false;
    } else {
      // critically damped springs: smooth starts and stops, no overshoot
      const springMode = this.mode !== 'replay' && this.mode !== 'trophy' && this.mode !== 'menu';
      if (springMode) {
        const t = 1.6 / lambda;
        smoothDampVec(this.pos, desiredPos, this.posVel, t, dt);
        smoothDampVec(this.look, desiredLook, this.lookVel, t * 0.7, dt);
        const r = smoothDamp(this.fov, desiredFov, this.fovVel, 0.6, dt);
        this.fov = r.v;
        this.fovVel = r.vel;
      } else {
        this.pos.x = damp(this.pos.x, desiredPos.x, lambda, dt);
        this.pos.y = damp(this.pos.y, desiredPos.y, lambda, dt);
        this.pos.z = damp(this.pos.z, desiredPos.z, lambda, dt);
        this.look.x = damp(this.look.x, desiredLook.x, lambda * 1.3, dt);
        this.look.y = damp(this.look.y, desiredLook.y, lambda * 1.3, dt);
        this.look.z = damp(this.look.z, desiredLook.z, lambda * 1.3, dt);
        this.fov = damp(this.fov, desiredFov, 3, dt);
      }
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
