import type { Score } from '../rules/score';

/**
 * Closer matches: how hard the opponent tries, -1 (easing off) to 1 (all in).
 * It only changes how well the opponent plays. It never touches the ball, the score or your paddle.
 */
export function driveFor(score: Pick<Score, 'player' | 'opponent'>): number {
  const lead = score.player - score.opponent;
  const d = lead > 0 ? lead * 0.22 : Math.min(0, lead + 1) * 0.25;
  return Math.max(-1, Math.min(1, d));
}

/** Picks a line without repeating the last one from the same list. */
export class Lines {
  private last = new Map<string, number>();
  constructor(private rnd: () => number = Math.random) {}
  pick(key: string, list: readonly string[]): string {
    if (!list.length) return '';
    let i = Math.floor(this.rnd() * list.length);
    if (list.length > 1 && i === this.last.get(key)) i = (i + 1) % list.length;
    this.last.set(key, i); return list[i];
  }
}

export const CALLS = {
  smash: ['Boom', 'Gone', 'Crushed it', 'No chance'],
  rally: ['What a rally', 'Unreal', 'They would not quit'],
  ace: ['Ace', 'Untouched'],
  fire: ['Burned them', 'Too hot'], curve: ['Bent round them', 'Banana for the win'], ghost: ['They never saw it', 'Vanished'],
} as const;
