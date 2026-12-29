import { HALF_L, HALF_W, other, type Side } from '../physics/constants';
import type { HitEvent } from '../physics/world';

export type Reason =
  | 'missed'        // good ball, receiver never returned it
  | 'doubleBounce'  // bounced twice on the receiver's side
  | 'out'           // never landed on the table
  | 'net'           // hit the net and did not cross
  | 'ownSide'       // struck ball bounced on the hitter's own side
  | 'serviceFault'  // serve broke the bounce order
  | 'volley'        // ball hit before it bounced, over the table
  | 'doubleHit';

export type Verdict = { type: 'point'; winner: Side; reason: Reason } | { type: 'let' };

/**
 * Judges one rally purely from contact events.
 * Knows nothing about players, rendering or scoring.
 */
export class Referee {
  hitter: Side = 1;
  /** Bounces on the receiver's side since the last hit. */
  bounces = 0;
  serving = false;
  /** Legal hits this rally, serve included. */
  hits = 0;
  verdict: Verdict | null = null;
  private servedOwn = false;
  private netTouched = false;

  /** Ball has been struck for the serve. */
  startServe(server: Side): void {
    this.hitter = server; this.serving = true; this.servedOwn = false;
    this.netTouched = false; this.bounces = 0; this.hits = 1; this.verdict = null;
  }

  /** Ball is put in play without a serve (ball machine, tutorial). */
  startFeed(feeder: Side): void {
    this.startServe(feeder); this.serving = false; this.hits = 0;
  }

  handle(e: HitEvent): Verdict | null {
    if (this.verdict) return null;
    const H = this.hitter, R = other(H);
    switch (e.kind) {
      case 'net':
        this.netTouched = true;
        return null;
      case 'table':
        if (e.side === H) {
          if (this.serving && !this.servedOwn) { this.servedOwn = true; return null; }
          if (this.serving) return this.point(R, 'serviceFault');
          return this.point(R, this.bounces > 0 ? 'out' : this.netTouched ? 'net' : 'ownSide', this.bounces > 0 ? H : undefined);
        }
        if (this.serving && !this.servedOwn) return this.point(R, 'serviceFault');
        if (this.serving && this.netTouched) return this.finish({ type: 'let' });
        this.bounces++;
        if (this.bounces >= 2) return this.point(H, 'doubleBounce');
        this.serving = false;
        return null;
      case 'paddle':
        if (e.side === H) return this.point(R, 'doubleHit');
        if (this.bounces === 0) {
          // Past the end or side line without bouncing: the ball was already out.
          const past = Math.abs(e.pos.z) > HALF_L || Math.abs(e.pos.x) > HALF_W + 0.3;
          if (this.serving && this.netTouched && this.servedOwn && !past) return this.finish({ type: 'let' });
          return past ? this.point(R, this.serving ? 'serviceFault' : 'out') : this.point(H, 'volley');
        }
        this.hitter = e.side; this.bounces = 0; this.netTouched = false; this.serving = false; this.hits++;
        return null;
      default: // floor, frame, barrier, table side
        if (e.kind === 'frame' && Math.abs(e.pos.z) < 0.1 && e.pos.y > 0.7) { this.netTouched = true; return null; }
        if (this.bounces > 0) return this.point(H, 'missed');
        return this.point(R, this.serving ? 'serviceFault' : this.netTouched ? 'net' : 'out');
    }
  }

  private point(winner: Side, reason: Reason, override?: Side): Verdict {
    // A ball that bounced good and then came back over the net untouched is still the hitter's point.
    return this.finish({ type: 'point', winner: override ?? winner, reason: override ? 'missed' : reason });
  }
  private finish(v: Verdict): Verdict { this.verdict = v; return v; }
}
