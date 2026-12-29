import type { SpinKind } from './matchSim';

/** Combo meter: safe returns fill it slowly, spins and smashes fill it fast. */
export class Combo {
  value = 0; style = 0; best = 1;
  static readonly STEP = 6;
  get mult(): number { return Math.min(5, 1 + Math.floor(this.value / Combo.STEP)); }
  /** 0..1 towards the next multiplier. */
  get fill(): number { return this.mult === 5 ? 1 : (this.value % Combo.STEP) / Combo.STEP; }
  shot(spin: SpinKind, smash: boolean): number {
    this.value += smash ? 4 : spin === 'flat' ? 1 : 2;
    const pts = (smash ? 50 : spin === 'flat' ? 10 : 20) * this.mult;
    this.style += pts; this.best = Math.max(this.best, this.mult); return pts;
  }
  break(): void { this.value = 0; }
}
