import * as THREE from 'three';
import { PHYS, PITCH } from '../config/constants';
import { clamp, distXZ } from '../core/math';
import type { KickKind } from '../core/Events';
import { expectedGoals, shotSpin, solveChip, solveGroundPass, solveLob, solveShot, type ShotStyle } from '../physics/KickSolver';
import { makeSpin } from '../physics/BallPhysics';
import type { ContactPart, KickPlan, Player } from '../entities/Player';
import type { MatchWorld } from './MatchWorld';

const _v = new THREE.Vector3();

export interface ShotRequest {
  /** aim point on the goal plane (world) */
  aim: THREE.Vector3;
  /** 0..1 */
  power: number;
  style: ShotStyle;
  /** multiplier on aim error (difficulty / human assistance) */
  errorScale: number;
}

/**
 * Builds physically-solved kick plans (passes, through balls, lobs, crosses,
 * shots) with stat-, stamina- and pressure-driven error. Shared by AI and
 * human controllers so both obey the same rules.
 */
export class KickFactory {
  constructor(private readonly world: MatchWorld) {}

  private rand(): number {
    return this.world.rng.next();
  }
  private gauss(): number {
    return this.world.rng.gauss();
  }

  pressureOn(p: Player): number {
    let pr = 0;
    for (const o of this.world.opponentsOf(p)) {
      const d = distXZ(o.pos, p.pos);
      if (d < 3) pr += (3 - d) / 3;
    }
    return pr;
  }

  private footFor(p: Player, target: THREE.Vector3): 1 | -1 {
    const right = p.right(_v);
    const s = (target.x - p.pos.x) * right.x + (target.z - p.pos.z) * right.z;
    return s < -2 && this.rand() < 0.6 ? -1 : 1;
  }

  private plan(p: Player, kind: KickKind, v: THREE.Vector3, w: THREE.Vector3, opts: Partial<KickPlan> & { contact: ContactPart }): KickPlan {
    const target = _v.copy(p.pos).add(new THREE.Vector3(v.x, 0, v.z));
    return {
      kind, v, w,
      windup: opts.windup ?? 0.16,
      contact: opts.contact,
      foot: opts.foot ?? this.footFor(p, target),
      isShot: opts.isShot ?? false,
      xG: opts.xG ?? 0,
      loft: opts.loft ?? 0,
      receiver: opts.receiver ?? null,
      assisted: opts.assisted ?? false,
    };
  }

  /** Rotate a velocity by an angular error (radians) around Y. */
  private jitter(v: THREE.Vector3, ang: number): void {
    const c = Math.cos(ang), s = Math.sin(ang);
    const x = v.x * c - v.z * s, z = v.x * s + v.z * c;
    v.x = x;
    v.z = z;
  }

  private passErrorAngle(p: Player, errScale: number, dist: number): number {
    const skill = p.stats.passing / 100;
    const sigma = (0.012 + (1 - skill) * 0.07 + (1 - p.stamina) * 0.02 + this.pressureOn(p) * 0.015) * errScale * (1 + dist / 60);
    return this.gauss() * sigma;
  }

  groundPass(p: Player, target: THREE.Vector3, receiver: Player | null, power: number, errScale: number): KickPlan {
    const from = this.world.ball.p;
    const dist = distXZ(from, target);
    const arrive = clamp(6 + dist * 0.16 + power * 9, 6, 21);
    const res = solveGroundPass(from, target, arrive, this.world.ballEnv, 20 + p.stats.passing * 0.2);
    this.jitter(res.v, this.passErrorAngle(p, errScale, dist));
    res.v.multiplyScalar(1 + this.gauss() * 0.03 * errScale);
    return this.plan(p, 'pass', res.v, res.w, { contact: 'inside', windup: 0.12 + power * 0.07, receiver });
  }

  throughBall(p: Player, target: THREE.Vector3, receiver: Player | null, power: number, errScale: number): KickPlan {
    const plan = this.groundPass(p, target, receiver, power * 0.6 + 0.2, errScale * 1.15);
    plan.kind = 'through';
    return plan;
  }

  lob(p: Player, target: THREE.Vector3, receiver: Player | null, power: number, errScale: number, cross = false): KickPlan {
    const from = this.world.ball.p;
    const dist = distXZ(from, target);
    const apex = clamp(2.5 + dist * 0.16 + power * 3, 3, 16);
    // whipped crosses curl toward goal
    let side = 0;
    if (cross) {
      const right = p.right(_v);
      const lateral = (target.x - from.x) * right.x + (target.z - from.z) * right.z;
      side = lateral > 0 ? -16 : 16;
    }
    const res = solveLob(from, target, cross ? Math.min(apex, 6) : apex, this.world.ballEnv, cross ? 4 : 10, side);
    this.jitter(res.v, this.passErrorAngle(p, errScale, dist) * 1.3);
    res.v.multiplyScalar(1 + this.gauss() * 0.04 * errScale);
    return this.plan(p, cross ? 'cross' : 'lob', res.v, res.w, { contact: 'laces', windup: 0.2 + power * 0.06, receiver, loft: 1 });
  }

  /** Long clearance / punt-style hoof towards a direction. */
  clearance(p: Player, dir: THREE.Vector3): KickPlan {
    const d = dir.clone().setY(0).normalize();
    const v = d.multiplyScalar(22 + this.rand() * 6);
    v.y = 9 + this.rand() * 4;
    const w = makeSpin(v.x, v.z, this.gauss() * 6, -6);
    return this.plan(p, 'clearance', v, w, { contact: 'laces', windup: 0.16, loft: 1 });
  }

  header(p: Player, target: THREE.Vector3, power: number, isShot: boolean): KickPlan {
    const from = this.world.ball.p;
    const dir = _v.subVectors(target, from);
    const dist = dir.length();
    const speed = clamp(8 + power * 10 + p.stats.physical * 0.04, 8, 22);
    const v = dir.clone().normalize().multiplyScalar(speed);
    v.y += isShot ? -1.5 : dist * 0.12;
    this.jitter(v, this.gauss() * 0.05);
    return this.plan(p, 'header', v, new THREE.Vector3(), { contact: 'head', windup: 0.12, isShot, xG: isShot ? this.xgFor(p, true) : 0 });
  }

  xgFor(p: Player, header = false): number {
    const team = this.world.teams[p.team];
    const goalX = team ? team.oppGoalX : PITCH.halfL;
    const opp = this.world.teams[1 - p.team];
    const gk = opp?.gk;
    const gkOut = gk ? clamp((Math.abs(gk.pos.x - goalX) - 3) / 6, 0, 1) : 1;
    return expectedGoals(this.world.ball.p.x, this.world.ball.p.z, goalX, this.pressureOn(p), header, gkOut);
  }

  shot(p: Player, req: ShotRequest): KickPlan {
    const from = this.world.ball.p.clone();
    const s = p.stats;
    const style = req.style;
    const powerStat = s.shotPower / 100;
    const accStat = style === 'finesse' || style === 'trivela' || style === 'curl' ? (s.curve * 0.6 + s.shotPower * 0.2 + s.ballControl * 0.2) / 100 : (s.shotPower * 0.5 + s.ballControl * 0.5) / 100;
    let speed = 18 + req.power * (16 + powerStat * 12);
    // running momentum carries into the strike
    const runDir = new THREE.Vector3(req.aim.x - this.world.ball.p.x, 0, req.aim.z - this.world.ball.p.z).normalize();
    speed += Math.max(0, p.vel.dot(runDir)) * 0.35;
    // first-time strikes on a moving ball are harder to place than a ball at the feet
    const incoming = this.world.owner === p ? 0 : Math.min(1, this.world.ball.speed / 18);
    if (style === 'finesse' || style === 'curl') speed *= 0.82;
    if (style === 'trivela') speed *= 0.88;
    if (style === 'knuckle') speed = Math.max(speed, 24 + req.power * 6);
    if (style === 'dip') speed = Math.max(speed, 22 + req.power * 6);
    const aim = req.aim.clone();
    // error model
    const pressure = this.pressureOn(p);
    const fatigue = 1 - p.stamina;
    const sigma = (0.18 + (1 - accStat) * 1.25 + pressure * 0.35 + fatigue * 0.4 + incoming * 0.6 + Math.max(0, req.power - 0.93) * 2.0) * req.errorScale;
    const dist = distXZ(from, aim);
    const scale = 0.35 + dist / 25;
    aim.z += this.gauss() * sigma * scale;
    aim.y += this.gauss() * sigma * 0.55 * scale + Math.max(0, req.power - 0.95) * 8 * (1.2 - powerStat);
    aim.y = Math.max(0.12, aim.y);
    const xG = this.xgFor(p);

    if (style === 'chip') {
      const res = solveChip(from, aim, this.world.ballEnv);
      return this.plan(p, 'shot', res.v, res.w, { contact: 'chip', windup: 0.22, isShot: true, xG, loft: 0.8, foot: 1 });
    }
    // curve direction: bend from outside toward the aim
    const right = p.right(_v);
    const lateral = (aim.x - from.x) * right.x + (aim.z - from.z) * right.z;
    const curlLeft = lateral < 0 ? 1 : -1;
    const spinSpec = shotSpin(style, s.curve, curlLeft);
    const res = solveShot(from, aim, speed, spinSpec, this.world.ballEnv);
    const contact: ContactPart = style === 'trivela' ? 'outside' : style === 'finesse' || style === 'curl' ? 'inside' : style === 'volley' ? 'volley' : 'laces';
    const foot: 1 | -1 = style === 'trivela' ? (curlLeft > 0 ? -1 : 1) : style === 'finesse' || style === 'curl' ? (curlLeft > 0 ? 1 : -1) : this.footFor(p, aim);
    return this.plan(p, 'shot', res.v, res.w, { contact, windup: 0.17 + req.power * 0.1, isShot: true, xG, foot, loft: style === 'dip' ? 0.3 : 0.1 });
  }

  /** Default shot aim: far post, low-ish, adjusted by a lateral bias −1..1 and height 0..1. */
  aimPoint(p: Player, lateral: number | null, height: number): THREE.Vector3 {
    const team = this.world.teams[p.team];
    const gx = team ? team.oppGoalX : PITCH.halfL;
    const z = lateral === null ? -Math.sign(this.world.ball.p.z || 1) * (PITCH.goalHalfW - 0.95) : clamp(lateral, -1, 1) * (PITCH.goalHalfW - 0.5);
    const y = 0.25 + clamp(height, 0, 1) * (PITCH.goalHeight - 0.55);
    return new THREE.Vector3(gx, y, z);
  }

  /** Throw (GK or throw-in) aimed at a point. */
  throwTo(p: Player, target: THREE.Vector3, gk: boolean): { v: THREE.Vector3; w: THREE.Vector3 } {
    const from = this.world.ball.p;
    const dist = distXZ(from, target);
    if (gk && dist < 30) {
      const v = solveGroundPass(from, target, 5, this.world.ballEnv, 22).v;
      v.y = 1.2;
      return { v, w: new THREE.Vector3() };
    }
    const res = solveLob(from, target, clamp(2.6 + dist * 0.1, 2.8, 6), this.world.ballEnv, 2, 0);
    const sp = res.v.length();
    if (sp > 17) res.v.multiplyScalar(17 / sp);
    return res;
  }

  /** GK punt from hands: long and high. */
  punt(p: Player, target: THREE.Vector3): KickPlan {
    const res = solveLob(this.world.ball.p, target, 18, this.world.ballEnv, 6, 0);
    this.jitter(res.v, this.gauss() * 0.06);
    return this.plan(p, 'punt', res.v, res.w, { contact: 'volley', windup: 0.24, loft: 1, assisted: true });
  }

  /** Ball radius helper so other modules don't import PHYS. */
  get r(): number {
    return PHYS.BALL_RADIUS;
  }
}
