import { FORMATION_SLOTS, type FormationId, type Role } from '../ai/Formations';
import { clamp, hashString, Rng } from '../core/math';
import type { KitColors } from './Kits';
import type { HairStyle } from './PlayerRig';

export interface PlayerStats {
  pace: number;
  dribbling: number;
  ballControl: number;
  shotPower: number;
  curve: number;
  passing: number;
  defending: number;
  physical: number;
  stamina: number;
  /** 1–5 stars */
  skill: number;
  /** goalkeeping (0 for outfielders) */
  diving: number;
  handling: number;
  reflexes: number;
  positioning: number;
}

export interface PlayerProfile {
  name: string;
  number: number;
  role: Role;
  slot: string;
  stats: PlayerStats;
  height: number;
  skin: string;
  hair: HairStyle;
  hairColor: string;
  boots: string;
}

export interface TeamInfo {
  id: string;
  name: string;
  short: string;
  rating: number;
  formation: FormationId;
  home: KitColors;
  away: KitColors;
  gk: KitColors;
}

const k = (shirt: string, secondary: string, shorts: string, socks: string, number: string, pattern: KitColors['pattern']): KitColors =>
  ({ shirt, secondary, shorts, socks, number, pattern });

/** Sixteen fictional clubs (original names and colourways). */
export const TEAMS: TeamInfo[] = [
  { id: 'aurora', name: 'Aurora Athletic', short: 'AUR', rating: 88, formation: '4-3-3', home: k('#c8102e', '#ffffff', '#ffffff', '#c8102e', '#ffffff', 'plain'), away: k('#0d1b2a', '#c8102e', '#0d1b2a', '#0d1b2a', '#ffd166', 'sash'), gk: k('#2ec4b6', '#0b3d3a', '#0b3d3a', '#2ec4b6', '#0b3d3a', 'plain') },
  { id: 'harbor', name: 'Harborview FC', short: 'HBV', rating: 86, formation: '4-2-3-1', home: k('#1d4ed8', '#ffffff', '#ffffff', '#1d4ed8', '#ffffff', 'hoops'), away: k('#f8f9fa', '#1d4ed8', '#1d4ed8', '#f8f9fa', '#1d4ed8', 'plain'), gk: k('#ffbe0b', '#222', '#222', '#ffbe0b', '#222', 'plain') },
  { id: 'ironvale', name: 'Ironvale United', short: 'IRV', rating: 84, formation: '4-4-2', home: k('#111827', '#9ca3af', '#111827', '#111827', '#f3f4f6', 'pinstripe'), away: k('#facc15', '#111827', '#111827', '#facc15', '#111827', 'plain'), gk: k('#a855f7', '#2e1065', '#2e1065', '#a855f7', '#fff', 'plain') },
  { id: 'solstice', name: 'Solstice SC', short: 'SOL', rating: 85, formation: '4-3-3', home: k('#f59e0b', '#7c2d12', '#7c2d12', '#f59e0b', '#7c2d12', 'plain'), away: k('#14532d', '#f59e0b', '#14532d', '#14532d', '#f59e0b', 'stripes'), gk: k('#0ea5e9', '#0c4a6e', '#0c4a6e', '#0ea5e9', '#fff', 'plain') },
  { id: 'meridian', name: 'Meridian Rovers', short: 'MER', rating: 82, formation: '3-5-2', home: k('#059669', '#ffffff', '#ffffff', '#059669', '#ffffff', 'stripes'), away: k('#ffffff', '#059669', '#059669', '#ffffff', '#059669', 'plain'), gk: k('#f43f5e', '#4c0519', '#4c0519', '#f43f5e', '#fff', 'plain') },
  { id: 'northgate', name: 'Northgate City', short: 'NGC', rating: 83, formation: '4-2-3-1', home: k('#7dd3fc', '#0c4a6e', '#ffffff', '#0c4a6e', '#0c4a6e', 'plain'), away: k('#3b0764', '#7dd3fc', '#3b0764', '#3b0764', '#7dd3fc', 'halves'), gk: k('#84cc16', '#1a2e05', '#1a2e05', '#84cc16', '#1a2e05', 'plain') },
  { id: 'crimsonpeak', name: 'Crimson Peak', short: 'CRP', rating: 80, formation: '4-4-2', home: k('#7f1d1d', '#fbbf24', '#7f1d1d', '#fbbf24', '#fbbf24', 'hoops'), away: k('#e5e7eb', '#7f1d1d', '#e5e7eb', '#7f1d1d', '#7f1d1d', 'sash'), gk: k('#22d3ee', '#083344', '#083344', '#22d3ee', '#083344', 'plain') },
  { id: 'lakeside', name: 'Lakeside Wanderers', short: 'LKW', rating: 78, formation: '4-3-3', home: k('#1e3a8a', '#f97316', '#1e3a8a', '#f97316', '#f97316', 'stripes'), away: k('#f97316', '#1e3a8a', '#f97316', '#1e3a8a', '#1e3a8a', 'plain'), gk: k('#d946ef', '#4a044e', '#4a044e', '#d946ef', '#fff', 'plain') },
  { id: 'stonebridge', name: 'Stonebridge Town', short: 'STB', rating: 77, formation: '4-4-2', home: k('#78716c', '#fafaf9', '#292524', '#78716c', '#fafaf9', 'plain'), away: k('#be123c', '#fafaf9', '#be123c', '#be123c', '#fafaf9', 'plain'), gk: k('#4ade80', '#14532d', '#14532d', '#4ade80', '#14532d', 'plain') },
  { id: 'emberfield', name: 'Emberfield', short: 'EMB', rating: 79, formation: '4-2-3-1', home: k('#ea580c', '#000000', '#000000', '#ea580c', '#000000', 'halves'), away: k('#000000', '#ea580c', '#000000', '#000000', '#ea580c', 'plain'), gk: k('#38bdf8', '#082f49', '#082f49', '#38bdf8', '#fff', 'plain') },
  { id: 'valoria', name: 'Valoria FC', short: 'VAL', rating: 81, formation: '3-5-2', home: k('#4c1d95', '#fde047', '#4c1d95', '#4c1d95', '#fde047', 'pinstripe'), away: k('#fde047', '#4c1d95', '#fde047', '#fde047', '#4c1d95', 'plain'), gk: k('#f87171', '#450a0a', '#450a0a', '#f87171', '#fff', 'plain') },
  { id: 'tidewater', name: 'Tidewater Albion', short: 'TWA', rating: 76, formation: '4-4-2', home: k('#0891b2', '#ecfeff', '#ecfeff', '#0891b2', '#ecfeff', 'hoops'), away: k('#ecfeff', '#0891b2', '#164e63', '#ecfeff', '#164e63', 'plain'), gk: k('#facc15', '#422006', '#422006', '#facc15', '#422006', 'plain') },
  { id: 'redwood', name: 'Redwood Rangers', short: 'RWR', rating: 75, formation: '4-3-3', home: k('#991b1b', '#14532d', '#14532d', '#991b1b', '#ffffff', 'sash'), away: k('#14532d', '#991b1b', '#14532d', '#14532d', '#ffffff', 'plain'), gk: k('#e879f9', '#3b0764', '#3b0764', '#e879f9', '#fff', 'plain') },
  { id: 'kestrel', name: 'Kestrel Park', short: 'KSP', rating: 74, formation: '4-2-3-1', home: k('#fde68a', '#1f2937', '#1f2937', '#fde68a', '#1f2937', 'plain'), away: k('#1f2937', '#fde68a', '#1f2937', '#1f2937', '#fde68a', 'pinstripe'), gk: k('#fb7185', '#4c0519', '#4c0519', '#fb7185', '#fff', 'plain') },
  { id: 'glenmoor', name: 'Glenmoor', short: 'GLN', rating: 73, formation: '4-4-2', home: k('#166534', '#fef3c7', '#fef3c7', '#166534', '#fef3c7', 'hoops'), away: k('#fef3c7', '#166534', '#166534', '#fef3c7', '#166534', 'plain'), gk: k('#60a5fa', '#172554', '#172554', '#60a5fa', '#fff', 'plain') },
  { id: 'brightwater', name: 'Brightwater', short: 'BRW', rating: 72, formation: '3-5-2', home: k('#ec4899', '#111827', '#111827', '#ec4899', '#111827', 'plain'), away: k('#f3f4f6', '#ec4899', '#f3f4f6', '#ec4899', '#ec4899', 'stripes'), gk: k('#a3e635', '#1a2e05', '#1a2e05', '#a3e635', '#1a2e05', 'plain') },
];

export const teamById = (id: string): TeamInfo => TEAMS.find((t) => t.id === id) ?? TEAMS[0]!;

const FIRST = ['Leo', 'Mateo', 'Kai', 'Ilya', 'Tomas', 'Rafa', 'Jonah', 'Emre', 'Nico', 'Sami', 'Andre', 'Yusuf', 'Ola', 'Dario', 'Felix', 'Hugo', 'Ivo', 'Kofi', 'Luca', 'Marek', 'Noah', 'Otto', 'Pavel', 'Quinn', 'Ravi', 'Seb', 'Teo', 'Umar', 'Vik', 'Wes', 'Xavi', 'Yann', 'Zeno', 'Bram', 'Caio', 'Dani'];
const LAST_A = ['Vel', 'Mar', 'Kor', 'Bel', 'Tor', 'San', 'Dav', 'Ost', 'Lin', 'Ham', 'Rav', 'Fen', 'Gal', 'Ash', 'Bren', 'Cas', 'Dor', 'Esk', 'Har', 'Jor'];
const LAST_B = ['ano', 'ez', 'ovic', 'sen', 'ley', 'ini', 'mann', 'ard', 'ola', 'ström', 'ton', 'ski', 'eiro', 'ova', 'ard', 'ello', 'ic', 'ford', 'is', 'ane'];
const SKINS = ['#f1c9a5', '#e0ac85', '#c68b59', '#a56b46', '#8d5524', '#6b3f22', '#4a2a17', '#f5d6c0'];
const HAIRS: HairStyle[] = ['short', 'buzz', 'afro', 'long', 'mohawk', 'bald', 'bun', 'curly', 'short', 'buzz'];
const HAIR_COLORS = ['#1b1209', '#2b1a0e', '#4a2f1b', '#7a5230', '#b88a4a', '#d9c18a', '#121212', '#5b2c1a'];
const BOOTS = ['#111111', '#f8fafc', '#facc15', '#f43f5e', '#22d3ee', '#a3e635', '#f97316', '#8b5cf6'];

const roleBias: Record<Role, Partial<Record<keyof PlayerStats, number>>> = {
  GK: { pace: -25, dribbling: -30, shotPower: -10, curve: -20, defending: -20, diving: 8, handling: 8, reflexes: 8, positioning: 6 },
  DEF: { defending: 12, physical: 8, dribbling: -10, shotPower: -8, curve: -10, pace: -2 },
  MID: { passing: 10, ballControl: 6, curve: 4, stamina: 8, defending: -4 },
  FWD: { shotPower: 10, pace: 6, dribbling: 8, defending: -25, ballControl: 4 },
};

/** Deterministic squad for a team (same players every time). */
export function buildSquad(team: TeamInfo, formation: FormationId = team.formation): PlayerProfile[] {
  const rng = new Rng(hashString(team.id));
  const slots = FORMATION_SLOTS[formation];
  const used = new Set<number>();
  const numberFor = (role: Role, i: number): number => {
    const pref: Record<Role, number[]> = { GK: [1], DEF: [2, 3, 4, 5, 6, 12, 15], MID: [6, 8, 10, 14, 16, 18, 7, 11], FWD: [9, 11, 7, 10, 19, 20] };
    for (const n of pref[role]) if (!used.has(n)) { used.add(n); return n; }
    let n = 21 + i;
    while (used.has(n)) n++;
    used.add(n);
    return n;
  };
  return slots.map((slot, i) => {
    const base = team.rating;
    const stat = (key: keyof PlayerStats): number => {
      const b = roleBias[slot.role][key] ?? 0;
      return clamp(Math.round(base + b + rng.gauss() * 5), 25, 99);
    };
    const stats: PlayerStats = {
      pace: stat('pace'), dribbling: stat('dribbling'), ballControl: stat('ballControl'), shotPower: stat('shotPower'),
      curve: stat('curve'), passing: stat('passing'), defending: stat('defending'), physical: stat('physical'),
      stamina: stat('stamina'), skill: 1,
      diving: slot.role === 'GK' ? stat('diving') : 20, handling: slot.role === 'GK' ? stat('handling') : 20,
      reflexes: slot.role === 'GK' ? stat('reflexes') : 20, positioning: slot.role === 'GK' ? stat('positioning') : 40,
    };
    stats.skill = slot.role === 'GK' ? 1 : clamp(Math.round((stats.dribbling - 55) / 9 + rng.range(-0.6, 0.6)), 1, 5);
    const name = `${rng.pick(LAST_A)}${rng.pick(LAST_B)}`;
    return {
      name: `${rng.pick(FIRST).slice(0, 1)}. ${name}`,
      number: numberFor(slot.role, i),
      role: slot.role,
      slot: slot.label,
      stats,
      height: slot.role === 'GK' ? rng.range(1.86, 1.96) : rng.range(1.7, 1.9),
      skin: rng.pick(SKINS),
      hair: rng.pick(HAIRS),
      hairColor: rng.pick(HAIR_COLORS),
      boots: rng.pick(BOOTS),
    };
  });
}

/** Single generic profile used by training modes. */
export function trainingProfile(role: Role, rating: number, seed: string): PlayerProfile {
  const squad = buildSquad({ ...TEAMS[0]!, id: seed, rating });
  return squad.find((p) => p.role === role) ?? squad[squad.length - 1]!;
}
