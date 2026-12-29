import { HALF_W, TABLE_H, type Side } from '../physics/constants';
import type { Ball } from '../physics/ball';
import type { StrokeIntent } from '../physics/stroke';
import type { Sample } from '../physics/predict';
import { clamp, copy, lerp, v3, type V3 } from '../physics/vec';
import { BASE_Z, STANDOFF, playable, strokeOffset, type Controller } from '../game/controller';
import type { MatchSim } from '../game/matchSim';
import type { PowerKind } from '../game/power';
import { effortFromFlick, type Effort } from '../game/send';
import type { LevelId } from '../ai/levels';

export interface Assist {
  /** How far the paddle will reach on its own to meet the ball, metres. */
  zone: number;
  /** Aim assist strength: 1 = always lands. */
  aim: number;
  /** Neutral shot speed, m/s. */
  pace: number;
  /** Show landing marker and contact ring. */
  marker: boolean;
}

export const ASSIST: Record<LevelId, Assist> = {
  easy: { zone: 0.42, aim: 0.97, pace: 5.4, marker: true },
  medium: { zone: 0.3, aim: 0.93, pace: 6, marker: false },
  hard: { zone: 0.22, aim: 0.925, pace: 6.8, marker: false },
  pro: { zone: 0.17, aim: 0.93, pace: 7.2, marker: false },
};

export const REACH_X = 1.25;
export const REACH_Y: [number, number] = [0.72, 1.6];

interface Mark { t: number; x: number; y: number }

/**
 * Turns pointer movement into a paddle. The pointer sets where the paddle is (1:1);
 * how fast it is moving at contact sets the shot. Reaching forward and back is automatic.
 */
export class PlayerController implements Controller {
  readonly side: Side = 1;
  maxSpeed = 16;
  assist: Assist;
  /** Where the pointer is, on the paddle plane. */
  aim = { x: 0.15, y: 1.02 };
  /** Latest planned contact, for the on-table guides. */
  plan: { t: number; pos: V3; inZone: boolean } | null = null;
  lastFlick = { x: 0, y: 0 };

  private smooth = { x: 0.15, y: 1.02 };
  private pull = v3();
  private trail: Mark[] = [];
  private held = false;
  private tossed = false;
  private released = false;
  private serveT = 0;
  private wantToss = false;
  private struckAt = -9;
  private flickBoost: { x: number; y: number; until: number } | null = null;
  private tilt = { x: 0, y: 0 };
  private now = 0;

  constructor(assist: Assist) { this.assist = assist; }

  /** Pointer position on the paddle plane, in metres. */
  point(x: number, y: number): void {
    this.aim.x = clamp(x, -REACH_X, REACH_X);
    this.aim.y = clamp(y, REACH_Y[0], REACH_Y[1]);
  }
  press(): void { this.held = true; this.released = false; this.wantToss = true; }
  release(): void { this.held = false; this.released = true; this.wantToss = false; }
  /** Toss without holding (keyboard): the serve then goes by itself unless a flick shapes it. */
  queueToss(): void { this.wantToss = true; }
  /** Keyboard and tutorial helper: behaves like a flick of this speed. */
  flick(x: number, y: number): void { this.flickBoost = { x, y, until: this.now + 0.4 }; }

  onServeReady(): void { this.tossed = false; this.serveT = 0; this.released = false; this.wantToss = false; }
  onStruck(sim: MatchSim, by: Side): void { if (by === 1) { this.struckAt = sim.time; this.plan = null; } }

  /** Fastest hand movement in the last moments, m/s. Forgives a flick that comes slightly early. */
  private readFlick(window: number): { x: number; y: number; m: number } {
    if (this.flickBoost && this.now < this.flickBoost.until) {
      const f = this.flickBoost; return { x: f.x, y: f.y, m: Math.hypot(f.x, f.y) };
    }
    const tr = this.trail;
    let best = { x: 0, y: 0, m: 0 };
    let j = tr.length - 1;
    for (let i = tr.length - 1; i >= 0 && this.now - tr[i].t < window; i--) {
      while (j > 0 && tr[i].t - tr[j].t < 0.045) j--;
      const dt = tr[i].t - tr[j].t;
      if (dt < 0.03) continue;
      const x = (tr[i].x - tr[j].x) / dt, y = (tr[i].y - tr[j].y) / dt;
      const m = Math.hypot(x, y);
      if (m > best.m) best = { x, y, m };
    }
    return best;
  }

  update(sim: MatchSim, dt: number, pos: V3, normal: V3): void {
    this.now = sim.time;
    const k = 1 - Math.exp(-dt / 0.016);
    this.smooth.x += (this.aim.x - this.smooth.x) * k;
    this.smooth.y += (this.aim.y - this.smooth.y) * k;
    const last = this.trail[this.trail.length - 1];
    if (!last || sim.time - last.t > 0.006) {
      this.trail.push({ t: sim.time, x: this.smooth.x, y: this.smooth.y });
      if (this.trail.length > 60) this.trail.shift();
    }

    if (sim.server === 1 && (sim.phase === 'serve' || sim.phase === 'toss')) { this.updateServe(sim, pos, normal); return; }

    let wz = BASE_Z;
    let px = 0, py = 0, s = 0;
    const active = sim.live && sim.receiver === 1 && sim.arc;
    if (active) this.updatePlan(sim);
    if (active && this.plan) {
      const rem = this.plan.t - sim.time;
      const dx = this.plan.pos.x - this.smooth.x, dy = this.plan.pos.y - this.smooth.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      const f = Math.min(1, this.assist.zone / d);
      s = clamp((0.34 - rem) / 0.28, 0, 1); s = s * s * (3 - 2 * s);
      px = dx * f * s; py = dy * f * s;
      const swing = this.readFlick(0.1).m;
      wz = this.plan.pos.z + STANDOFF + strokeOffset(rem, 0.13 + clamp(swing * 0.02, 0, 0.14));
      const near = clamp((0.6 - rem) / 0.4, 0, 1);
      wz = lerp(BASE_Z + 0.05, wz, near);
    } else {
      this.plan = null;
      const since = sim.time - this.struckAt;
      if (since < 0.16) wz = pos.z - 0.9 * dt * (1 - since / 0.16) / 0.02;
    }
    // The helping offset eases in towards contact and eases out after it.
    const q = 1 - Math.exp(-dt / (s > 0 ? 0.008 : 0.07));
    this.pull.x += (px - this.pull.x) * q; this.pull.y += (py - this.pull.y) * q;
    pos.x = this.smooth.x + this.pull.x;
    pos.y = this.smooth.y + this.pull.y;
    pos.z += (wz - pos.z) * (1 - Math.exp(-dt / (s > 0.4 ? 0.004 : 0.05)));
    this.face(normal, pos, dt);
  }

  private face(normal: V3, pos: V3, dt: number): void {
    const f = this.readFlick(0.08);
    const k = 1 - Math.exp(-dt / 0.05);
    this.tilt.y += (clamp(f.y * 0.09, -0.6, 0.55) - this.tilt.y) * k;
    this.tilt.x += (clamp(f.x * 0.06, -0.45, 0.45) - this.tilt.x) * k;
    // Closed face (looking down) when brushing up, open face when brushing down.
    normal.x = clamp(-pos.x * 0.22, -0.3, 0.3) - this.tilt.x; normal.y = 0.06 - this.tilt.y; normal.z = -1;
  }

  private updatePlan(sim: MatchSim): void {
    if (this.plan && this.plan.t - sim.time < 0.09) return; // committed
    const arc = sim.arc!.arc;
    let best: Sample | null = null, bestCost = Infinity;
    for (let i = 0; i < arc.length; i += 2) {
      const a = arc[i];
      if (sim.arcTime + a.t < sim.time + 0.03 || !playable(a, 1)) continue;
      const cost = Math.abs(a.pos.y - this.smooth.y) + Math.abs(a.pos.z - BASE_Z) * 0.5 + (a.pos.z > BASE_Z + 0.5 ? 0.3 : 0);
      if (cost < bestCost) { bestCost = cost; best = a; }
    }
    if (!best) { this.plan = null; return; }
    if (!this.plan) this.plan = { t: 0, pos: v3(), inZone: false };
    this.plan.t = sim.arcTime + best.t;
    copy(this.plan.pos, best.pos);
    this.plan.inZone = Math.hypot(best.pos.x - this.smooth.x, best.pos.y - this.smooth.y) < this.assist.zone + 0.09;
  }

  private updateServe(sim: MatchSim, pos: V3, normal: V3): void {
    const b = sim.ball;
    this.plan = null;
    if (sim.phase === 'serve') {
      this.tossed = false; this.serveT = 0;
      pos.x += (clamp(this.smooth.x, -HALF_W, HALF_W) - pos.x) * 0.06;
      pos.y += (clamp(this.smooth.y, 0.9, 1.1) - pos.y) * 0.06;
      pos.z += (BASE_Z + 0.02 - pos.z) * 0.05;
      normal.x = 0; normal.y = 0.05; normal.z = -1;
      if ((this.wantToss && sim.phaseTime > 0.25) || (this.held && sim.phaseTime > 0.8)) { this.wantToss = false; sim.toss(); this.tossed = true; this.trail.length = 0; }
      return;
    }
    if (!this.tossed) return;
    const age = sim.phaseTime;
    if (!this.serveT && age > 0.1) {
      const f = this.readFlick(0.09);
      if (f.m > 1.5) { this.serveT = sim.time + 0.07; this.lastFlick = { x: f.x, y: f.y }; }
      else if ((this.released || !this.held) && b.vel.y < 0 && b.pos.y < 1.2) { this.serveT = sim.time + 0.07; this.lastFlick = { x: 0, y: 0 }; }
    }
    if (this.serveT) {
      // Meet the ball in the air, wherever the toss has it.
      const r = this.serveT - sim.time, tr = Math.max(0, r);
      const bx = b.pos.x, by = b.pos.y + b.vel.y * tr - 4.9 * tr * tr;
      const q = clamp(1 - r / 0.07, 0, 1), g = 0.02 + q * q * 0.6;
      pos.x += (bx - pos.x) * g; pos.y += (by - pos.y) * g;
      const zt = b.pos.z + STANDOFF + strokeOffset(r, 0.08);
      pos.z += (zt - pos.z) * g;
      normal.x = 0; normal.y = 0; normal.z = -1;
    } else {
      pos.x += (b.pos.x + 0.02 - pos.x) * 0.05;
      pos.y += (1.0 - pos.y) * 0.03;
    }
  }

  /** Where the ball would land if struck from here without a flick. */
  preview(): { x: number; z: number } | null {
    if (!this.plan) return null;
    const i = shotFromFlick(0, 0, this.plan.pos, this.smooth, this.assist, false); return { x: i.tx, z: i.tz };
  }

  /** The flick picks the special: sideways curves, down vanishes, anything else burns. */
  power(): PowerKind {
    const f = this.lastFlick;
    return Math.abs(f.x) > 1.5 && Math.abs(f.x) > Math.abs(f.y) ? 'curve' : f.y < -1.1 ? 'ghost' : 'fire';
  }

  effort(): Effort { return effortFromFlick(this.lastFlick.x, this.lastFlick.y); }

  intent(sim: MatchSim, ball: Ball): StrokeIntent {
    const serve = sim.phase === 'toss';
    const f = serve ? { ...this.lastFlick, m: Math.hypot(this.lastFlick.x, this.lastFlick.y) } : this.readFlick(0.17);
    this.lastFlick = { x: f.x, y: f.y };
    this.flickBoost = null;
    const it = shotFromFlick(f.x, f.y, ball.pos, this.smooth, this.assist, serve);
    return it;
  }
}

/** The control scheme in one place: what a hand movement at contact means. */
export function shotFromFlick(fx: number, fy: number, ball: V3, hand: { x: number; y: number }, a: Assist, serve: boolean): StrokeIntent {
  const m = Math.hypot(fx, fy);
  const power = clamp((m - 1.4) / 5.2, 0, 1);
  // Moving sideways to reach the ball should not count as a hook, so small lateral speeds are ignored.
  const lat = Math.sign(fx) * Math.max(0, Math.abs(fx) - 1.5);
  const high = clamp((ball.y - 0.98) / 0.3, 0, 1);
  const sideSpin = clamp(lat / 4, -1, 1) * 340;
  // Meeting the ball off-centre steers it a little; a sideways flick steers it more.
  const steer = clamp((ball.x - hand.x) * 0.9, -0.36, 0.36) + clamp(lat * 0.1, -0.42, 0.42) - ball.x * 0.18;
  let top = 60, speed = a.pace, tz = -0.92, clearance = lerp(0.07, 0.11, a.aim);
  if (fy < -1.1 && !(high > 0.35 && m > 4.5)) {
    // Down: chop.
    top = -clamp(-fy / 5, 0.25, 1) * 340;
    speed = 4.4 + power * 1.8; tz = -0.58 - power * 0.42; clearance = 0.045; // a soft chop drops short, a firm one goes deep
  } else {
    top = 60 + clamp((fy - 0.5) / 5, 0, 1) * 390;
    if (fy < 0) top = 90; // slam from above
    speed = a.pace + power * 5 + power * high * 7;
    tz = -0.92 - power * 0.17;
    clearance = lerp(clearance, 0.035, power);
  }
  if (serve) { speed = 5.2 + power * 2.8; top *= 0.7; tz = -0.85 - power * 0.2; }
  const sw = Math.max(0, m - 1) / (m || 1);
  const aim = clamp(a.aim - power * (1 - a.aim) * 0.35, 0, 1);
  return {
    tx: clamp(steer, -0.6, 0.6), tz, speed, top, sideSpin: serve ? sideSpin * 0.7 : sideSpin, clearance,
    swing: v3(clamp(fx * sw, -7, 7) * 0.6, clamp(fy * sw, -7, 7) * 0.6, 0),
    assist: serve ? Math.max(aim, 0.96) : aim, serve,
  };
}

export { TABLE_H };
