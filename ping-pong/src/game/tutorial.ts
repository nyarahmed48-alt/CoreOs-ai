import type { GameEvent, MatchSim } from './matchSim';

/** Three quick lessons: return a ball, add topspin, serve. About 15 seconds if each works first time. */
export class Tutorial {
  step = 0;
  done = false;
  private tries = 0;
  private wait = 0;
  constructor(private sim: MatchSim, private touch: boolean) {
    sim.autoNext = false;
    sim.feed = () => ({ x: 0.12, z: 0.86, speed: 4.3, top: 30, side: 0 });
  }
  get hint(): [string, string] {
    if (this.done) return ['You are ready', ''];
    return ([
      [this.touch ? 'Slide your finger to move the paddle' : 'Move the mouse to move the paddle', 'Put it on the ring. The swing is automatic.'],
      ['Flick up as you hit', 'That is topspin. The ball dips and kicks forward.'],
      [this.touch ? 'Touch and hold to toss, then flick up' : 'Hold the button to toss, then flick up', 'That is your serve.'],
    ] as [string, string][])[this.step];
  }
  /** Returns a praise line when a lesson is passed. */
  onEvent(e: GameEvent): string | null {
    if (this.done) return null;
    if (e.type === 'stroke' && e.side === 1) {
      if (this.step === 0) { this.next(); return 'Nice return'; }
      if (this.step === 1) { this.tries++; if (e.spin === 'topspin' || this.tries >= 4) { this.next(); return e.spin === 'topspin' ? 'Topspin!' : 'Good. Flick faster for more spin'; } }
      if (this.step === 2 && e.serve) { this.done = true; return 'Great serve'; }
    }
    return null;
  }
  private next(): void { this.step++; this.tries = 0; }
  update(dt: number): void {
    const s = this.sim;
    if (s.phase !== 'dead' || this.done) { this.wait = 0; return; }
    this.wait += dt;
    if (this.wait > 0.55) { this.wait = 0; if (this.step < 2) s.nextFeed(); else s.readyServe(1); }
  }
}
