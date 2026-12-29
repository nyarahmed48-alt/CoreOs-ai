export type LevelId = 'easy' | 'medium' | 'hard' | 'pro';
export type Style = 'defender' | 'spinner' | 'attacker' | 'all-rounder';

export interface Level {
  id: LevelId;
  label: string;
  name: string;
  style: Style;
  blurb: string;
  /** Seconds before the AI reacts to your shot. */
  reaction: number;
  /** Paddle limits: m/s and m/s^2. */
  maxSpeed: number;
  accel: number;
  /** How badly it misjudges where the ball will be, metres per second of remaining flight. */
  seeNoise: number;
  /** Hand error at contact, metres (paddle radius is 0.088). */
  handNoise: number;
  /** Launch error, radians. */
  strokeNoise: number;
  /** 0..1: how well it copes with incoming spin. */
  readSpin: number;
  /** Extra error for each metre per second of incoming ball speed above 5. */
  pressure: number;
  /** Full Send version of a player: already past the usual peak. */
  wild?: boolean;
  /** Full Send: chance of guessing a big hit early and diving for it. */
  read?: number;
}

export const LEVELS: Record<LevelId, Level> = {
  easy: {
    id: 'easy', label: 'Easy', name: 'Pim Oduro', style: 'defender',
    blurb: 'Pushes everything back softly and high. Hates fast balls.',
    reaction: 0.3, maxSpeed: 2.1, accel: 16, seeNoise: 0.11, handNoise: 0.03, strokeNoise: 0.042, readSpin: 0.25, pressure: 0.24,
  },
  medium: {
    id: 'medium', label: 'Medium', name: 'Suki Varga', style: 'spinner',
    blurb: 'Loops, chops and hooks. Watch which way the ball curves.',
    reaction: 0.25, maxSpeed: 3.4, accel: 32, seeNoise: 0.075, handNoise: 0.025, strokeNoise: 0.033, readSpin: 0.6, pressure: 0.14,
  },
  hard: {
    id: 'hard', label: 'Hard', name: 'Dax Morell', style: 'attacker',
    blurb: 'Smashes anything high. Keep it low, or keep it spinning.',
    reaction: 0.2, maxSpeed: 4.2, accel: 45, seeNoise: 0.055, handNoise: 0.024, strokeNoise: 0.028, readSpin: 0.75, pressure: 0.07,
  },
  pro: {
    id: 'pro', label: 'Pro', name: 'Ilse Tanaka', style: 'all-rounder',
    blurb: 'Defends, spins and attacks. Moves you around until you crack.',
    reaction: 0.17, maxSpeed: 5.5, accel: 65, seeNoise: 0.035, handNoise: 0.019, strokeNoise: 0.027, readSpin: 0.9, pressure: 0.05,
  },
};

type Skillset = Pick<Level, 'reaction' | 'maxSpeed' | 'accel' | 'seeNoise' | 'handNoise' | 'strokeNoise' | 'readSpin' | 'pressure'>;
/** What each opponent is capable of when a match gets away from them. Still human limits. */
const PEAK: Record<LevelId, Skillset> = {
  easy: { reaction: 0.17, maxSpeed: 5, accel: 60, seeNoise: 0.03, handNoise: 0.016, strokeNoise: 0.02, readSpin: 0.9, pressure: 0.04 },
  medium: { reaction: 0.16, maxSpeed: 5.8, accel: 68, seeNoise: 0.03, handNoise: 0.017, strokeNoise: 0.022, readSpin: 0.9, pressure: 0.04 },
  hard: { reaction: 0.16, maxSpeed: 5.8, accel: 68, seeNoise: 0.034, handNoise: 0.018, strokeNoise: 0.022, readSpin: 0.9, pressure: 0.04 },
  pro: { reaction: 0.15, maxSpeed: 6.2, accel: 74, seeNoise: 0.028, handNoise: 0.016, strokeNoise: 0.022, readSpin: 0.95, pressure: 0.03 },
};

/** The same player trying harder (d > 0, towards their peak) or easing off (d < 0). */
export function tuned(l: Level, d: number): Level {
  if (l.wild && d > 0) return { ...l, reaction: l.reaction * (1 - 0.15 * d), seeNoise: l.seeNoise * (1 - 0.4 * d), handNoise: l.handNoise * (1 - 0.35 * d) };
  if (d > 0) {
    const p = PEAK[l.id], o = { ...l }; for (const k of Object.keys(p) as (keyof Skillset)[]) o[k] = l[k] + (p[k] - l[k]) * d;
    return o;
  }
  const n = -d;
  return n ? { ...l, reaction: l.reaction * (1 + 0.3 * n), maxSpeed: l.maxSpeed * (1 - 0.25 * n), accel: l.accel * (1 - 0.2 * n), seeNoise: l.seeNoise * (1 + 0.8 * n), handNoise: l.handNoise * (1 + 0.6 * n), strokeNoise: l.strokeNoise * (1 + 0.7 * n), pressure: l.pressure * (1 + 0.5 * n) } : l;
}

export const LEVEL_ORDER: LevelId[] = ['easy', 'medium', 'hard', 'pro'];

/** Endless Rally partner: steady and friendly, but bound by the same speed limits. */
export const PARTNER: Level = {
  id: 'pro', label: 'Coach', name: 'Coach', style: 'defender', blurb: '',
  reaction: 0.16, maxSpeed: 5.5, accel: 65, seeNoise: 0.02, handNoise: 0.008, strokeNoise: 0.006, readSpin: 1, pressure: 0.01,
};
