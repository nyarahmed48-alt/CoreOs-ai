import * as THREE from 'three';
import { PHYS, type TurfParams } from '../config/constants';
import { clamp, smoothstep } from '../core/math';

export interface BallEnv {
  turf: TurfParams;
  /** wind velocity (m/s) */
  wind: THREE.Vector3;
}

export type ContactKind = 'ground' | 'post' | 'net' | 'board' | 'player';

export interface ContactInfo {
  kind: ContactKind;
  speed: number;
}

/** Static colliders (posts, nets, boards) act on the ball inside each substep. */
export interface BallCollider {
  collideBall(p: THREE.Vector3, v: THREE.Vector3, w: THREE.Vector3, r: number, dt: number): ContactInfo | null;
}

export interface BallState {
  p: THREE.Vector3;
  v: THREE.Vector3;
  w: THREE.Vector3;
}

const R = PHYS.BALL_RADIUS;
const M = PHYS.BALL_MASS;
const I = PHYS.BALL_INERTIA_K * M * R * R;
const HALF_RHO_A = 0.5 * PHYS.AIR_DENSITY * PHYS.BALL_AREA;

const _vr = new THREE.Vector3();
const _f = new THREE.Vector3();
const _tmp = new THREE.Vector3();
const _rc = new THREE.Vector3();
const _u = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Drag coefficient with drag-crisis transition and spin-induced extra drag. */
export function dragCoefficient(speed: number, spinParam: number): number {
  const t = smoothstep(PHYS.DRAG_CRISIS_LOW, PHYS.DRAG_CRISIS_HIGH, speed);
  return PHYS.CD_SUBCRITICAL + (PHYS.CD_SUPERCRITICAL - PHYS.CD_SUBCRITICAL) * t + 0.12 * Math.min(spinParam, 0.6);
}

/**
 * Generic rigid contact against a surface with normal n (pointing from surface
 * to ball). Handles restitution and Coulomb friction including spin transfer.
 * Returns the normal impact speed.
 */
export function resolveSphereContact(
  v: THREE.Vector3, w: THREE.Vector3, n: THREE.Vector3,
  restitution: number, friction: number,
): number {
  const vn = v.dot(n);
  if (vn >= 0) return 0;
  const jn = -(1 + restitution) * vn * M; // normal impulse magnitude
  v.addScaledVector(n, -(1 + restitution) * vn);
  // contact point relative to center
  _rc.copy(n).multiplyScalar(-R);
  // slip velocity at contact = v_t + w x rc
  _u.crossVectors(w, _rc).add(v);
  _u.addScaledVector(n, -_u.dot(n));
  const slip = _u.length();
  if (slip > 1e-5) {
    // impulse needed to stop slipping for a sphere: |u| / (1/m + r^2/I)
    const jNeeded = slip / (1 / M + (R * R) / I);
    const j = Math.min(jNeeded, friction * jn);
    _u.multiplyScalar(-j / slip); // friction impulse vector
    v.addScaledVector(_u, 1 / M);
    _tmp.crossVectors(_rc, _u).multiplyScalar(1 / I);
    w.add(_tmp);
  }
  return -vn;
}

export interface KnuckleState {
  phase1: number;
  phase2: number;
  seed: number;
}

/**
 * One integration step for the ball (semi-implicit Euler). Used by both the
 * live body and the AI/GK trajectory predictor so predictions match reality.
 */
export function integrateBall(
  s: BallState, dt: number, env: BallEnv, colliders: readonly BallCollider[],
  knuckle: KnuckleState | null, onContact: ((c: ContactInfo) => void) | null,
): void {
  const { p, v, w } = s;
  const grounded = p.y <= R + 0.004 && Math.abs(v.y) < 0.6;

  // --- Aerodynamics ---
  _vr.copy(v).sub(env.wind);
  const speed = _vr.length();
  _f.set(0, -PHYS.GRAVITY * M, 0);
  if (speed > 0.05) {
    const omega = w.length();
    const S = (R * omega) / speed;
    const cd = dragCoefficient(speed, S);
    _f.addScaledVector(_vr, -HALF_RHO_A * cd * speed);
    // Magnus: F = C_M (ω × v) with C_M chosen so that Cl = min(S, CL_MAX)
    if (omega > 0.05 && !grounded) {
      const k = S > PHYS.CL_MAX ? PHYS.CL_MAX / S : 1;
      _tmp.crossVectors(w, _vr).multiplyScalar(HALF_RHO_A * R * k);
      _f.add(_tmp);
    }
    // Knuckle: low spin + high speed → unsteady lateral vortex-shedding forces.
    if (knuckle && !grounded && omega < PHYS.KNUCKLE_SPIN && speed > PHYS.KNUCKLE_MIN_SPEED) {
      const amp = PHYS.KNUCKLE_FORCE * clamp((speed - PHYS.KNUCKLE_MIN_SPEED) / 9, 0, 1.4) ** 2 * (1 - omega / PHYS.KNUCKLE_SPIN);
      knuckle.phase1 += dt * speed * 0.21;
      knuckle.phase2 += dt * speed * 0.33;
      _e1.crossVectors(_vr, UP);
      if (_e1.lengthSq() < 1e-6) _e1.set(1, 0, 0);
      _e1.normalize();
      _e2.crossVectors(_e1, _vr).normalize();
      _f.addScaledVector(_e1, amp * Math.sin(knuckle.phase1 + knuckle.seed));
      _f.addScaledVector(_e2, amp * 0.8 * Math.sin(knuckle.phase2 + knuckle.seed * 2.3));
    }
  }

  v.addScaledVector(_f, dt / M);
  w.multiplyScalar(Math.exp(-(PHYS.SPIN_DECAY_AIR * 0.55 + 0.0032 * speed) * dt));
  p.addScaledVector(v, dt);

  // --- Turf ---
  if (p.y < R) {
    p.y = R;
    const impact = -v.y;
    if (impact > 0.35) {
      // bounce: restitution softens slightly with impact speed
      const e = env.turf.restitution * (1 - clamp((impact - 6) / 40, 0, 0.25));
      resolveSphereContact(v, w, UP, e, env.turf.friction);
      if (v.y < 0.25) v.y = 0;
      onContact?.({ kind: 'ground', speed: impact });
    } else {
      // rolling / sliding contact
      v.y = 0;
      // continuous friction drives toward rolling without slipping
      _rc.set(0, -R, 0);
      _u.crossVectors(w, _rc).add(v);
      _u.y = 0;
      const slip = _u.length();
      if (slip > 1e-4) {
        const jMax = env.turf.friction * M * PHYS.GRAVITY * dt;
        const jNeeded = slip / (1 / M + (R * R) / I);
        const j = Math.min(jMax, jNeeded);
        _u.multiplyScalar(-j / slip);
        v.addScaledVector(_u, 1 / M);
        _tmp.crossVectors(_rc, _u).multiplyScalar(1 / I);
        w.add(_tmp);
      }
      // rolling resistance
      const hs = Math.hypot(v.x, v.z);
      if (hs > 0) {
        const dec = Math.min(hs, env.turf.rolling * dt * (1 + 0.02 * hs));
        v.x -= (v.x / hs) * dec;
        v.z -= (v.z / hs) * dec;
      }
      // uneven turf: fast rolling balls occasionally bobble (not on a slick wet pitch)
      if (knuckle && hs > 5 && env.turf.name !== 'wet' && Math.random() < dt * hs * (env.turf.name === 'heavy' ? 0.16 : 0.07)) {
        v.y = 0.35 + Math.random() * 0.9 * Math.min(1, hs / 18);
        p.y = R + 0.005;
      }
      // vertical-axis spin dies quickly on grass
      w.y *= Math.exp(-env.turf.spinDamp * dt);
      w.multiplyScalar(Math.exp(-PHYS.SPIN_DECAY_GROUND * 0.1 * dt));
      if (hs < 0.03) {
        v.x = 0;
        v.z = 0;
        w.multiplyScalar(Math.exp(-6 * dt));
      }
    }
  }

  for (const c of colliders) {
    const info = c.collideBall(p, v, w, R, dt);
    if (info) onContact?.(info);
  }
}

/**
 * The match ball rigid body: position, velocity, angular velocity and visual
 * orientation, integrated with sub-steps.
 */
export class BallBody implements BallState {
  readonly p = new THREE.Vector3(0, R, 0);
  readonly v = new THREE.Vector3();
  readonly w = new THREE.Vector3();
  readonly q = new THREE.Quaternion();
  readonly prevP = new THREE.Vector3(0, R, 0);
  readonly prevQ = new THREE.Quaternion();
  readonly knuckle: KnuckleState = { phase1: 0, phase2: 0, seed: 0 };
  lastTouchTeam: 0 | 1 | -1 = -1;
  lastTouchPlayer = -1;
  /** frozen balls (held by GK / placed for set piece) don't integrate */
  frozen = false;
  private dq = new THREE.Quaternion();
  private axis = new THREE.Vector3();

  get speed(): number {
    return this.v.length();
  }

  get grounded(): boolean {
    return this.p.y <= R + 0.02 && Math.abs(this.v.y) < 0.5;
  }

  place(x: number, y: number, z: number): void {
    this.p.set(x, Math.max(R, y), z);
    this.prevP.copy(this.p);
    this.v.set(0, 0, 0);
    this.w.set(0, 0, 0);
  }

  kick(vel: THREE.Vector3, spin: THREE.Vector3, playerId: number, team: 0 | 1): void {
    this.frozen = false;
    this.v.copy(vel);
    this.w.copy(spin);
    this.lastTouchPlayer = playerId;
    this.lastTouchTeam = team;
    this.knuckle.phase1 = 0;
    this.knuckle.phase2 = 0;
    this.knuckle.seed = Math.random() * Math.PI * 2;
    if (this.p.y < R + 0.01 && vel.y > 0) this.p.y = R + 0.012;
  }

  step(dt: number, env: BallEnv, colliders: readonly BallCollider[], onContact: (c: ContactInfo) => void): void {
    this.prevP.copy(this.p);
    this.prevQ.copy(this.q);
    if (this.frozen) return;
    const n = PHYS.BALL_SUBSTEPS;
    const h = dt / n;
    for (let i = 0; i < n; i++) integrateBall(this, h, env, colliders, this.knuckle, onContact);
    // integrate visual orientation from angular velocity
    const om = this.w.length();
    if (om > 1e-4) {
      this.axis.copy(this.w).divideScalar(om);
      this.dq.setFromAxisAngle(this.axis, om * dt);
      this.q.premultiply(this.dq).normalize();
    }
  }

  /** Visual roll when the ball is moved kinematically (dribble/hold). */
  rollVisual(dt: number): void {
    const hs = Math.hypot(this.v.x, this.v.z);
    if (hs < 0.01) return;
    this.axis.set(this.v.z, 0, -this.v.x).normalize();
    this.dq.setFromAxisAngle(this.axis, (hs / R) * dt);
    this.q.premultiply(this.dq).normalize();
  }
}

/** A sampled future trajectory, used by AI interception and the goalkeeper. */
export interface TrajectorySample {
  t: number;
  p: THREE.Vector3;
  v: THREE.Vector3;
}

const _ps: BallState = { p: new THREE.Vector3(), v: new THREE.Vector3(), w: new THREE.Vector3() };

/**
 * Predict the ball's path with the full aerodynamic model (Magnus + drag
 * crisis), excluding the chaotic knuckle term (which is unpredictable by
 * design). Samples are reused between calls to avoid allocations.
 */
export function predictTrajectory(
  start: BallState, env: BallEnv, colliders: readonly BallCollider[],
  horizon: number, sampleDt: number, out: TrajectorySample[], substep = 1 / 120,
): TrajectorySample[] {
  _ps.p.copy(start.p);
  _ps.v.copy(start.v);
  _ps.w.copy(start.w);
  const count = Math.ceil(horizon / sampleDt);
  while (out.length < count) out.push({ t: 0, p: new THREE.Vector3(), v: new THREE.Vector3() });
  out.length = count;
  let t = 0;
  const per = Math.max(1, Math.round(sampleDt / substep));
  const h = sampleDt / per;
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < per; k++) integrateBall(_ps, h, env, colliders, null, null);
    t += sampleDt;
    const s = out[i]!;
    s.t = t;
    s.p.copy(_ps.p);
    s.v.copy(_ps.v);
  }
  return out;
}

/** Spin vector helper: side > 0 curls the ball to the kicker's LEFT, top > 0 is topspin. */
export function makeSpin(dirX: number, dirZ: number, side: number, top: number, out = new THREE.Vector3()): THREE.Vector3 {
  const len = Math.hypot(dirX, dirZ) || 1;
  const fx = dirX / len, fz = dirZ / len;
  // backspin axis = forward × up = (fx,0,fz) × (0,1,0) = (-fz, 0, fx)
  out.set(fz * top, side, -fx * top);
  return out;
}
