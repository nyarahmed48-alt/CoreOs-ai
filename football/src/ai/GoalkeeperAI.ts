import * as THREE from 'three';
import { GK, PHYS, PITCH, type DifficultyParams } from '../config/constants';
import { clamp, closestPointOnSegment, distXZ, dirToYaw, pointSegmentDistXZ, smoothstep } from '../core/math';
import type { Player } from '../entities/Player';
import type { MatchWorld } from '../game/MatchWorld';
import type { KickFactory } from '../game/KickFactory';
import type { Team } from '../game/Team';
import { predictTrajectory, type TrajectorySample } from '../physics/BallPhysics';

type GKState = 'position' | 'set' | 'dive' | 'standing' | 'rush' | 'smother' | 'collect' | 'hold' | 'distribute' | 'claim';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

interface SavePlan {
  point: THREE.Vector3;
  t: number;
  kind: 'standing' | 'dive' | 'low' | 'high';
}

/**
 * Elite goalkeeper brain.
 *  - Positioning on the bisector of the ball–post angle with ball-distance and
 *    threat-dependent depth.
 *  - Shot anticipation: after a reaction delay it reads the full curved
 *    trajectory (velocity + spin, i.e. Magnus) with a skill-scaled read error
 *    instead of chasing the initial tangent. Knuckleballs remain unreadable.
 *  - Contextual saves with real hand/body hitboxes: catches, low parries,
 *    finger-tip dives, 1v1 smothers; parries are pushed wide or over.
 *  - Distribution: quick throw to an open full-back/CB or a long punt.
 */
export class GoalkeeperAI {
  state: GKState = 'position';
  private threatSeen = -1;
  private plan: SavePlan | null = null;
  private holdTimer = 0;
  private readSamples: TrajectorySample[] = [];
  private lastBallSpeed = 0;
  private savedThisShot = false;
  /** penalty mode: stay on line until the kick */
  penaltyMode = false;
  enabled = true;

  constructor(
    private readonly world: MatchWorld,
    readonly gk: Player,
    private readonly team: Team | null,
    private readonly kicks: KickFactory,
    private readonly diffFn: () => DifficultyParams,
    public goalSide: 1 | -1,
  ) {
    world.gkHandlers.set(gk.id, (dt) => this.handContact(dt));
    world.events.on('kick', (e) => {
      if (e.team !== this.gk.team) {
        this.threatSeen = -1;
        this.plan = null;
        this.savedThisShot = false;
        if (this.state === 'dive' || this.state === 'standing') this.state = 'position';
      }
    });
  }

  dispose(): void {
    this.world.gkHandlers.delete(this.gk.id);
  }

  private get goalX(): number {
    return this.goalSide * PITCH.halfL;
  }
  /** direction from goal into the pitch */
  private get inward(): number {
    return -this.goalSide;
  }

  private inOwnBox(p: THREE.Vector3, margin = 0): boolean {
    return Math.abs(p.x - this.goalX) < PITCH.boxDepth + margin && Math.abs(p.z) < PITCH.boxHalfW + margin;
  }

  update(dt: number, phase: 'play' | 'restart' | 'frozen'): void {
    const gk = this.gk;
    if (!this.enabled || !gk.active || gk.sentOff) return;
    if (phase === 'frozen') {
      gk.moveDir.set(0, 0, 0);
      return;
    }
    if (phase === 'restart') {
      if (!this.penaltyMode) {
        gk.faceTarget = this.world.ball.p;
        this.moveTo(gk.aiTarget, 0.3, false);
      }
      return;
    }
    const w = this.world;
    const ball = w.ball;
    gk.faceTarget = ball.p;
    gk.jockey = false;

    if (w.owner === gk) {
      if (gk.action === 'gkHold') this.distribute(dt);
      else if (gk.action === 'throw') this.updateThrow();
      else if (gk.action === 'move') this.feetClearance();
      return;
    }
    if (gk.action === 'dive' || gk.action === 'smother') {
      this.trackHands();
      return;
    }
    if (!gk.canAct) return;

    // ---- threat detection / shot reading ----
    const threat = this.detectThreat();
    if (threat) {
      if (this.threatSeen < 0) this.threatSeen = w.time;
      const diff = this.diffFn();
      const reaction = diff.gkReaction * (1.15 - gk.stats.reflexes / 250);
      if (w.time - this.threatSeen >= reaction && !this.plan && !this.savedThisShot) {
        this.plan = this.planSave();
        if (this.plan) this.executePlan(this.plan);
      }
      if (this.plan && this.state === 'standing') {
        this.moveTo(this.plan.point, 0.05, true);
        return;
      }
      if (!this.plan) this.positionOnBisector(true);
      return;
    }
    this.threatSeen = -1;
    if (this.state === 'standing' || this.state === 'dive') this.state = 'position';
    this.plan = null;

    // ---- 1v1: rush and smother ----
    const owner = w.owner;
    if (owner && owner.team !== gk.team && this.isOneVsOne(owner)) {
      const d = distXZ(gk.pos, ball.p);
      if (d < GK.SMOTHER_RANGE && ball.p.y < 0.5 && (distXZ(owner.controlPoint(_a), ball.p) > 0.45 || d < 1.8)) {
        this.smother();
        return;
      }
      this.state = 'rush';
      const target = _b.copy(ball.p).addScaledVector(owner.vel, 0.25);
      target.addScaledVector(_c.set(this.goalX - ball.p.x, 0, -ball.p.z).normalize(), 1.0);
      this.moveTo(target, 0.1, true, GK.RUSH_SPEED);
      return;
    }

    // ---- loose ball / cross in our area: come and collect ----
    if (!owner && ball.speed < 16) {
      const landing = this.predictedLanding();
      const myIntercept = w.interceptFor(gk, 2.6);
      if (myIntercept && this.inOwnBox(myIntercept.point, -1)) {
        let beaten = false;
        for (const o of w.opponentsOf(gk)) {
          const oi = w.interceptFor(o, 2.0);
          if (oi && oi.t < myIntercept.t - 0.1) beaten = true;
        }
        if (!beaten || (landing && landing.p.y > 1.8 && this.inOwnBox(landing.p, -6))) {
          this.state = landing && ball.p.y > 1.2 ? 'claim' : 'collect';
          this.moveTo(myIntercept.point, 0.05, true);
          if (this.state === 'claim' && ball.p.y > 1.6 && distXZ(gk.pos, ball.p) < 1.5 && gk.jump <= 0) gk.doJump(clamp(ball.p.y - 2.0, 0.2, 0.7));
          return;
        }
      }
    }

    this.state = 'position';
    this.positionOnBisector(false);
  }

  private moveTo(target: THREE.Vector3, arrive: number, urgent: boolean, maxSpeed: number = GK.SHUFFLE_SPEED): void {
    const gk = this.gk;
    _a.set(target.x - gk.pos.x, 0, target.z - gk.pos.z);
    const d = _a.length();
    if (d < arrive) {
      gk.moveDir.set(0, 0, 0);
      gk.sprint = false;
      return;
    }
    _a.divideScalar(d);
    const jog = gk.sprintSpeed() * 0.6;
    const mag = clamp(d / 1.5, 0.15, 1) * clamp(maxSpeed / jog, 0.4, 1.6);
    gk.moveDir.copy(_a).multiplyScalar(Math.min(1, mag));
    gk.sprint = urgent || d > 4 || maxSpeed > GK.SHUFFLE_SPEED;
  }

  /** Bisector of the angle formed at the ball by both posts, with depth from ball distance & threat. */
  private positionOnBisector(threat: boolean): void {
    const w = this.world;
    const b = w.ball.p;
    const gx = this.goalX;
    const p1x = gx, p1z = -PITCH.goalHalfW, p2x = gx, p2z = PITCH.goalHalfW;
    let u1x = p1x - b.x, u1z = p1z - b.z;
    let u2x = p2x - b.x, u2z = p2z - b.z;
    const l1 = Math.hypot(u1x, u1z) || 1, l2 = Math.hypot(u2x, u2z) || 1;
    u1x /= l1; u1z /= l1; u2x /= l2; u2z /= l2;
    let bx = u1x + u2x, bz = u1z + u2z;
    const bl = Math.hypot(bx, bz) || 1;
    bx /= bl; bz /= bl;
    const distGoal = Math.hypot(gx - b.x, b.z);
    const angleOpen = Math.abs(Math.atan2(PITCH.goalHalfW - b.z, Math.abs(gx - b.x)) - Math.atan2(-PITCH.goalHalfW - b.z, Math.abs(gx - b.x)));
    let depth: number;
    if (distGoal > 40) depth = clamp(3 + (distGoal - 40) * 0.15, 3, 9); // sweeper position
    else if (distGoal > 18) depth = 2.2 + (distGoal - 18) * 0.04;
    else depth = clamp(0.7 + angleOpen * 1.6, 0.7, 3.2);
    if (threat) depth = Math.min(depth, 2.6);
    depth *= 0.7 + this.gk.stats.positioning / 330;
    const targetX = gx + this.inward * depth;
    let t = Math.abs(bx) > 1e-3 ? (targetX - b.x) / bx : 0;
    if (t < 0) t = 0;
    let tz = b.z + bz * t;
    tz = clamp(tz, -PITCH.goalHalfW + 0.35, PITCH.goalHalfW - 0.35);
    _b.set(targetX, 0, tz);
    this.moveTo(_b, 0.12, threat);
  }

  private isOneVsOne(owner: Player): boolean {
    const gx = this.goalX;
    const d = Math.hypot(gx - owner.pos.x, owner.pos.z);
    if (d > GK.ONE_V_ONE_RANGE || Math.abs(owner.pos.z) > 16) return false;
    if ((owner.vel.x * this.goalSide) < 0.5 && d > 8) return false;
    for (const m of this.world.teammatesOf(this.gk)) {
      const { d: dl } = pointSegmentDistXZ(m.pos.x, m.pos.z, owner.pos.x, owner.pos.z, gx, 0);
      if (dl < 2.2 && distXZ(m.pos, owner.pos) < d) return false;
    }
    return true;
  }

  private smother(): void {
    const gk = this.gk;
    const ball = this.world.ball.p;
    this.state = 'smother';
    gk.side = this.sideTo(ball);
    gk.setAction('smother', 0.85);
    gk.actionVel.subVectors(ball, gk.pos).setY(0).normalize().multiplyScalar(6.2);
    gk.yaw = dirToYaw(gk.actionVel.x, gk.actionVel.z) - gk.side * 0.6;
    gk.handTarget.copy(ball);
    gk.hasHandTarget = true;
  }

  private sideTo(p: THREE.Vector3): 1 | -1 {
    const right = this.gk.right(_c);
    const s = (p.x - this.gk.pos.x) * right.x + (p.z - this.gk.pos.z) * right.z;
    return s >= 0 ? 1 : -1;
  }

  private predictedLanding(): TrajectorySample | null {
    for (const s of this.world.predicted) if (s.p.y < 0.4) return s;
    return null;
  }

  /** Ball heading towards our goal mouth within the horizon? */
  private detectThreat(): boolean {
    const w = this.world;
    if (w.owner) return false;
    const v = w.ball.v;
    if (v.x * this.goalSide < 3) return false;
    for (const s of w.predicted) {
      if ((s.p.x - this.goalX) * this.goalSide >= 0) {
        return Math.abs(s.p.z) < PITCH.goalHalfW + 1.2 && s.p.y < PITCH.goalHeight + 0.8 && s.t < 2.2;
      }
    }
    return false;
  }

  /** Read the trajectory (curve-aware) and pick an intercept the keeper can reach. */
  private planSave(): SavePlan | null {
    const w = this.world;
    const gk = this.gk;
    const diff = this.diffFn();
    predictTrajectory(w.ball, w.ballEnv, [], 1.6, 1 / 60, this.readSamples);
    // read error scales with spin (curve is harder to read) and keeper skill
    const spin = w.ball.w.length();
    const errMag = diff.gkReadError * (0.12 + spin / 120) * (1.2 - gk.stats.reflexes / 200);
    const errZ = w.rng.gauss() * errMag;
    const errY = w.rng.gauss() * errMag * 0.5;

    const reach = (GK.BASE_DIVE_REACH + gk.stats.diving * 0.011) * diff.gkReach;
    let best: SavePlan | null = null;
    let bestMargin = -Infinity;
    const gkPlaneX = gk.pos.x;
    for (const s of this.readSamples) {
      const beyond = (s.p.x - this.goalX) * this.goalSide;
      if (beyond > 0.4) break; // already in the net
      // samples near the keeper's plane or the goal line
      const fromPlane = (s.p.x - gkPlaneX) * this.goalSide;
      if (fromPlane < -1.6) continue;
      const pz = s.p.z + errZ * smoothstep(0, 1.2, s.t);
      const py = Math.max(0.1, s.p.y + errY);
      const lateral = Math.hypot(pz - gk.pos.z, (s.p.x - gk.pos.x) * 0.6);
      const tAvail = s.t;
      const standing = lateral < GK.STANDING_REACH && py < 2.1;
      const shuffle = Math.max(0, lateral - GK.STANDING_REACH) - GK.SHUFFLE_SPEED * Math.max(0, tAvail - 0.1);
      const diveNeed = 0.12 + lateral / (reach * 2.6 + 1.5);
      const diveOk = lateral < reach + GK.ARM_REACH && tAvail > diveNeed * 0.7 && py < PITCH.goalHeight + 0.35;
      let margin: number;
      let kind: SavePlan['kind'];
      if (standing || shuffle <= 0) {
        margin = 1 + tAvail;
        kind = 'standing';
      } else if (diveOk) {
        margin = (reach + GK.ARM_REACH - lateral) + (tAvail - diveNeed);
        kind = py > 1.6 ? 'high' : py < 0.6 ? 'low' : 'dive';
      } else {
        margin = -lateral;
        kind = py > 1.6 ? 'high' : 'dive';
      }
      if (margin > bestMargin) {
        bestMargin = margin;
        best = { point: new THREE.Vector3(s.p.x, py, pz), t: tAvail, kind };
      }
      if (margin > 0.6 && kind === 'standing') break;
    }
    return best;
  }

  private executePlan(plan: SavePlan): void {
    const gk = this.gk;
    gk.handTarget.copy(plan.point);
    gk.hasHandTarget = true;
    if (plan.kind === 'standing') {
      this.state = 'standing';
      return;
    }
    this.state = 'dive';
    const side = this.sideTo(plan.point);
    gk.side = side;
    const dur = clamp(plan.t + 0.45, 0.6, 1.05);
    gk.setAction('dive', dur);
    // body travels toward the intercept point minus arm reach
    _a.set(plan.point.x - gk.pos.x, 0, plan.point.z - gk.pos.z);
    const lateral = _a.length();
    const bodyTravel = Math.max(0, lateral - GK.ARM_REACH * 0.8);
    const tReach = Math.max(0.18, Math.min(plan.t, 0.6));
    const speed = clamp(bodyTravel / tReach, 0, 6.6 * this.diffFn().gkReach);
    if (lateral > 1e-3) _a.divideScalar(lateral);
    gk.actionVel.copy(_a).multiplyScalar(speed);
    // stay facing the shot; dive sideways
    gk.yaw = dirToYaw(this.world.ball.p.x - gk.pos.x, this.world.ball.p.z - gk.pos.z);
    if (plan.kind === 'high' || plan.point.y > 1.3) gk.doJump(clamp(plan.point.y - 1.35, 0.15, 0.85));
  }

  private trackHands(): void {
    // follow the live ball with the hands during the dive (late adjustments)
    const gk = this.gk;
    const ball = this.world.ball.p;
    if (distXZ(gk.pos, ball) < 4.5) gk.handTarget.lerp(ball, 0.35);
  }

  /** Hand / body hitbox contact. Runs every tick before possession. */
  private handContact(_dt: number): void {
    const w = this.world;
    const gk = this.gk;
    const ball = w.ball;
    if (!this.enabled || w.owner || ball.frozen || !gk.active) return;
    if (gk.controlCooldown > 0 || gk.ignoreBallTime > 0) return;
    const r = PHYS.BALL_RADIUS;
    const diving = gk.action === 'dive' || gk.action === 'smother';
    const canHands = this.inOwnBox(gk.pos, 0.5);
    const s = gk.rig.scale;
    // body centre
    const center = _a.set(gk.pos.x, (diving ? 0.75 : 1.05) * s + gk.jump, gk.pos.z);
    let handPt: THREE.Vector3;
    let handR = GK.HAND_RADIUS + 0.06;
    if (diving && gk.hasHandTarget) {
      handPt = _b.subVectors(gk.handTarget, center);
      const maxArm = GK.ARM_REACH + 0.25 + (gk.action === 'smother' ? 0.2 : 0);
      if (handPt.length() > maxArm) handPt.setLength(maxArm);
      handPt.add(center);
      if (gk.action === 'smother') handR = 0.42;
    } else {
      // standing: hands in front of the chest, generous for balls at the body
      handPt = gk.forward(_b).multiplyScalar(0.35).add(center);
      const dy = clamp(ball.p.y - handPt.y, -0.9, 1.0);
      handPt.y += dy;
      handR = 0.42;
    }
    const dHand = handPt.distanceTo(ball.p);
    // body capsule (along dive direction when diving)
    let dBody = Infinity;
    if (diving) {
      closestPointOnSegment(ball.p, center, handPt, _c);
      dBody = _c.distanceTo(ball.p);
    }
    const hit = dHand < handR + r || dBody < 0.28 + r;
    if (!hit) return;

    const speed = ball.speed;
    if (speed < 1.2 && !diving) return; // let normal control handle dribbles
    if (ball.lastTouchTeam === gk.team && speed < 18 && !diving) return;
    const towardGoal = ball.v.x * this.goalSide > 0;
    if (!towardGoal && speed > 3 && !diving) return;
    this.savedThisShot = true;
    this.plan = null;
    this.lastBallSpeed = speed;

    const handling = gk.stats.handling / 100;
    const cap = GK.CATCH_SPEED_BASE + gk.stats.handling * 0.12;
    const centered = dHand < handR * 0.9;
    let pCatch = handling * (1 - smoothstep(cap * 0.55, cap * 1.12, speed));
    if (diving) pCatch *= gk.action === 'smother' ? 0.9 : 0.62;
    if (!centered) pCatch *= 0.5;
    if (ball.p.y > 2.15) pCatch *= 0.3;
    const caught = canHands && w.rng.next() < pCatch;
    const spectacular = diving && (ball.p.y > 1.7 || Math.abs(gk.actionVel.length()) > 4);

    if (caught) {
      w.setOwner(gk);
      gk.setAction('gkHold', 60);
      gk.hasHandTarget = false;
      gk.vel.multiplyScalar(0.2);
      this.state = 'hold';
      this.holdTimer = GK.HOLD_TIME + w.rng.next() * 0.8;
      ball.v.set(0, 0, 0);
      ball.w.set(0, 0, 0);
    } else {
      // parry: never straight back into the middle unless the shot is extreme
      const lateralSign = Math.sign(ball.p.z - gk.pos.z) || (w.rng.next() < 0.5 ? -1 : 1);
      const extreme = speed > 31 && w.rng.next() < 0.35;
      let out: THREE.Vector3;
      if (extreme) {
        out = new THREE.Vector3(this.inward, 0.15, (w.rng.next() - 0.5) * 0.5);
      } else if (ball.p.y > PITCH.goalHeight - 0.5 && Math.abs(ball.p.z) < PITCH.goalHalfW + 0.5) {
        // finger-tip over the bar
        out = new THREE.Vector3(-this.inward * 0.4, 1.6, lateralSign * 0.35);
      } else if (Math.abs(ball.p.z) > PITCH.goalHalfW - 1.4 && diving) {
        // round the post
        out = new THREE.Vector3(-this.inward * 0.25, 0.25, lateralSign * 1.2);
      } else {
        out = new THREE.Vector3(this.inward * 0.45, 0.25, lateralSign * 1.0);
      }
      out.normalize().multiplyScalar(clamp(speed * (extreme ? 0.38 : 0.42), 4, 14));
      if (!canHands) out.multiplyScalar(0.8);
      ball.v.copy(out);
      ball.w.multiplyScalar(0.2);
      ball.lastTouchPlayer = gk.id;
      ball.lastTouchTeam = gk.team;
      gk.controlCooldown = 0.6;
      gk.ignoreBallTime = 0.25;
    }
    w.events.emit('save', { gkId: gk.id, team: gk.team, caught, speed, spectacular });
  }

  // ---------------- distribution ----------------

  private distribute(dt: number): void {
    const gk = this.gk;
    const w = this.world;
    this.holdTimer -= dt;
    gk.faceTarget = _a.set(gk.pos.x + this.inward * 10, 0, gk.pos.z * 0.5);
    // step forward to the edge of the six-yard box
    const stepTarget = _b.set(this.goalX + this.inward * 7, 0, clamp(gk.pos.z, -8, 8));
    gk.moveDir.subVectors(stepTarget, gk.pos).setY(0);
    if (gk.moveDir.length() > 1) gk.moveDir.normalize().multiplyScalar(0.5);
    else gk.moveDir.set(0, 0, 0);
    if (this.holdTimer > 0) return;
    const team = this.team;
    // option 1: quick throw to an open full-back / centre-back
    let best: Player | null = null;
    let bestS = 0.35;
    if (team) {
      for (const m of team.outfield) {
        const d = distXZ(m.pos, gk.pos);
        if (d < 8 || d > 30) continue;
        const open = w.influence.openness(team.side, m.pos.x, m.pos.z);
        let nearest = 99;
        for (const o of w.opponentsOf(gk)) nearest = Math.min(nearest, distXZ(o.pos, m.pos));
        const s = open * 0.6 + clamp(nearest / 10, 0, 1) * 0.6 + (m.wideRole ? 0.15 : 0);
        if (s > bestS && nearest > 5) {
          bestS = s;
          best = m;
        }
      }
    }
    if (best) {
      const target = best.pos.clone().addScaledVector(best.vel, 0.6);
      gk.faceTarget = target;
      gk.yaw = dirToYaw(target.x - gk.pos.x, target.z - gk.pos.z);
      gk.setAction('throw', 0.75);
      gk.kickDone = false;
      this.pendingThrow = { target, receiver: best };
      this.state = 'distribute';
      return;
    }
    // option 2: long punt towards the forwards
    const fwd = team ? team.outfield.filter((m) => m.role === 'FWD' || m.role === 'MID').sort((a, b) => (b.pos.x - a.pos.x) * this.inward)[0] : undefined;
    const target = fwd ? fwd.pos.clone().add(new THREE.Vector3(this.inward * 4, 0, 0)) : new THREE.Vector3(0, 0, 0);
    target.x = clamp(target.x, -PITCH.halfL + 10, PITCH.halfL - 10);
    w.setOwner(null, true);
    gk.setAction('move', 0);
    gk.yaw = dirToYaw(target.x - gk.pos.x, target.z - gk.pos.z);
    const f = gk.forward(_c);
    w.ball.p.set(gk.pos.x + f.x * 0.5, 0.7, gk.pos.z + f.z * 0.5);
    w.ball.prevP.copy(w.ball.p);
    w.ball.v.set(0, 0.5, 0);
    gk.controlCooldown = 0.5;
    gk.startKick(this.kicks.punt(gk, target));
    this.state = 'position';
  }

  private pendingThrow: { target: THREE.Vector3; receiver: Player } | null = null;

  /** Called from update while throwing: release at the right frame. */
  updateThrow(): void {
    const gk = this.gk;
    if (gk.action !== 'throw' || gk.kickDone || !this.pendingThrow) return;
    if (gk.actionTime / gk.actionDuration < 0.55) return;
    const w = this.world;
    gk.kickDone = true;
    w.setOwner(null, true);
    const res = this.kicks.throwTo(gk, this.pendingThrow.target, true);
    w.ball.kick(res.v, res.w, gk.id, gk.team);
    gk.controlCooldown = 0.5;
    gk.ignoreBallTime = 0.3;
    w.events.emit('kick', { playerId: gk.id, team: gk.team, kind: 'throw', speed: res.v.length(), spinRpm: 0, isShot: false, xG: 0 });
    this.pendingThrow = null;
    this.state = 'position';
  }

  /** Ball at the keeper's feet (back-pass / goal kick handled by rules): clear long. */
  private feetClearance(): void {
    const gk = this.gk;
    if (gk.action !== 'move') return;
    const target = new THREE.Vector3(this.inward * 10, 0, (this.world.rng.next() - 0.5) * 40);
    gk.startKick(this.kicks.lob(gk, target, null, 0.8, 1.2));
  }

  /** Penalty: hold the line, then commit after the kick with a read. */
  setPenaltyStance(): void {
    this.penaltyMode = true;
    this.gk.teleport(this.goalX + this.inward * 0.3, 0, dirToYaw(this.inward, 0));
  }

  get lastSaveSpeed(): number {
    return this.lastBallSpeed;
  }
}
