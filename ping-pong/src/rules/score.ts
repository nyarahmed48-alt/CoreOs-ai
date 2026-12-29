import { other, type Side } from '../physics/constants';

export const POINTS_TO_WIN = 11;

/** One game to 11, win by 2. Service changes every 2 points, then every point from 10-10. */
export class Score {
  player = 0;
  opponent = 0;
  readonly firstServer: Side;
  constructor(firstServer: Side = 1) { this.firstServer = firstServer; }

  get total(): number { return this.player + this.opponent; }
  get deuce(): boolean { return this.player >= POINTS_TO_WIN - 1 && this.opponent >= POINTS_TO_WIN - 1; }

  get server(): Side {
    const turn = this.deuce ? this.total % 2 : Math.floor(this.total / 2) % 2;
    return turn === 0 ? this.firstServer : other(this.firstServer);
  }

  get winner(): Side | null {
    const hi = Math.max(this.player, this.opponent), lo = Math.min(this.player, this.opponent);
    if (hi < POINTS_TO_WIN || hi - lo < 2) return null;
    return this.player > this.opponent ? 1 : -1;
  }

  /** Side that would win the game with the next point, if any. */
  get gamePoint(): Side | null {
    for (const s of [1, -1] as Side[]) {
      const a = (s === 1 ? this.player : this.opponent) + 1, b = s === 1 ? this.opponent : this.player;
      if (a >= POINTS_TO_WIN && a - b >= 2) return s;
    }
    return null;
  }

  add(side: Side): void {
    if (this.winner) return;
    if (side === 1) this.player++; else this.opponent++;
  }
}
