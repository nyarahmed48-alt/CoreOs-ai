import { BALL_R, DT, HALF_L, TABLE_H, other, type Side } from '../physics/constants';
import { cloneBall, copyBall, makeBall, type Ball } from '../physics/ball';
import { World, makePaddle, type HitEvent, type Paddle } from '../physics/world';
import { predict, type Prediction } from '../physics/predict';
import { solveLaunch } from '../physics/aim';
import { spinVector, stroke, topspinOf } from '../physics/stroke';
import { clone, copy, len, norm, v3, type V3 } from '../physics/vec';
import { Referee, type Reason, type Verdict } from '../rules/referee';
import { Score } from '../rules/score';
import type { Controller } from './controller';
import { specialShot, type PowerKind, type PowerMeter } from './power';
import { Rng } from './rng';
import { SEND_CAP, bendOf, fullShot, sendKind, type Effort } from './send';

export type Format = 'match' | 'endless' | 'target' | 'tutorial' | 'practice';
export type Phase = 'serve' | 'toss' | 'rally' | 'dead' | 'over' | 'idle';
export type SpinKind = 'topspin' | 'backspin' | 'sidespin' | 'flat';

export type GameEvent =
  | { type: 'contact'; hit: HitEvent; live: boolean }
  | { type: 'stroke'; side: Side; kmh: number; smash: boolean; spin: SpinKind; rps: number; serve: boolean; pos: V3; rally: number; power: PowerKind | null; push: number; bend: number }
  | { type: 'serveReady'; side: Side }
  | { type: 'toss'; side: Side }
  | { type: 'caught' }
  | { type: 'point'; winner: Side; reason: Reason; rally: number; lastSmash: boolean; ace: boolean; power: PowerKind | null }
  | { type: 'let' }
  | { type: 'feed' }
  | { type: 'gameOver'; winner: Side | null };

export interface SideStats { points: number; winners: number; smashes: number; aces: number; fastest: number; bend: number; topspin: number; backspin: number; sidespin: number; errors: number; servePoints: number; serves: number }
const sideStats = (): SideStats => ({ points: 0, winners: 0, smashes: 0, aces: 0, fastest: 0, bend: 0, topspin: 0, backspin: 0, sidespin: 0, errors: 0, servePoints: 0, serves: 0 });

export interface MatchStats { rallies: number; hits: number; longest: number; lets: number; stuck: number; seconds: number; you: SideStats; them: SideStats }

export const HOLD_OFFSET = v3(-0.02, 0.05, 0.17);
export const FEED_POS = v3(0, 1.02, -1.62);

/**
 * The complete game without any rendering: physics, paddles, referee, score.
 * The browser, the tests and the AI-vs-AI simulations all run this same class.
 */
export class MatchSim {
  readonly world = new World();
  readonly ball: Ball = makeBall(v3(0, 1, 1.4));
  readonly prevBall: Ball = makeBall(v3(0, 1, 1.4));
  readonly paddles: [Paddle, Paddle] = [makePaddle(1), makePaddle(-1)];
  readonly prevPaddle: [V3, V3] = [v3(), v3()];
  readonly referee = new Referee();
  score: Score;
  phase: Phase = 'idle';
  time = 0;
  phaseTime = 0;
  server: Side = 1;
  /** Player hits in a row for the current rally / endless run. */
  rally = 0;
  events: GameEvent[] = [];
  /** Where the live ball will be playable for its receiver. Times are absolute sim times. */
  arc: Prediction | null = null;
  arcTime = 0;
  arcSide: Side = 1;
  readonly stats: MatchStats = { rallies: 0, hits: 0, longest: 0, lets: 0, stuck: 0, seconds: 0, you: sideStats(), them: sideStats() };
  opponentActive = true;
  /** Set false to stop the sim from starting the next rally by itself (tutorial). */
  autoNext = true;
  feedDelay = 0.75;
  feed: () => { x: number; z: number; speed: number; top: number; side: number } = () => ({ x: this.rng.range(-0.4, 0.4), z: 0.85, speed: 4.6, top: 40, side: 0 });
  deadTime = 1.7;
  /** Set for Arcade matches only. */
  power: PowerMeter | null = null;
  /** Full Send: every hit is played flat out. */
  full = false;
  /** Special in flight right now, in either of those modes. */
  hot: PowerKind | null = null;

  private quiet = 0;
  private tossY = 1;
  private hits: HitEvent[] = [];
  private lastStroke: { side: Side; smash: boolean; power: PowerKind | null } | null = null;
  private wantPos = v3();
  private wantN = v3();

  constructor(readonly format: Format, readonly controllers: [Controller, Controller], readonly rng = new Rng(), firstServer: Side = 1) {
    this.score = new Score(firstServer);
    this.world.paddles = [...this.paddles];
    this.world.onPaddle = (p, b, n) => this.strike(p, b, n);
    if (format === 'target' || format === 'tutorial' || format === 'practice') this.setOpponentActive(false);
  }

  setOpponentActive(on: boolean): void {
    this.opponentActive = on;
    this.world.paddles = on ? [...this.paddles] : [this.paddles[0]];
  }

  paddle(side: Side): Paddle { return this.paddles[side === 1 ? 0 : 1]; }
  ctrl(side: Side): Controller { return this.controllers[side === 1 ? 0 : 1]; }

  /** True while a point is being played. */
  get live(): boolean { return this.phase === 'rally' && !this.referee.verdict; }
  /** The side the live ball is travelling to. */
  get receiver(): Side { return other(this.referee.hitter); }

  start(): void { if (this.usesServe) this.readyServe(); else this.nextFeed(); }

  get usesServe(): boolean { return this.format === 'match' || this.format === 'endless'; }

  readyServe(side?: Side): void {
    this.server = side ?? (this.format === 'endless' ? -1 : this.score.server);
    this.setPhase('serve');
    this.arc = null;
    this.referee.verdict = null;
    if (this.format !== 'endless') this.rally = 0;
    this.lastStroke = null;
    this.holdBall();
    copyBall(this.prevBall, this.ball);
    this.ctrl(this.server).onServeReady(this);
    this.events.push({ type: 'serveReady', side: this.server });
  }

  /** Server throws the ball up; it then flies under normal physics until it is struck or caught. */
  toss(): void {
    if (this.phase !== 'serve') return;
    this.setPhase('toss');
    this.tossY = this.ball.pos.y;
    this.ball.vel = v3(0, 2.75, 0);
    this.ball.spin = v3();
    this.paddle(this.server).cooldown = 0.1;
    this.events.push({ type: 'toss', side: this.server });
  }

  /** Machine feed: a legal shot onto the player's side without a serve. */
  nextFeed(): void {
    const f = this.feed();
    const spin = spinVector(-1, f.top, f.side);
    this.ball.pos = clone(FEED_POS); this.ball.spin = spin;
    this.ball.vel = solveLaunch({ from: FEED_POS, spin, tx: f.x, tz: f.z, speed: f.speed, clearance: 0.12, side: -1 }).v;
    copyBall(this.prevBall, this.ball);
    this.referee.startFeed(-1);
    this.lastStroke = null;
    this.setPhase('rally');
    this.refreshArc();
    this.events.push({ type: 'feed' });
    this.ctrl(1).onStruck(this, -1);
  }

  step(): void {
    const dt = DT;
    this.time += dt; this.phaseTime += dt;
    if (this.phase !== 'over' && this.phase !== 'idle') this.stats.seconds += dt;
    copyBall(this.prevBall, this.ball);

    for (let i = 0; i < 2; i++) {
      const p = this.paddles[i], c = this.controllers[i];
      copy(this.prevPaddle[i], p.pos);
      if (i === 1 && !this.opponentActive) continue;
      copy(this.wantPos, p.pos); copy(this.wantN, p.normal);
      c.update(this, dt, this.wantPos, this.wantN);
      const v = p.vel;
      v.x = (this.wantPos.x - p.pos.x) / dt; v.y = (this.wantPos.y - p.pos.y) / dt; v.z = (this.wantPos.z - p.pos.z) / dt;
      const s = len(v);
      if (s > c.maxSpeed) { const k = c.maxSpeed / s; v.x *= k; v.y *= k; v.z *= k; }
      copy(p.normal, norm(this.wantN));
    }

    if (this.phase === 'serve') {
      for (const p of this.world.paddles) { p.pos.x += p.vel.x * dt; p.pos.y += p.vel.y * dt; p.pos.z += p.vel.z * dt; }
      this.holdBall();
      return;
    }

    this.hits.length = 0;
    this.world.step(this.ball, dt, this.hits);
    this.quiet = this.hits.length ? 0 : this.quiet + dt;
    for (const h of this.hits) this.onHit(h);

    if (this.phase === 'toss' && this.ball.vel.y < 0 && this.ball.pos.y < this.tossY - 0.1) {
      // Not struck: catch it and let the server try again.
      this.setPhase('serve');
      this.ctrl(this.server).onServeReady(this);
      this.events.push({ type: 'caught' });
    } else if (this.phase === 'rally' && this.quiet > 3.5) {
      this.stats.stuck++;
      this.referee.verdict = { type: 'let' };
      this.finish({ type: 'let' });
    } else if (this.phase === 'dead') {
      const wait = this.usesServe ? this.deadTime : this.feedDelay;
      if (this.phaseTime > wait && this.autoNext) this.start();
    }
  }

  private setPhase(p: Phase): void { this.phase = p; this.phaseTime = 0; this.quiet = 0; }

  private holdPoint(): V3 {
    const p = this.paddle(this.server), s = this.server;
    return v3(p.pos.x + HOLD_OFFSET.x, Math.max(0.93, Math.min(1.12, p.pos.y + HOLD_OFFSET.y)), Math.max(HALF_L + 0.05, p.pos.z * s - HOLD_OFFSET.z) * s);
  }
  private holdBall(): void { this.ball.lift = 1; this.hot = null; copy(this.ball.pos, this.holdPoint()); this.ball.vel = v3(); this.ball.spin = v3(); }

  private strike(p: Paddle, b: Ball, n: V3): void {
    const serve = this.phase === 'toss' && p.side === this.server;
    const playing = serve || (this.live && this.receiver === p.side && this.referee.bounces === 1);
    if (!playing) {
      // Dead ball or a foul: plain damped rubber bounce, no aim assist.
      const vn = b.vel.x * n.x + b.vel.y * n.y + b.vel.z * n.z;
      b.vel.x -= 1.5 * vn * n.x; b.vel.y -= 1.5 * vn * n.y; b.vel.z -= 1.5 * vn * n.z;
      return;
    }
    let it = this.ctrl(p.side).intent(this, b, p), lift = 1, power: PowerKind | null = null;
    it.serve = serve;
    if (this.power && !serve && this.power.ready(p.side)) {
      power = this.ctrl(p.side).power?.(this) ?? 'fire';
      ({ it, lift } = specialShot(power, it, p.side, this.rng)); this.power.spend(p.side);
    }
    let effort: Effort | null = null;
    if (this.full && !serve) {
      effort = this.ctrl(p.side).effort?.(this) ?? { p: 0.5, c: 0, down: false };
      ({ it, lift } = fullShot(effort, it, b, p.side)); power = sendKind(effort);
    }
    this.hot = power;
    b.lift = lift;
    const r = stroke(b, p.side, it, lift, this.full ? SEND_CAP : undefined);
    copy(b.vel, r.vel); copy(b.spin, r.spin);
    if (serve) { this.referee.startServe(p.side); this.setPhase('rally'); }
    const speed = len(b.vel);
    const smash = !serve && (speed > 13 || power === 'fire');
    const top = topspinOf(b), side = Math.abs(b.spin.y);
    const spin: SpinKind = side > 110 && side > Math.abs(top) * 0.8 ? 'sidespin' : top > 130 ? 'topspin' : top < -90 ? 'backspin' : 'flat';
    const st = p.side === 1 ? this.stats.you : this.stats.them;
    if (serve) st.serves++;
    if (smash) st.smashes++;
    if (spin !== 'flat') st[spin]++;
    st.fastest = Math.max(st.fastest, speed * 3.6);
    const bend = this.full ? bendOf(b) * 100 : 0; st.bend = Math.max(st.bend, bend);
    this.stats.hits++;
    if (this.format === 'endless') { if (p.side === 1) this.rally++; } else this.rally++;
    if (!power) this.power?.charge(p.side, spin, smash);
    this.lastStroke = { side: p.side, smash, power };
    this.events.push({ type: 'stroke', side: p.side, kmh: speed * 3.6, smash, spin, rps: len(b.spin) / (2 * Math.PI), serve, pos: clone(b.pos), rally: this.rally, power, push: effort?.p ?? 0, bend });
  }

  private refreshArc(): void {
    this.arcSide = this.receiver;
    this.arc = predict(this.ball, this.arcSide);
    this.arcTime = this.time;
  }

  private onHit(h: HitEvent): void {
    const wasLive = this.live;
    let v: Verdict | null = null;
    if (this.phase === 'rally') {
      const servedNow = h.kind === 'paddle' && this.referee.hits === 1 && this.referee.serving && h.side === this.referee.hitter && this.phaseTime === 0;
      if (!servedNow) v = this.referee.handle(h);
      if (!v && this.live) {
        // Predictions are only valid up to the next contact, so redo them after each one.
        if (h.kind === 'paddle') { this.refreshArc(); for (const c of this.controllers) c.onStruck(this, h.side); }
        else if (h.kind === 'net' || h.kind === 'frame') this.refreshArc();
      }
    }
    this.events.push({ type: 'contact', hit: h, live: wasLive });
    if (v) this.finish(v);
  }

  private finish(v: Verdict): void {
    this.setPhase('dead');
    this.arc = null;
    const rally = this.format === 'endless' ? this.rally : this.referee.hits;
    if (v.type === 'let') { this.stats.lets++; this.events.push({ type: 'let' }); return; }
    this.stats.rallies++;
    this.stats.longest = Math.max(this.stats.longest, rally);
    const ws = v.winner === 1 ? this.stats.you : this.stats.them, ls = v.winner === 1 ? this.stats.them : this.stats.you;
    const winnerShot = this.lastStroke?.side === v.winner;
    const ace = winnerShot && this.referee.hits === 1;
    ws.points++;
    if (winnerShot) ws.winners++; else ls.errors++;
    if (ace) ws.aces++;
    if (v.winner === this.server) ws.servePoints++;
    this.events.push({ type: 'point', winner: v.winner, reason: v.reason, rally, lastSmash: !!(winnerShot && this.lastStroke?.smash), ace, power: (winnerShot && this.lastStroke?.power) || null });
    this.power?.consolation(other(v.winner));
    if (this.format === 'match') {
      this.score.add(v.winner);
      if (this.score.winner) this.end(this.score.winner);
    } else if (this.format === 'endless' && v.winner === -1) this.end(null);
  }

  end(winner: Side | null): void {
    if (this.phase === 'over') return;
    this.setPhase('over');
    this.events.push({ type: 'gameOver', winner });
  }

  snapshotBall(): Ball { return cloneBall(this.ball); }
}

export { BALL_R, TABLE_H };
