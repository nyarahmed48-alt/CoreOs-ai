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

export const LEVEL_ORDER: LevelId[] = ['easy', 'medium', 'hard', 'pro'];

/** Endless Rally partner: steady and friendly, but bound by the same speed limits. */
export const PARTNER: Level = {
  id: 'pro', label: 'Coach', name: 'Coach', style: 'defender', blurb: '',
  reaction: 0.16, maxSpeed: 5.5, accel: 65, seeNoise: 0.02, handNoise: 0.008, strokeNoise: 0.006, readSpin: 1, pressure: 0.01,
};
