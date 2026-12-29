import type { QualityChoice } from '../render/quality';

const KEY = 'night-rally:v1';

export interface Settings { quality: QualityChoice; volume: number; crowd: number; music: number; closer: boolean; shake: boolean; replays: boolean; fps: boolean; buzz: boolean }
export interface Totals { hits: number; wins: number; smashes: number; spins: number; targets: number; style: number; cups: number; arcade: number; powers: number }
export interface Bests { rally: number; endless: number; target: number; fastest: number; /** Full Send records: km/h and centimetres of curve. */ send: number; bend: number }
export interface Save {
  settings: Settings; totals: Totals; bests: Bests;
  paddle: string; table: string; seen: string[]; tutorialDone: boolean;
  tournament: { round: number; scores: string[] } | null;
}

const fresh = (): Save => ({
  settings: { quality: 'auto', volume: 0.8, crowd: 0.7, music: 0.45, closer: true, shake: true, replays: true, fps: false, buzz: true },
  totals: { hits: 0, wins: 0, smashes: 0, spins: 0, targets: 0, style: 0, cups: 0, arcade: 0, powers: 0 },
  bests: { rally: 0, endless: 0, target: 0, fastest: 0, send: 0, bend: 0 },
  paddle: 'classic', table: 'arena', seen: [], tutorialDone: false, tournament: null,
});

export interface Skin { id: string; kind: 'paddle' | 'table'; name: string; color: string; need: string; at: number; have: (s: Save) => number }

export const SKINS: Skin[] = [
  { id: 'classic', kind: 'paddle', name: 'Classic red', color: '#c3161c', need: 'Yours from the start', at: 0, have: () => 0 },
  { id: 'cobalt', kind: 'paddle', name: 'Cobalt', color: '#1552d6', need: 'Hit 50 balls', at: 50, have: (s) => s.totals.hits },
  { id: 'lime', kind: 'paddle', name: 'Lime', color: '#5fae12', need: 'Play 40 spin shots', at: 40, have: (s) => s.totals.spins },
  { id: 'violet', kind: 'paddle', name: 'Violet', color: '#7a2bd0', need: 'Reach a 20-shot rally', at: 20, have: (s) => Math.max(s.bests.rally, s.bests.endless) },
  { id: 'pink', kind: 'paddle', name: 'Hot pink', color: '#e0257f', need: 'Land 25 smashes', at: 25, have: (s) => s.totals.smashes },
  { id: 'ember', kind: 'paddle', name: 'Ember', color: '#ff6a00', need: 'Win 3 Arcade matches', at: 3, have: (s) => s.totals.arcade },
  { id: 'ice', kind: 'paddle', name: 'Ice', color: '#37c8e6', need: 'Hit 40 power shots', at: 40, have: (s) => s.totals.powers },
  { id: 'gold', kind: 'paddle', name: 'Champion gold', color: '#d99a12', need: 'Win a tournament', at: 1, have: (s) => s.totals.cups },
  { id: 'arena', kind: 'table', name: 'Arena blue', color: '#15488f', need: 'Yours from the start', at: 0, have: () => 0 },
  { id: 'club', kind: 'table', name: 'Club green', color: '#12583c', need: 'Win your first match', at: 1, have: (s) => s.totals.wins },
  { id: 'slate', kind: 'table', name: 'Slate', color: '#2c343f', need: 'Hit 20 targets', at: 20, have: (s) => s.totals.targets },
  { id: 'plum', kind: 'table', name: 'Plum', color: '#4e1f5c', need: 'Score 30 in Endless rally', at: 30, have: (s) => s.bests.endless },
  { id: 'midnight', kind: 'table', name: 'Midnight', color: '#0b1430', need: 'Win 5 matches', at: 5, have: (s) => s.totals.wins },
];

/** Settings, unlocks and records. Lives only in this browser; nothing is sent anywhere. */
export class Progress {
  data: Save;
  constructor(private store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = safeStorage()) { this.data = this.load(); }

  private load(): Save {
    const f = fresh();
    try {
      const raw = this.store?.getItem(KEY); if (!raw) return f;
      const d = JSON.parse(raw) as Partial<Save>;
      return { ...f, ...d, settings: { ...f.settings, ...d.settings }, totals: { ...f.totals, ...d.totals }, bests: { ...f.bests, ...d.bests } };
    } catch { return f; }
  }
  save(): void { try { this.store?.setItem(KEY, JSON.stringify(this.data)); } catch { /* storage full or blocked: play on without saving */ } }
  erase(): void { try { this.store?.removeItem(KEY); } catch { /* nothing to erase */ } this.data = fresh(); }

  unlocked(s: Skin): boolean { return s.have(this.data) >= s.at; }
  /** Skins earned since the last call. */
  collectNew(): Skin[] {
    const n = SKINS.filter((s) => s.at > 0 && this.unlocked(s) && !this.data.seen.includes(s.id));
    if (n.length) { this.data.seen.push(...n.map((s) => s.id)); this.save(); }
    return n;
  }
  skin(kind: 'paddle' | 'table'): Skin {
    const id = kind === 'paddle' ? this.data.paddle : this.data.table;
    const s = SKINS.find((x) => x.id === id && x.kind === kind);
    return s && this.unlocked(s) ? s : SKINS.find((x) => x.kind === kind)!;
  }
}

function safeStorage(): Storage | null { try { return window.localStorage; } catch { return null; } }
