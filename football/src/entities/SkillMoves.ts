import * as THREE from 'three';
import { clamp, smoothstep } from '../core/math';
import type { BallBody } from '../physics/BallPhysics';
import type { Player } from './Player';
import type { PoseMode } from './PlayerRig';

export type SkillId = 'ballRoll' | 'stepOver' | 'doubleStepOver' | 'roulette' | 'elastico' | 'heelToHeel' | 'rainbow' | 'fakeShot' | 'nutmeg';

/** Local frame: s = right (+) / left (−), f = forward, y = height. */
export interface Local { s: number; y: number; f: number }

export interface SkillDef {
  id: SkillId;
  name: string;
  stars: number;
  duration: number;
  balanceCost: number;
  cooldown: number;
  /** normalized time at which the ball is released with the exit velocity */
  releaseAt: number;
  exit: (side: number) => { s: number; f: number; up: number; speed: number };
  boost: number;
  /** feint strength on nearby defenders and which side they bite to (relative to `side`) */
  feint: number;
  feintSide: number;
  pose: PoseMode;
  ball: (t: number, side: number, o: Local) => void;
  foot: ((t: number, side: number, ball: Local, o: Local) => number) | null;
  bodyYaw: (t: number, side: number) => number;
  /** player local velocity during the move */
  move: (t: number, side: number) => { s: number; f: number };
}

const ss = smoothstep;

export const SKILLS: Record<SkillId, SkillDef> = {
  ballRoll: {
    id: 'ballRoll', name: 'Ball Roll', stars: 2, duration: 0.55, balanceCost: 0.18, cooldown: 0.35, releaseAt: 0.9,
    exit: (side) => ({ s: side * 0.55, f: 0.83, up: 0, speed: 4.6 }), boost: 1.4, feint: 0.25, feintSide: -1, pose: 'skill',
    ball: (t, side, o) => { o.s = side * 0.85 * ss(0, 1, t); o.f = 0.3; o.y = 0.11; },
    foot: (t, side, b, o) => { o.s = b.s - side * 0.05; o.f = b.f; o.y = 0.2; return Math.sin(clamp(t, 0, 1) * Math.PI); },
    bodyYaw: () => 0,
    move: (t, side) => ({ s: side * 2.4 * Math.sin(t * Math.PI), f: 0.6 }),
  },
  stepOver: {
    id: 'stepOver', name: 'Step-Over', stars: 2, duration: 0.5, balanceCost: 0.14, cooldown: 0.3, releaseAt: 0.95,
    exit: (side) => ({ s: side * 0.72, f: 0.7, up: 0, speed: 6.4 }), boost: 2.0, feint: 0.85, feintSide: -1, pose: 'skill',
    ball: (_t, _side, o) => { o.s = 0; o.f = 0.42; o.y = 0.11; },
    foot: (t, side, b, o) => {
      const u = clamp(t / 0.8, 0, 1) * Math.PI;
      o.s = b.s - side * 0.32 * Math.cos(u);
      o.f = b.f + 0.18 * Math.sin(u);
      o.y = 0.14 + 0.22 * Math.sin(u);
      return t < 0.85 ? 1 : 0;
    },
    bodyYaw: (t, side) => -side * 0.35 * Math.sin(t * Math.PI),
    move: () => ({ s: 0, f: 1.6 }),
  },
  doubleStepOver: {
    id: 'doubleStepOver', name: 'Double Step-Over', stars: 3, duration: 0.85, balanceCost: 0.2, cooldown: 0.35, releaseAt: 0.95,
    exit: (side) => ({ s: side * 0.78, f: 0.63, up: 0, speed: 6.8 }), boost: 2.3, feint: 1.0, feintSide: -1, pose: 'skill',
    ball: (_t, _side, o) => { o.s = 0; o.f = 0.42; o.y = 0.11; },
    foot: (t, side, b, o) => {
      const first = t < 0.45;
      const u = (first ? t / 0.45 : (t - 0.45) / 0.45) * Math.PI;
      const dir = first ? side : -side;
      o.s = b.s + dir * 0.32 * Math.cos(u);
      o.f = b.f + 0.18 * Math.sin(Math.min(Math.PI, u));
      o.y = 0.14 + 0.22 * Math.sin(Math.min(Math.PI, u));
      return t < 0.9 ? 1 : 0;
    },
    bodyYaw: (t, side) => side * 0.35 * Math.sin(t * Math.PI * 2),
    move: () => ({ s: 0, f: 1.2 }),
  },
  roulette: {
    id: 'roulette', name: 'Roulette', stars: 4, duration: 0.75, balanceCost: 0.25, cooldown: 0.45, releaseAt: 0.92,
    exit: (side) => ({ s: side * 0.6, f: 0.8, up: 0, speed: 5.2 }), boost: 1.6, feint: 0.5, feintSide: -1, pose: 'skill',
    ball: (t, side, o) => {
      const a = side * Math.PI * 2 * ss(0, 1, t);
      const sOff = side * 1.25 * ss(0, 1, t);
      o.s = sOff - Math.sin(a) * 0.32;
      o.f = Math.cos(a) * 0.32 + 0.2 * t;
      o.y = 0.11;
    },
    foot: (t, side, b, o) => { o.s = b.s; o.f = b.f; o.y = 0.2; return t < 0.5 ? 0.9 : 0.6; },
    bodyYaw: (t, side) => side * Math.PI * 2 * ss(0, 1, t),
    move: (t, side) => ({ s: side * 1.9 * Math.sin(t * Math.PI), f: 0.4 }),
  },
  elastico: {
    id: 'elastico', name: 'Elastico', stars: 5, duration: 0.45, balanceCost: 0.22, cooldown: 0.4, releaseAt: 0.85,
    exit: (side) => ({ s: -side * 0.8, f: 0.6, up: 0, speed: 7.2 }), boost: 2.5, feint: 1.1, feintSide: 1, pose: 'skill',
    ball: (t, side, o) => {
      const out = side * 0.38 * ss(0, 0.4, t);
      const snap = -side * 0.95 * ss(0.4, 0.85, t);
      o.s = out + snap;
      o.f = 0.34 + 0.25 * t;
      o.y = 0.11;
    },
    foot: (_t, side, b, o) => { o.s = b.s + side * 0.1; o.f = b.f - 0.05; o.y = 0.12; return 1; },
    bodyYaw: (t, side) => side * 0.3 * Math.sin(t * Math.PI),
    move: (t, side) => ({ s: -side * 2.2 * ss(0.45, 1, t), f: 1.4 }),
  },
  heelToHeel: {
    id: 'heelToHeel', name: 'Heel-to-Heel Flick', stars: 3, duration: 0.42, balanceCost: 0.16, cooldown: 0.35, releaseAt: 0.6,
    exit: (side) => ({ s: side * 0.15, f: 1, up: 0.05, speed: 8.6 }), boost: 3.0, feint: 0.4, feintSide: -1, pose: 'skill',
    ball: (t, side, o) => {
      if (t < 0.45) { o.f = 0.32 - 0.6 * ss(0, 0.45, t); o.s = side * 0.12; }
      else { o.f = -0.28 + 0.9 * ss(0.45, 0.6, t); o.s = -side * 0.08; }
      o.y = 0.11;
    },
    foot: (t, side, b, o) => { o.s = b.s; o.f = b.f + (t < 0.45 ? 0.05 : -0.12); o.y = 0.13; return 1; },
    bodyYaw: () => 0,
    move: () => ({ s: 0, f: 2.2 }),
  },
  rainbow: {
    id: 'rainbow', name: 'Rainbow Flick', stars: 4, duration: 0.65, balanceCost: 0.24, cooldown: 0.5, releaseAt: 0.42,
    exit: () => ({ s: 0, f: 1, up: 0.95, speed: 8.2 }), boost: 2.2, feint: 0, feintSide: 1, pose: 'skill',
    ball: (t, side, o) => {
      const u = ss(0, 0.42, t);
      o.s = side * 0.05;
      o.f = 0.32 - 0.6 * u;
      o.y = 0.11 + 0.45 * u * u;
    },
    foot: (t, side, b, o) => {
      // rear foot rolls the ball up the back of the standing leg then flicks
      o.s = b.s; o.f = b.f - 0.04; o.y = b.y + 0.05;
      return t < 0.45 ? 1 : 0;
    },
    bodyYaw: () => 0,
    move: () => ({ s: 0, f: 1.0 }),
  },
  fakeShot: {
    id: 'fakeShot', name: 'Fake Shot → Cruyff', stars: 1, duration: 0.6, balanceCost: 0.15, cooldown: 0.35, releaseAt: 0.9,
    exit: (side) => ({ s: side * 0.95, f: -0.3, up: 0, speed: 4.8 }), boost: 1.5, feint: 1.0, feintSide: 0, pose: 'kick',
    ball: (t, side, o) => {
      const drag = ss(0.4, 0.8, t);
      o.s = side * 0.25 * drag;
      o.f = 0.38 - 0.5 * drag;
      o.y = 0.11;
    },
    foot: (t, side, b, o) => { o.s = b.s + side * 0.08; o.f = b.f + 0.04; o.y = 0.13; return t > 0.4 ? 1 : 0; },
    bodyYaw: (t, side) => side * 2.2 * ss(0.5, 0.95, t),
    move: () => ({ s: 0, f: 0.2 }),
  },
  nutmeg: {
    id: 'nutmeg', name: 'Nutmeg', stars: 3, duration: 0.45, balanceCost: 0.12, cooldown: 0.4, releaseAt: 0.25,
    exit: () => ({ s: 0, f: 1, up: 0, speed: 7.8 }), boost: 1.0, feint: 0, feintSide: 1, pose: 'skill',
    ball: (t, _side, o) => { o.s = 0; o.f = 0.35 + 0.2 * t; o.y = 0.11; },
    foot: (_t, _side, b, o) => { o.s = b.s; o.f = b.f - 0.1; o.y = 0.12; return 1; },
    bodyYaw: () => 0,
    move: (t, side) => ({ s: side * 2.6 * Math.sin(Math.min(1, t * 1.6) * Math.PI), f: 3.5 }),
  },
};

export const SKILL_LIST: SkillDef[] = Object.values(SKILLS);

export interface SkillHooks {
  applyFeint(player: Player, dirWorld: THREE.Vector3, strength: number): void;
  onNutmeg(player: Player, victim: Player): void;
  claimKinematic(ball: BallBody): void;
}

const _l: Local = { s: 0, y: 0, f: 0 };
const _fl: Local = { s: 0, y: 0, f: 0 };
const _w = new THREE.Vector3();

/** A running skill move on a player that currently owns the ball. */
export class ActiveSkill {
  t = 0;
  released = false;
  readonly yaw0: number;
  readonly origin = new THREE.Vector3();
  private feintDone = false;

  constructor(readonly def: SkillDef, readonly side: number, player: Player, readonly victim: Player | null) {
    this.yaw0 = player.yaw;
    this.origin.copy(player.pos);
  }

  /** local (s, f) → world vector */
  private toWorld(s: number, f: number, out: THREE.Vector3): THREE.Vector3 {
    const sy = Math.sin(this.yaw0), cy = Math.cos(this.yaw0);
    // forward = (sy, 0, cy); right = (-cy, 0, sy)
    return out.set(sy * f - cy * s, 0, cy * f + sy * s);
  }

  /** Returns true while active. */
  update(player: Player, ball: BallBody, dt: number, hooks: SkillHooks): boolean {
    const d = this.def;
    this.t += dt / d.duration;
    const t = Math.min(1, this.t);

    // player locomotion during the move
    const mv = d.move(t, this.side);
    this.toWorld(mv.s, mv.f, _w);
    player.vel.x += (_w.x - player.vel.x) * Math.min(1, dt * 12);
    player.vel.z += (_w.z - player.vel.z) * Math.min(1, dt * 12);
    player.bodyYaw = d.bodyYaw(t, this.side);

    // feint on nearby defenders at the move's peak
    if (!this.feintDone && t > 0.3 && d.feint > 0) {
      this.feintDone = true;
      const fs = d.feintSide === 0 ? 0 : this.side * d.feintSide;
      const dir = d.feintSide === 0 ? this.toWorld(0, 1, new THREE.Vector3()) : this.toWorld(fs, 0.2, new THREE.Vector3());
      hooks.applyFeint(player, dir.normalize(), d.feint * (0.6 + player.stats.skill * 0.1));
    }

    if (!this.released) {
      d.ball(t, this.side, _l);
      // ball follows the player's current position (moving frame)
      this.toWorld(_l.s, _l.f, _w);
      const tx = player.pos.x + _w.x, tz = player.pos.z + _w.z;
      const k = 1 - Math.exp(-28 * dt);
      ball.prevP.copy(ball.p);
      ball.p.x += (tx - ball.p.x) * k;
      ball.p.z += (tz - ball.p.z) * k;
      ball.p.y += (_l.y - ball.p.y) * k;
      ball.v.subVectors(ball.p, ball.prevP).divideScalar(dt);
      ball.w.set(0, 0, 0);
      ball.rollVisual(dt);
      hooks.claimKinematic(ball);

      if (d.foot) {
        const fw = d.foot(t, this.side, _l, _fl);
        this.toWorld(_fl.s, _fl.f, _w);
        player.footTarget.set(player.pos.x + _w.x, _fl.y, player.pos.z + _w.z);
        player.footWeight = fw;
        player.hasFootTarget = fw > 0.01;
        player.side = (_fl.s >= 0 ? 1 : -1) as 1 | -1;
      }

      if (t >= d.releaseAt) {
        this.released = true;
        player.hasFootTarget = false;
        const ex = d.exit(this.side);
        let dir: THREE.Vector3;
        if (d.id === 'nutmeg' && this.victim) {
          // through the legs: aim 2.5 m behind the victim
          dir = new THREE.Vector3().subVectors(this.victim.pos, ball.p).setY(0);
          const dist = dir.length();
          dir.normalize();
          hooks.onNutmeg(player, this.victim);
          ball.v.set(dir.x * ex.speed, 0, dir.z * ex.speed);
          ball.p.y = 0.11;
          void dist;
        } else {
          dir = this.toWorld(ex.s, ex.f, new THREE.Vector3()).normalize();
          const hs = ex.speed * Math.sqrt(1 - Math.min(0.9, ex.up * ex.up));
          ball.v.set(dir.x * hs, ex.up * ex.speed, dir.z * hs);
          if (ex.up > 0.3) ball.w.set(0, 0, 0).add(new THREE.Vector3(dir.z, 0, -dir.x).multiplyScalar(-10));
        }
        player.vel.addScaledVector(dir.setY(0).normalize(), d.boost);
        player.controlCooldown = 0.12;
      }
    } else {
      player.hasFootTarget = false;
    }

    if (this.t >= 1) {
      player.bodyYaw = 0;
      player.hasFootTarget = false;
      // face the exit direction after spins / cuts
      const ex = d.exit(this.side);
      this.toWorld(ex.s, ex.f, _w);
      if (d.id === 'fakeShot' || d.id === 'roulette') player.yaw = Math.atan2(_w.x, _w.z);
      return false;
    }
    return true;
  }
}

/** Pick a skill from a modifier + direction relative to the player. */
export function skillFromInput(
  dirLocal: { s: number; f: number } | null, button: 'pass' | 'shoot' | 'through' | 'lob' | null, doubleTap: boolean,
): SkillId | null {
  if (button === 'pass') return 'elastico';
  if (button === 'through') return 'heelToHeel';
  if (button === 'lob') return 'rainbow';
  if (button === 'shoot') return 'fakeShot';
  if (!dirLocal) return null;
  const { s, f } = dirLocal;
  if (Math.abs(f) >= Math.abs(s)) {
    if (f > 0) return doubleTap ? 'doubleStepOver' : 'stepOver';
    return 'roulette';
  }
  return 'ballRoll';
}
