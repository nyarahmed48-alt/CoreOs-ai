import { DOORS } from '../config';

/** Car doors with a landing-door coupler. Landing doors only move with the car door at that floor. */
export class Doors {
  pos = 0; // 0 closed … 1 open
  cmd: 'open' | 'close' = 'close';
  floor = 0; // landing coupled to
  blocked = false; // light curtain
  jam = false; // stuck-door fault
  reopens = 0; retries = 0; moving = false; locked = true;
  step(dt: number, powered: boolean) {
    const before = this.pos;
    if (powered) {
      if (this.cmd === 'open') this.pos = Math.min(1, this.pos + this.rate(DOORS.openTime) * dt);
      else {
        if (this.blocked && this.pos > 0.02) { this.cmd = 'open'; this.reopens++; }
        else if (this.jam && this.pos <= 0.34 && this.pos > 0.3) { this.retries++; this.cmd = 'open'; }
        else this.pos = Math.max(0, this.pos - this.rate(DOORS.closeTime) * dt);
      }
    }
    this.moving = Math.abs(this.pos - before) > 1e-7;
    this.locked = this.pos <= 0.002;
  }
  /** Slow near both ends, quick in the middle. */
  private rate(total: number) { return (0.35 + 2.4 * this.pos * (1 - this.pos) * 1.4) * (1.55 / total); }
}
