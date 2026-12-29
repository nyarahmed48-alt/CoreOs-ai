import { HALF_L, type Side } from '../physics/constants';
import type { Ball } from '../physics/ball';
import type { StrokeIntent } from '../physics/stroke';
import type { Paddle } from '../physics/world';
import { clamp, copy, len, lerp, set, v3, type V3 } from '../physics/vec';
import { BASE_Z, STANDOFF, playable, strokeOffset, type Controller } from '../game/controller';
import type { MatchSim } from '../game/matchSim';
import type { Rng } from '../game/rng';
import type { PowerKind } from '../game/power';
import { DIVE, type Effort } from '../game/send';
import { tuned, type Level } from './levels';

type Shot = Pick<StrokeIntent, 'tx' | 'tz' | 'speed' | 'top' | 'sideSpin' | 'clearance'>;

/**
 * Opponent. It sees the ball only after a human reaction delay, predicts it with the same
 * physics the game runs on, misjudges it a little, and moves with limited speed and acceleration.
 * Whether it hits the ball is decided by the physics, never by a dice roll.
 */
export class AiController implements Controller {
  maxSpeed: number;
  /** 0..1 extra tempo, used by Endless Rally as the run gets longer. */
  tempo = 0;
  level: Level;
  /** -1..1, how hard it is trying. See game/drama.ts. */
  drive = 0;
  private vel = v3();
  private target: V3;
  private contactT = -1;      // absolute sim time of the planned contact
  private seen = false;
  private reactAt = 0;
  private replanAt = 0;
  private hand = { x: 0, y: 0 };
  private bias = { x: 0, y: 0 };
  private back = 0.16;
  private struckAt = -9;
  private serveAt = 0;
  private servePlan = 0;
  private sway: number;
  private home = { x: 0, y: 1 };
  private closing = 0;

  constructor(readonly side: Side, private base: Level, private rng: Rng) {
    this.level = base; const level = base;
    this.maxSpeed = level.maxSpeed;
    this.target = v3(0, 1, side * BASE_Z);
    this.sway = rng.range(0, 10);
  }

  setDrive(d: number): void { this.drive = d; this.level = tuned(this.base, d); this.maxSpeed = this.level.maxSpeed; }

  power(): PowerKind {
    switch (this.level.style) {
      case 'defender': return 'ghost';
      case 'spinner': return 'curve';
      case 'attacker': return 'fire';
      default: return (['fire', 'curve', 'ghost'] as const)[Math.floor(this.rng.next() * 3)];
    }
  }

  private dove = false;
  /** After a dive it uses your pace against you. */
  effort(): Effort { const e = this.ownEffort(); return this.dove ? { ...e, p: e.p + 0.3 + 1.4 * Math.max(0, (this.level.read ?? 0) - 0.4), down: false } : e; }
  private ownEffort(): Effort {
    const r = this.rng, s = r.sign();
    switch (this.level.style) {
      case 'defender': return { p: r.range(0, 0.4), c: s * r.range(0, 0.5), down: r.chance(0.2) };
      case 'spinner': return { p: r.range(0.1, 0.7), c: s * r.range(0.6, 1), down: false };
      case 'attacker': return { p: r.range(0.4, 0.8), c: s * r.range(0, 0.4), down: false };
      default: return { p: r.range(0.4, 0.95), c: s * r.range(0.1, 0.9), down: r.chance(0.1) };
    }
  }

  onServeReady(sim: MatchSim): void {
    this.serveAt = sim.time + this.rng.range(0.9, 1.5);
    this.servePlan = 0;
    this.home.x = this.rng.range(-0.35, 0.35);
    this.contactT = -1;
  }

  onStruck(sim: MatchSim, by: Side): void {
    this.seen = false;
    if (by === this.side) {
      this.contactT = -1;
      this.struckAt = sim.time;
      this.home.x = clamp(this.target.x * 0.25 + this.rng.range(-0.1, 0.1), -0.3, 0.3);
      this.home.y = this.rng.range(0.96, 1.06);
      return;
    }
    if (sim.full) { // some big hits get read off your swing: an early start and a dive
      this.level = tuned(this.base, this.drive);
      this.dove = len(sim.ball.vel) > 20 && this.rng.chance((this.level.read ?? 0) * (1 + 0.3 * this.drive));
      if (this.dove) this.level = { ...this.level, reaction: 0.03, maxSpeed: DIVE, accel: 230, seeNoise: 0.03, handNoise: 0.016 };
      this.maxSpeed = this.level.maxSpeed;
    }
    this.reactAt = sim.time + this.level.reaction * this.rng.range(0.85, 1.25);
    this.replanAt = this.reactAt;
    const l = this.level;
    this.hand.x = this.rng.gauss() * l.handNoise; this.hand.y = this.rng.gauss() * l.handNoise;
    const lost = sim.hot === 'ghost' ? 2.6 : 1; // it cannot see a ghost ball any better than you can
    if (lost > 1) { this.reactAt += 0.1; this.replanAt = this.reactAt; }
    this.bias.x = this.rng.gauss() * l.seeNoise * lost; this.bias.y = this.rng.gauss() * l.seeNoise * 0.6 * lost;
  }

  update(sim: MatchSim, dt: number, pos: V3, normal: V3): void {
    const t = sim.time, s = this.side;
    let wx = this.home.x + Math.sin(t * 1.3 + this.sway) * 0.035;
    let wy = this.home.y + Math.sin(t * 2.1 + this.sway * 2) * 0.018;
    let wz = BASE_Z + 0.06 + Math.sin(t * 0.9 + this.sway) * 0.03;
    let open = 0;

    if (sim.server === s && (sim.phase === 'serve' || sim.phase === 'toss')) {
      if (sim.phase === 'serve' && t > this.serveAt) sim.toss();
      if (sim.phase === 'toss') {
        const b = sim.ball;
        if (!this.servePlan && b.vel.y < 0 && b.vel.y < -0.8) this.servePlan = t + 0.16;
        if (this.servePlan) {
          const r = Math.max(0, this.servePlan - t);
          wx = b.pos.x; wy = b.pos.y + b.vel.y * r - 4.9 * r * r;
          wz = b.pos.z * s + STANDOFF + strokeOffset(this.servePlan - t, 0.14);
          this.vel = v3();
          this.follow(pos, wx, wy, wz * s, dt, 4.5);
          set(normal, 0, 0, -s);
          return;
        }
        wx = b.pos.x; wy = 1.08; wz = b.pos.z * s + 0.16;
      }
    } else if (sim.live && sim.receiver === s && sim.arc) {
      if (t >= this.reactAt && t >= this.replanAt) this.plan(sim, t);
      if (this.contactT > 0 && this.seen) {
        const rem = this.contactT - t;
        wx = this.target.x; wy = this.target.y;
        wz = this.target.z * s + STANDOFF + strokeOffset(rem, this.back);
        open = 1;
        if (rem < -0.2) this.contactT = -1;
      }
    } else if (t - this.struckAt < 0.22) {
      // Follow through: the paddle carries on forward and up, as an arm would.
      const f = (t - this.struckAt) / 0.22;
      wx = pos.x; wy = pos.y + 0.12 * (1 - f); wz = pos.z * s - 0.1 * (1 - f);
    }
    this.move(pos, wx, wy, wz * s, dt);
    this.closing = lerp(this.closing, open, 1 - Math.exp(-dt * 10));
    const tilt = clamp(this.vel.y * 0.08, -0.3, 0.3);
    set(normal, clamp(-pos.x * 0.35, -0.4, 0.4), 0.04 - tilt - this.closing * 0.05, -s);
  }

  private follow(pos: V3, x: number, y: number, z: number, dt: number, max: number): void {
    const k = 1 - Math.exp(-dt * 140);
    const dx = (x - pos.x) * k, dy = (y - pos.y) * k, dz = (z - pos.z) * k;
    const d = Math.hypot(dx, dy, dz), m = max * dt;
    const f = d > m ? m / d : 1;
    pos.x += dx * f; pos.y += dy * f; pos.z += dz * f;
  }

  /** Second-order arm: accelerates, overshoots slightly, never exceeds its limits. */
  private move(pos: V3, x: number, y: number, z: number, dt: number): void {
    const l = this.level, w = 17;
    let ax = (x - pos.x) * w * w - 1.75 * w * this.vel.x;
    let ay = (y - pos.y) * w * w - 1.75 * w * this.vel.y;
    let az = (z - pos.z) * w * w * 2.2 - 2.6 * w * this.vel.z;
    const a = Math.hypot(ax, ay, az), amax = l.accel * (this.contactT > 0 ? 1.4 : 0.6);
    if (a > amax) { const k = amax / a; ax *= k; ay *= k; az *= k; }
    this.vel.x += ax * dt; this.vel.y += ay * dt; this.vel.z += az * dt;
    const v = len(this.vel);
    if (v > l.maxSpeed) { const k = l.maxSpeed / v; this.vel.x *= k; this.vel.y *= k; this.vel.z *= k; }
    pos.x += this.vel.x * dt; pos.y += this.vel.y * dt; pos.z += this.vel.z * dt;
  }

  private plan(sim: MatchSim, t: number): void {
    const arc = sim.arc!.arc, s = this.side;
    if (!arc.length) { this.replanAt = t + 0.05; return; }
    const attack = this.level.style === 'attacker' || this.level.style === 'all-rounder';
    let best = -1, bestCost = Infinity;
    const me = sim.paddle(s).pos;
    for (let i = 0; i < arc.length; i += 2) {
      const a = arc[i];
      const abs = sim.arcTime + a.t;
      if (abs < t + 0.03 || !playable(a, s)) continue;
      const need = Math.hypot(a.pos.x - me.x, a.pos.y - me.y) / this.level.maxSpeed;
      const late = Math.max(0, need + 0.1 - (abs - t));
      const comfy = attack ? Math.abs(a.pos.y - 1.12) : Math.abs(a.pos.y - 1.0);
      const cost = comfy + Math.abs(a.pos.z * s - BASE_Z) * 0.55 + late * 3;
      if (cost < bestCost) { bestCost = cost; best = i; }
    }
    if (best < 0) { this.replanAt = t + 0.05; return; }
    const a = arc[best];
    const rem = sim.arcTime + a.t - t;
    this.seen = true;
    this.contactT = sim.arcTime + a.t;
    copy(this.target, a.pos);
    // Judgement gets better as the ball gets closer; spin it cannot read makes it worse.
    const spin = len(sim.ball.spin) / 400;
    const n = rem * (1 + spin * (1 - this.level.readSpin) * 2.5);
    this.target.x += this.bias.x * n + this.hand.x;
    this.target.y += this.bias.y * n + this.hand.y;
    this.back = attack && a.pos.y > 1.05 ? 0.24 : 0.14;
    this.replanAt = t + 0.11;
  }

  intent(sim: MatchSim, ball: Ball, paddle: Paddle): StrokeIntent {
    const l = this.level, r = this.rng, d = -this.side;
    const serve = sim.phase === 'toss';
    const shot = serve ? this.serveShot() : this.chooseShot(sim, ball);
    const inSpeed = len(ball.vel), inSpin = len(ball.spin);
    const stretch = clamp(len(paddle.vel) / l.maxSpeed, 0, 1);
    let k = l.strokeNoise;
    // Long rallies tire everyone: they get faster and looser until someone cracks.
    const long = sim.format === 'match' ? clamp((sim.rally - 10) / 14, 0, 2) : 0;
    shot.speed *= 1 + 0.16 * long; k *= 1 + 0.9 * long;
    if (serve) k *= 0.9;
    else k *= 1 + l.pressure * Math.max(0, inSpeed - 5) + (1 - l.readSpin) * (inSpin / 300) + stretch * 0.35 + Math.max(0, shot.speed - 8) * 0.05;
    return {
      ...shot, tz: shot.tz * d, tx: clamp(shot.tx, -0.66, 0.66), swing: v3(), assist: 1, serve,
      error: { speed: r.gauss() * k * 0.9, up: r.gauss() * k, side: r.gauss() * k * 1.1 },
    };
  }

  private serveShot(): Shot {
    const r = this.rng;
    switch (this.level.style) {
      case 'defender': return { tx: r.range(-0.3, 0.3), tz: 0.85, speed: 4.6, top: 0, sideSpin: 0, clearance: 0.06 };
      case 'spinner': return { tx: r.range(-0.5, 0.5), tz: r.range(0.6, 1), speed: 5, top: r.range(-200, 200), sideSpin: r.sign() * r.range(100, 260), clearance: 0.05 };
      case 'attacker': return { tx: r.range(-0.55, 0.55), tz: 1.1, speed: 7, top: 160, sideSpin: 0, clearance: 0.04 };
      default: return { tx: r.sign() * r.range(0.2, 0.6), tz: r.range(0.55, 1.15), speed: r.range(5, 7), top: r.range(-220, 220), sideSpin: r.range(-220, 220), clearance: 0.04 };
    }
  }

  /** How hard it is trying also shows in how bold the shots are. */
  private chooseShot(sim: MatchSim, ball: Ball): Shot {
    const s = this.pickShot(sim, ball), d = this.drive;
    if (!d || sim.format !== 'match') return s;
    return d > 0 ? { ...s, tx: s.tx * (1 + 0.4 * d), speed: s.speed * (1 + (this.level.style === 'defender' ? 0.6 : 0.15) * d), clearance: s.clearance * (1 - 0.4 * d) } : { ...s, tx: s.tx * (1 + 0.5 * d), speed: s.speed * (1 + 0.22 * d) };
  }

  /** Picks a shot in the level's own style, given how good the ball is. */
  private pickShot(sim: MatchSim, ball: Ball): Shot {
    const r = this.rng, y = ball.pos.y;
    const you = sim.paddle(this.side === 1 ? -1 : 1).pos;
    const away = you.x > 0 ? -1 : 1;
    const high = y > 1.06 && ball.pos.z * this.side < HALF_L + 0.6;
    if (sim.format === 'endless') {
      const q = clamp(this.tempo, 0, 1);
      return { tx: r.range(-0.2 - 0.38 * q, 0.2 + 0.38 * q), tz: r.range(0.8, 0.95 + 0.15 * q), speed: 4.8 + 4 * q, top: 60 + r.range(-60, 220) * q, sideSpin: r.range(-220, 220) * q, clearance: 0.13 - 0.07 * q };
    }
    switch (this.level.style) {
      case 'defender': {
        const chop = r.chance(0.35);
        return { tx: r.range(-0.42, 0.42), tz: r.range(0.72, 1), speed: r.range(4.3, 5), top: chop ? -130 : 30, sideSpin: 0, clearance: 0.14 };
      }
      case 'spinner': {
        const m = r.next();
        if (m < 0.45) return { tx: r.range(-0.6, 0.6), tz: r.range(0.88, 1.12), speed: r.range(7, 8.4), top: r.range(260, 400), sideSpin: 0, clearance: 0.1 };
        if (m < 0.75) return { tx: r.range(-0.4, 0.4), tz: r.range(0.75, 1), speed: r.range(5, 6), top: r.range(-300, -180), sideSpin: 0, clearance: 0.05 };
        const s = r.sign();
        return { tx: s * r.range(0.1, 0.55), tz: r.range(0.85, 1.08), speed: r.range(6.2, 7.6), top: 90, sideSpin: s * r.range(240, 350), clearance: 0.08 };
      }
      case 'attacker': {
        if (high && r.chance(0.7)) return { tx: away * r.range(0.2, 0.58), tz: r.range(0.9, 1.12), speed: r.range(12, 15), top: 130, sideSpin: 0, clearance: 0.03 };
        return { tx: r.range(-0.55, 0.55), tz: r.range(0.9, 1.12), speed: r.range(7.5, 9.5), top: r.range(150, 280), sideSpin: 0, clearance: 0.05 };
      }
      default: {
        if (high && r.chance(0.75)) return { tx: away * r.range(0.3, 0.62), tz: r.range(0.9, 1.15), speed: r.range(13, 17), top: 160, sideSpin: 0, clearance: 0.025 };
        const m = r.next();
        if (m < 0.55) return { tx: away * r.range(0.1, 0.6), tz: r.range(0.9, 1.15), speed: r.range(8, 10.5), top: r.range(260, 420), sideSpin: r.range(-120, 120), clearance: 0.05 };
        if (m < 0.75) return { tx: away * r.range(0, 0.55), tz: r.range(0.45, 0.7), speed: 5, top: r.range(-320, -200), sideSpin: 0, clearance: 0.035 };
        return { tx: away * r.range(0.2, 0.6), tz: r.range(0.85, 1.1), speed: r.range(7, 9), top: 160, sideSpin: r.sign() * r.range(200, 340), clearance: 0.05 };
      }
    }
  }
}
