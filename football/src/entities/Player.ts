import * as THREE from 'three';
import { PLAYER, type TurfParams } from '../config/constants';
import { clamp, damp, dirToYaw, lerp, stepAngle, wrapAngle, yawToDir } from '../core/math';
import type { KickKind, TeamSide } from '../core/Events';
import type { Role } from '../ai/Formations';
import type { PlayerProfile, PlayerStats } from './TeamsData';
import { PlayerRig, type PoseMode } from './PlayerRig';
import { shirtTextures, type KitColors } from './Kits';
import type { ActiveSkill } from './SkillMoves';

export type PlayerAction =
  | 'move' | 'kick' | 'tackle' | 'slide' | 'header' | 'skill' | 'stumble' | 'fallen'
  | 'dive' | 'smother' | 'gkHold' | 'throw' | 'celebrate' | 'kneeSlide' | 'wallJump' | 'sentOff';

export type ContactPart = 'laces' | 'inside' | 'outside' | 'chip' | 'volley' | 'head' | 'hands';

export interface KickPlan {
  kind: KickKind;
  v: THREE.Vector3;
  w: THREE.Vector3;
  /** seconds until boot meets ball */
  windup: number;
  contact: ContactPart;
  foot: 1 | -1;
  isShot: boolean;
  xG: number;
  loft: number;
  receiver: Player | null;
  /** allow contact even if ball is a little out of reach (set pieces) */
  assisted: boolean;
}

const _v = new THREE.Vector3();
const _d = new THREE.Vector3();

let NEXT_ID = 1;

/**
 * Footballer entity: stats, momentum-based movement, action state machine and
 * the articulated rig. Decisions come from AI or human controllers which only
 * write intents (`moveDir`, `sprint`, `jockey`, …) or start actions.
 */
export class Player {
  readonly id = NEXT_ID++;
  readonly rig: PlayerRig;
  readonly stats: PlayerStats;
  readonly role: Role;
  readonly isGK: boolean;
  readonly name: string;
  readonly number: number;

  readonly pos = new THREE.Vector3();
  readonly prevPos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = 0;
  prevYaw = 0;
  private yawRate = 0;

  stamina = 1;
  balance = 1;
  action: PlayerAction = 'move';
  actionTime = 0;
  actionDuration = 0;
  kickPlan: KickPlan | null = null;
  kickDone = false;
  skill: ActiveSkill | null = null;
  skillCooldown = 0;

  // intents
  readonly moveDir = new THREE.Vector3();
  sprint = false;
  jockey = false;
  faceTarget: THREE.Vector3 | null = null;
  human = false;
  /** 0 off, 1 assisted, 2 locked (only used while human-controlled) */
  dribbleAssist: 0 | 1 | 2 = 0;
  /** AI is allowed to drive this player */
  aiEnabled = true;

  controlCooldown = 0;
  touchTimer = 0;
  offBalance = 0;
  readonly feintDir = new THREE.Vector3();
  nutmegImmune = 0;
  ignoreBallTime = 0;
  yellow = 0;
  sentOff = false;
  active = true;

  // dive / slide
  readonly actionVel = new THREE.Vector3();
  side: 1 | -1 = 1;
  jump = 0;
  jumpVel = 0;

  // animation params
  phase = Math.random() * 6;
  private leanRoll = 0;
  private pitch = 0;
  readonly footTarget = new THREE.Vector3();
  footWeight = 0;
  hasFootTarget = false;
  readonly handTarget = new THREE.Vector3();
  hasHandTarget = false;
  bodyYaw = 0;
  loft = 0;

  // AI bookkeeping
  readonly anchor = new THREE.Vector3();
  readonly aiTarget = new THREE.Vector3();
  nextDecision = 0;
  slotIndex = 0;
  slotLabel = '';
  wideRole = false;
  runner = false;

  constructor(
    readonly team: TeamSide,
    readonly profile: PlayerProfile,
    kit: KitColors,
    teamShort: string,
    statBoost = 0,
  ) {
    this.role = profile.role;
    this.isGK = profile.role === 'GK';
    this.name = profile.name;
    this.number = profile.number;
    const s = profile.stats;
    const b = (v: number): number => clamp(v + statBoost, 20, 99);
    this.stats = {
      ...s,
      pace: b(s.pace), dribbling: b(s.dribbling), ballControl: b(s.ballControl), shotPower: b(s.shotPower),
      curve: b(s.curve), passing: b(s.passing), defending: b(s.defending), physical: b(s.physical), stamina: b(s.stamina),
      diving: b(s.diving), handling: b(s.handling), reflexes: b(s.reflexes), positioning: b(s.positioning),
    };
    const tex = shirtTextures(kit, profile.number, profile.name.split(' ').pop() ?? profile.name, teamShort);
    this.rig = new PlayerRig({
      kit, shirtFront: tex.front, shirtBack: tex.back, skin: profile.skin, hair: profile.hair,
      hairColor: profile.hairColor, boots: profile.boots, height: profile.height,
      gloves: this.isGK ? '#f2f2f2' : null,
    });
  }

  get speed(): number {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  forward(out = new THREE.Vector3()): THREE.Vector3 {
    return yawToDir(this.yaw, out);
  }

  right(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
  }

  /** Point in front of the feet where a controlled ball sits. */
  controlPoint(out = new THREE.Vector3(), dist = 0.42): THREE.Vector3 {
    return this.forward(out).multiplyScalar(dist).add(this.pos).setY(0.11);
  }

  sprintSpeed(): number {
    const st = 0.78 + 0.22 * clamp(this.stamina * 1.25, 0, 1);
    return (PLAYER.BASE_SPRINT + this.stats.pace * PLAYER.PACE_SPRINT) * st;
  }

  get canAct(): boolean {
    return this.active && !this.sentOff && (this.action === 'move' || this.action === 'skill');
  }

  get canControlBall(): boolean {
    if (!this.active || this.sentOff || this.controlCooldown > 0) return false;
    return this.action === 'move' || this.action === 'skill' || this.action === 'kick' || this.action === 'gkHold' || this.action === 'throw';
  }

  setAction(a: PlayerAction, duration: number): void {
    this.action = a;
    this.actionTime = 0;
    this.actionDuration = duration;
    if (a !== 'kick' && a !== 'header') this.kickPlan = null;
    if (a !== 'skill') this.skill = null;
  }

  startKick(plan: KickPlan): void {
    this.setAction('kick', plan.windup + 0.42);
    this.kickPlan = plan;
    this.kickDone = false;
    this.side = plan.foot;
    this.loft = plan.loft;
    const dir = _v.set(plan.v.x, 0, plan.v.z);
    if (dir.lengthSq() > 0.01) this.kickYaw = dirToYaw(dir.x, dir.z);
    else this.kickYaw = this.yaw;
  }
  private kickYaw = 0;

  /** Jumping header: same contact pipeline as a kick, header pose. */
  startHeader(plan: KickPlan, jumpHeight: number): void {
    this.setAction('header', plan.windup + 0.5);
    this.kickPlan = plan;
    this.kickDone = false;
    this.doJump(jumpHeight);
    const dir = _v.set(plan.v.x, 0, plan.v.z);
    if (dir.lengthSq() > 0.01) this.yaw = dirToYaw(dir.x, dir.z);
  }

  startSlide(dir: THREE.Vector3, turf: TurfParams): void {
    this.setAction('slide', PLAYER.SLIDE_TIME * (0.85 + 0.25 * turf.slideDistance));
    this.actionVel.copy(dir).setY(0).normalize().multiplyScalar(PLAYER.SLIDE_SPEED * (0.9 + 0.15 * turf.slideDistance));
    this.yaw = dirToYaw(dir.x, dir.z);
    this.side = Math.random() < 0.5 ? 1 : -1;
  }

  stumble(t = 0.55): void {
    if (this.action === 'fallen' || this.sentOff) return;
    this.setAction('stumble', t);
  }

  fall(t = 1.4): void {
    if (this.sentOff) return;
    this.setAction('fallen', t);
    this.vel.multiplyScalar(0.5);
  }

  teleport(x: number, z: number, yaw?: number): void {
    this.pos.set(x, 0, z);
    this.prevPos.copy(this.pos);
    this.vel.set(0, 0, 0);
    if (yaw !== undefined) {
      this.yaw = yaw;
      this.prevYaw = yaw;
    }
    this.jump = 0;
    this.jumpVel = 0;
    this.setAction('move', 0);
  }

  /** Movement integration (called once per fixed tick, after intents are set). */
  update(dt: number, turf: TurfParams): void {
    this.prevPos.copy(this.pos);
    this.prevYaw = this.yaw;
    this.actionTime += dt;
    this.controlCooldown = Math.max(0, this.controlCooldown - dt);
    this.skillCooldown = Math.max(0, this.skillCooldown - dt);
    this.offBalance = Math.max(0, this.offBalance - dt);
    this.nutmegImmune = Math.max(0, this.nutmegImmune - dt);
    this.ignoreBallTime = Math.max(0, this.ignoreBallTime - dt);
    this.balance = Math.min(1, this.balance + dt * 0.35);
    if (!this.active) return;

    const sprintV = this.sprintSpeed();
    const accelBase = (PLAYER.BASE_ACCEL + this.stats.pace * 0.022 + this.stats.physical * 0.008) * turf.playerGrip;
    const prevYaw = this.yaw;

    switch (this.action) {
      case 'move':
      case 'celebrate':
      case 'skill': {
        if (this.action === 'skill') break; // skill system drives velocity
        let mag = clamp(this.moveDir.length(), 0, 1);
        let target = mag * (this.sprint ? sprintV : sprintV * PLAYER.JOG_FACTOR);
        if (this.jockey) target = Math.min(target, PLAYER.JOCKEY_SPEED + this.stats.defending * 0.01);
        _d.copy(this.moveDir);
        if (this.offBalance > 0 && this.feintDir.lengthSq() > 0) {
          _d.copy(this.feintDir);
          mag = 0.7;
          target = sprintV * 0.45;
        }
        if (_d.lengthSq() > 1e-6) _d.normalize();
        _v.copy(_d).multiplyScalar(target).sub(this.vel);
        const speeding = _v.dot(this.vel) >= 0;
        const lim = (speeding ? accelBase : PLAYER.DECEL * turf.playerGrip) * dt * (this.offBalance > 0 ? 0.5 : 1);
        if (_v.length() > lim) _v.setLength(lim);
        this.vel.add(_v);
        // facing
        const sp = this.speed;
        let yawTarget = this.yaw;
        if (this.jockey && this.faceTarget) {
          yawTarget = dirToYaw(this.faceTarget.x - this.pos.x, this.faceTarget.z - this.pos.z);
        } else if (this.faceTarget && sp < 1.5) {
          yawTarget = dirToYaw(this.faceTarget.x - this.pos.x, this.faceTarget.z - this.pos.z);
        } else if (sp > 0.25) {
          yawTarget = dirToYaw(this.vel.x, this.vel.z);
        } else if (mag > 0.1) {
          yawTarget = dirToYaw(this.moveDir.x, this.moveDir.z);
        }
        const turnRate = lerp(PLAYER.TURN_RATE_SLOW, PLAYER.TURN_RATE_FAST, clamp(sp / 9, 0, 1)) * (0.8 + this.stats.dribbling * 0.003);
        this.yaw = stepAngle(this.yaw, yawTarget, turnRate * dt);
        // stamina
        if (this.sprint && sp > sprintV * 0.7) {
          this.stamina -= PLAYER.SPRINT_DRAIN * (1.35 - this.stats.stamina / 100) * dt;
        } else {
          this.stamina += PLAYER.STAMINA_RECOVER * (sp < 2 ? 2 : 1) * dt;
        }
        this.stamina = clamp(this.stamina, 0, 1);
        break;
      }
      case 'kick': {
        this.vel.multiplyScalar(Math.exp(-5 * dt));
        this.yaw = stepAngle(this.yaw, this.kickYaw, 14 * dt);
        if (this.actionTime >= this.actionDuration) this.setAction('move', 0);
        break;
      }
      case 'tackle': {
        this.vel.multiplyScalar(Math.exp(-3 * dt));
        if (this.actionTime >= this.actionDuration) this.setAction('move', 0);
        break;
      }
      case 'slide': {
        const k = this.actionTime / this.actionDuration;
        this.vel.copy(this.actionVel).multiplyScalar(Math.max(0, 1 - k * 1.1));
        if (this.actionTime >= this.actionDuration) {
          this.setAction('move', 0);
          this.offBalance = 0.35;
        }
        break;
      }
      case 'header':
      case 'wallJump': {
        this.vel.multiplyScalar(Math.exp(-2 * dt));
        if (this.actionTime >= this.actionDuration && this.jump <= 0.001) this.setAction('move', 0);
        break;
      }
      case 'dive':
      case 'smother': {
        this.vel.copy(this.actionVel);
        this.actionVel.multiplyScalar(Math.exp(-2.2 * dt));
        if (this.actionTime > this.actionDuration * 0.75) this.actionVel.multiplyScalar(Math.exp(-8 * dt));
        if (this.actionTime >= this.actionDuration) this.setAction('move', 0);
        break;
      }
      case 'stumble':
      case 'fallen':
      case 'kneeSlide': {
        this.vel.multiplyScalar(Math.exp(-(this.action === 'kneeSlide' ? 1.5 : 4) * dt));
        if (this.actionTime >= this.actionDuration) this.setAction(this.action === 'kneeSlide' ? 'celebrate' : 'move', this.action === 'kneeSlide' ? 3 : 0);
        break;
      }
      case 'gkHold':
      case 'throw': {
        // movement still allowed slowly while holding the ball
        _v.copy(this.moveDir).multiplyScalar(2.2).sub(this.vel);
        _v.clampLength(0, 8 * dt);
        this.vel.add(_v);
        if (this.faceTarget) this.yaw = stepAngle(this.yaw, dirToYaw(this.faceTarget.x - this.pos.x, this.faceTarget.z - this.pos.z), 6 * dt);
        if (this.action === 'throw' && this.actionTime >= this.actionDuration) this.setAction('move', 0);
        break;
      }
      case 'sentOff': {
        this.vel.set(0, 0, 0);
        break;
      }
    }

    this.pos.addScaledVector(this.vel, dt);
    // jumps (headers, wall, GK)
    if (this.jump > 0 || this.jumpVel > 0) {
      this.jump += this.jumpVel * dt;
      this.jumpVel -= 9.81 * dt;
      if (this.jump <= 0) {
        this.jump = 0;
        this.jumpVel = 0;
      }
    }

    // animation drivers
    const sp = this.speed;
    const strideLen = 1.35 + sp * 0.16;
    this.phase += (sp / strideLen) * Math.PI * dt * 2;
    this.yawRate = wrapAngle(this.yaw - prevYaw) / dt;
    const leanTarget = clamp(-this.yawRate * sp * 0.03, -0.42, 0.42);
    this.leanRoll = damp(this.leanRoll, leanTarget, 10, dt);
    this.pitch = damp(this.pitch, 0.03 + sp * 0.024, 6, dt);
  }

  /** Begin a jump with the given apex height. */
  doJump(height: number): void {
    if (this.jump > 0.01) return;
    this.jumpVel = Math.sqrt(2 * 9.81 * Math.max(0.05, height));
    this.jump = 0.001;
  }

  private poseMode(): PoseMode {
    switch (this.action) {
      case 'move':
        if (this.jockey) return 'jockey';
        if (this.isGK && this.speed < 4) return 'gkReady';
        return 'locomotion';
      case 'skill':
        return this.skill?.def.pose ?? 'skill';
      case 'gkHold': return 'gkHold';
      default: return this.action as PoseMode;
    }
  }

  private readonly ipos = new THREE.Vector3();

  syncVisual(alpha: number, dt: number): void {
    this.ipos.lerpVectors(this.prevPos, this.pos, alpha);
    const yaw = this.prevYaw + wrapAngle(this.yaw - this.prevYaw) * alpha;
    const t = this.actionDuration > 0 ? clamp(this.actionTime / this.actionDuration, 0, 1) : 0;
    let kickT = t;
    if (this.action === 'kick' && this.kickPlan) {
      // map time so the pose contact frame (0.55) lines up with real contact time
      const tc = this.kickPlan.windup;
      kickT = this.actionTime < tc ? (this.actionTime / tc) * 0.55 : 0.55 + ((this.actionTime - tc) / Math.max(0.01, this.actionDuration - tc)) * 0.45;
    }
    if (this.action === 'skill' && this.skill && this.skill.def.pose === 'kick') kickT = Math.min(0.5, this.skill.t * 0.9);
    this.rig.pose({
      pos: this.ipos,
      yaw: this.action === 'sentOff' ? yaw : yaw,
      speed: this.speed,
      phase: this.phase,
      lean: this.leanRoll,
      pitch: this.pitch,
      mode: this.poseMode(),
      t: this.action === 'kick' || (this.action === 'skill' && this.skill?.def.pose === 'kick') ? kickT : t,
      side: this.side,
      footTarget: this.hasFootTarget ? this.footTarget : null,
      footWeight: this.footWeight,
      handTarget: this.hasHandTarget ? this.handTarget : null,
      bodyYaw: this.bodyYaw,
      jump: this.jump,
      loft: this.loft,
    }, dt);
    this.rig.root.visible = this.active && !this.sentOff;
  }
}
