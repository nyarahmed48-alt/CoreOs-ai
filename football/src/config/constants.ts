/**
 * Central physics, pitch and AI constants. Every tunable number the simulation
 * depends on lives here so gameplay can be calibrated from one place.
 */

export const PITCH = {
  length: 105,
  width: 68,
  halfL: 52.5,
  halfW: 34,
  // oversized arcade goals: wider and taller than regulation for spectacular finishes
  goalWidth: 9.6,
  goalHalfW: 4.8,
  goalHeight: 3.2,
  goalDepth: 2.5,
  postRadius: 0.06,
  boxDepth: 16.5,
  boxHalfW: 20.16,
  sixDepth: 5.5,
  sixHalfW: 9.16,
  penaltySpot: 11,
  centerCircle: 9.15,
  lineWidth: 0.12,
  /** distance from touchline/goal line to the ad boards */
  runoff: 5.5,
} as const;

export const PHYS = {
  TICK_HZ: 120,
  DT: 1 / 120,
  BALL_SUBSTEPS: 2,
  GRAVITY: 9.81,
  AIR_DENSITY: 1.225,
  BALL_RADIUS: 0.11,
  BALL_MASS: 0.43,
  BALL_AREA: Math.PI * 0.11 * 0.11,
  /** thin spherical shell: I = 2/3 m r^2 */
  BALL_INERTIA_K: 2 / 3,
  CD_SUBCRITICAL: 0.47,
  CD_SUPERCRITICAL: 0.21,
  /** drag-crisis band (m/s): Cd falls from subcritical to supercritical across it */
  DRAG_CRISIS_LOW: 9,
  DRAG_CRISIS_HIGH: 16,
  /** Magnus lift coefficient saturates at this value (Cl ≈ spin parameter S below it) */
  CL_MAX: 0.34,
  SPIN_DECAY_AIR: 0.055,
  SPIN_DECAY_GROUND: 1.4,
  /** knuckle: spin below this (rad/s) at speed above KNUCKLE_MIN_SPEED wobbles */
  KNUCKLE_SPIN: 4.0,
  KNUCKLE_MIN_SPEED: 16,
  KNUCKLE_FORCE: 1.15,
  POST_RESTITUTION: 0.7,
  POST_FRICTION: 0.22,
  BOARD_RESTITUTION: 0.45,
  NET_STIFFNESS: 380,
  NET_DAMPING: 5.2,
  NET_MAX_STRETCH: 1.35,
  PLAYER_RADIUS: 0.34,
  PLAYER_BODY_RADIUS: 0.22,
  PLAYER_HEIGHT: 1.8,
  BALL_PLAYER_RESTITUTION: 0.32,
} as const;

/** Calibrated per pitch condition. */
export type PitchCondition = 'dry' | 'wet' | 'heavy';

export interface TurfParams {
  readonly name: PitchCondition;
  /** normal restitution for a bounce */
  readonly restitution: number;
  /** Coulomb friction coefficient at bounce / slide */
  readonly friction: number;
  /** rolling resistance deceleration (m/s^2) */
  readonly rolling: number;
  /** how fast vertical-axis spin dies on the ground (1/s) */
  readonly spinDamp: number;
  /** multiplier for player acceleration and slide distance */
  readonly playerGrip: number;
  readonly slideDistance: number;
}

export const TURF: Record<PitchCondition, TurfParams> = {
  dry: { name: 'dry', restitution: 0.64, friction: 0.55, rolling: 0.62, spinDamp: 1.6, playerGrip: 1.0, slideDistance: 1.0 },
  wet: { name: 'wet', restitution: 0.56, friction: 0.24, rolling: 0.4, spinDamp: 1.1, playerGrip: 0.9, slideDistance: 1.45 },
  heavy: { name: 'heavy', restitution: 0.4, friction: 0.72, rolling: 1.35, spinDamp: 2.4, playerGrip: 0.82, slideDistance: 0.7 },
};

export const PLAYER = {
  BASE_SPRINT: 6.6,
  PACE_SPRINT: 0.027,
  JOG_FACTOR: 0.6,
  JOCKEY_SPEED: 2.5,
  BASE_ACCEL: 4.6,
  DECEL: 10,
  TURN_RATE_SLOW: 13,
  TURN_RATE_FAST: 3.6,
  CONTROL_REACH: 0.62,
  KICK_REACH: 0.95,
  SPRINT_DRAIN: 0.032,
  STAMINA_RECOVER: 0.012,
  SLIDE_SPEED: 8.2,
  SLIDE_TIME: 0.9,
  TACKLE_RANGE: 1.55,
  HEADER_MIN: 1.25,
  HEADER_MAX: 2.55,
} as const;

export const GK = {
  SHUFFLE_SPEED: 4.6,
  RUSH_SPEED: 7.4,
  DIVE_TIME: 0.55,
  BASE_DIVE_REACH: 1.45,
  ARM_REACH: 0.95,
  STANDING_REACH: 0.75,
  HAND_RADIUS: 0.2,
  CATCH_SPEED_BASE: 14,
  HOLD_TIME: 1.7,
  ONE_V_ONE_RANGE: 15,
  SMOTHER_RANGE: 3.2,
} as const;

export const AI = {
  INFLUENCE_CELL: 2,
  INFLUENCE_UPDATE: 0.1,
  PREDICT_HORIZON: 3.2,
  PREDICT_STEP: 1 / 40,
  PREDICT_UPDATE: 0.08,
  SUPPORT_RADIUS: 9,
  PRESS_DISTANCE: 1.9,
} as const;

export type DifficultyId = 'amateur' | 'semipro' | 'professional' | 'worldclass' | 'legendary';

export interface DifficultyParams {
  readonly id: DifficultyId;
  readonly label: string;
  /** seconds between tactical decisions */
  readonly decisionInterval: number;
  /** utility noise added to options */
  readonly decisionNoise: number;
  /** probability per opportunity of attempting a skill move */
  readonly skillRate: number;
  /** how many extra pressers + how aggressive */
  readonly pressIntensity: number;
  readonly passError: number;
  readonly shotError: number;
  readonly tackleTiming: number;
  readonly gkReaction: number;
  readonly gkReach: number;
  readonly gkReadError: number;
  readonly cpuStatBoost: number;
  readonly awareness: number;
}

export const DIFFICULTY: Record<DifficultyId, DifficultyParams> = {
  amateur: { id: 'amateur', label: 'Amateur', decisionInterval: 0.55, decisionNoise: 0.35, skillRate: 0.02, pressIntensity: 0.35, passError: 2.2, shotError: 2.0, tackleTiming: 0.35, gkReaction: 0.41, gkReach: 0.68, gkReadError: 1.15, cpuStatBoost: -12, awareness: 0.35 },
  semipro: { id: 'semipro', label: 'Semi-Pro', decisionInterval: 0.42, decisionNoise: 0.22, skillRate: 0.05, pressIntensity: 0.55, passError: 1.5, shotError: 1.45, tackleTiming: 0.5, gkReaction: 0.34, gkReach: 0.78, gkReadError: 0.85, cpuStatBoost: -5, awareness: 0.55 },
  professional: { id: 'professional', label: 'Professional', decisionInterval: 0.3, decisionNoise: 0.14, skillRate: 0.09, pressIntensity: 0.72, passError: 1.0, shotError: 1.0, tackleTiming: 0.66, gkReaction: 0.28, gkReach: 0.86, gkReadError: 0.63, cpuStatBoost: 0, awareness: 0.72 },
  worldclass: { id: 'worldclass', label: 'World Class', decisionInterval: 0.2, decisionNoise: 0.08, skillRate: 0.14, pressIntensity: 0.86, passError: 0.7, shotError: 0.75, tackleTiming: 0.8, gkReaction: 0.23, gkReach: 0.92, gkReadError: 0.45, cpuStatBoost: 4, awareness: 0.86 },
  legendary: { id: 'legendary', label: 'Legendary', decisionInterval: 0.13, decisionNoise: 0.04, skillRate: 0.2, pressIntensity: 1.0, passError: 0.5, shotError: 0.55, tackleTiming: 0.92, gkReaction: 0.19, gkReach: 0.98, gkReadError: 0.33, cpuStatBoost: 8, awareness: 1.0 },
};

export const DIFFICULTY_ORDER: DifficultyId[] = ['amateur', 'semipro', 'professional', 'worldclass', 'legendary'];
