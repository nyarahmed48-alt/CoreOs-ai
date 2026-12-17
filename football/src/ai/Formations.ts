export type Role = 'GK' | 'DEF' | 'MID' | 'FWD';
export type FormationId = '4-4-2' | '4-3-3' | '4-2-3-1' | '3-5-2';
export const FORMATIONS: FormationId[] = ['4-4-2', '4-3-3', '4-2-3-1', '3-5-2'];

export interface Slot {
  label: string;
  role: Role;
  /** −1 own goal line … +1 opponent goal line (neutral shape) */
  x: number;
  /** −1 left … +1 right, from the team's attacking perspective */
  z: number;
  /** true for full/wing-backs that overlap */
  wide?: boolean;
  /** true for forwards who run in behind */
  runner?: boolean;
}

const GK: Slot = { label: 'GK', role: 'GK', x: -0.95, z: 0 };
const BACK4: Slot[] = [
  { label: 'LB', role: 'DEF', x: -0.6, z: -0.72, wide: true },
  { label: 'LCB', role: 'DEF', x: -0.68, z: -0.24 },
  { label: 'RCB', role: 'DEF', x: -0.68, z: 0.24 },
  { label: 'RB', role: 'DEF', x: -0.6, z: 0.72, wide: true },
];

export const FORMATION_SLOTS: Record<FormationId, Slot[]> = {
  '4-4-2': [
    GK, ...BACK4,
    { label: 'LM', role: 'MID', x: -0.28, z: -0.7 },
    { label: 'LCM', role: 'MID', x: -0.36, z: -0.2 },
    { label: 'RCM', role: 'MID', x: -0.36, z: 0.2 },
    { label: 'RM', role: 'MID', x: -0.28, z: 0.7 },
    { label: 'LS', role: 'FWD', x: -0.05, z: -0.2, runner: true },
    { label: 'RS', role: 'FWD', x: -0.05, z: 0.2, runner: true },
  ],
  '4-3-3': [
    GK, ...BACK4,
    { label: 'CDM', role: 'MID', x: -0.45, z: 0 },
    { label: 'LCM', role: 'MID', x: -0.3, z: -0.32 },
    { label: 'RCM', role: 'MID', x: -0.3, z: 0.32 },
    { label: 'LW', role: 'FWD', x: -0.08, z: -0.72, runner: true },
    { label: 'ST', role: 'FWD', x: -0.04, z: 0, runner: true },
    { label: 'RW', role: 'FWD', x: -0.08, z: 0.72, runner: true },
  ],
  '4-2-3-1': [
    GK, ...BACK4,
    { label: 'LDM', role: 'MID', x: -0.46, z: -0.2 },
    { label: 'RDM', role: 'MID', x: -0.46, z: 0.2 },
    { label: 'LAM', role: 'MID', x: -0.2, z: -0.66 },
    { label: 'CAM', role: 'MID', x: -0.18, z: 0 },
    { label: 'RAM', role: 'MID', x: -0.2, z: 0.66 },
    { label: 'ST', role: 'FWD', x: -0.04, z: 0, runner: true },
  ],
  '3-5-2': [
    GK,
    { label: 'LCB', role: 'DEF', x: -0.66, z: -0.4 },
    { label: 'CB', role: 'DEF', x: -0.7, z: 0 },
    { label: 'RCB', role: 'DEF', x: -0.66, z: 0.4 },
    { label: 'LWB', role: 'MID', x: -0.32, z: -0.8, wide: true },
    { label: 'LCM', role: 'MID', x: -0.36, z: -0.26 },
    { label: 'CDM', role: 'MID', x: -0.46, z: 0 },
    { label: 'RCM', role: 'MID', x: -0.36, z: 0.26 },
    { label: 'RWB', role: 'MID', x: -0.32, z: 0.8, wide: true },
    { label: 'LS', role: 'FWD', x: -0.05, z: -0.18, runner: true },
    { label: 'RS', role: 'FWD', x: -0.05, z: 0.18, runner: true },
  ],
};

export type Mentality = 'defensive' | 'balanced' | 'attacking';
export type PressLevel = 'low' | 'mid' | 'high';

export interface Tactics {
  formation: FormationId;
  mentality: Mentality;
  pressing: PressLevel;
  width: number;
}

export const defaultTactics = (formation: FormationId): Tactics => ({ formation, mentality: 'balanced', pressing: 'mid', width: 1 });
