import { TEAMS, type TeamInfo } from '../entities/TeamsData';
import { Rng } from '../core/math';
import type { MatchResult } from './MatchMode';

export interface TableRow {
  team: TeamInfo;
  p: number; w: number; d: number; l: number; gf: number; ga: number; pts: number; y: number; r: number;
}

export interface Fixture {
  home: TeamInfo;
  away: TeamInfo;
  stage: 'group' | 'QF' | 'SF' | 'F';
  group?: string;
  matchday?: number;
  played: boolean;
  goals?: [number, number];
  pens?: [number, number] | null;
  winner?: TeamInfo | null;
}

export type TournamentStage = 'group' | 'QF' | 'SF' | 'F' | 'champion' | 'eliminated';

const GROUP_NAMES = ['A', 'B', 'C', 'D'];

/**
 * 16-team championship: four groups of four (round robin, 3 matchdays),
 * top two advance to Quarter-finals → Semi-finals → Final. Non-user matches
 * are simulated with a rating-weighted Poisson model; cards are tracked.
 */
export class Tournament {
  readonly groups: Record<string, TeamInfo[]> = {};
  readonly tables: Record<string, TableRow[]> = {};
  readonly fixtures: Fixture[] = [];
  stage: TournamentStage = 'group';
  matchday = 1;
  readonly cards = new Map<string, { y: number; r: number }>();
  private rng = new Rng((Date.now() & 0xffffff) | 1);

  constructor(readonly user: TeamInfo) {
    const others = TEAMS.filter((t) => t.id !== user.id).sort(() => this.rng.next() - 0.5);
    const all = [user, ...others].slice(0, 16);
    GROUP_NAMES.forEach((g, gi) => {
      this.groups[g] = all.filter((_, i) => i % 4 === gi);
      this.tables[g] = this.groups[g]!.map((team) => ({ team, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0, y: 0, r: 0 }));
      const t = this.groups[g]!;
      const pairs: [number, number, number][] = [[0, 1, 1], [2, 3, 1], [0, 2, 2], [1, 3, 2], [0, 3, 3], [1, 2, 3]];
      for (const [a, b, md] of pairs) this.fixtures.push({ home: t[a]!, away: t[b]!, stage: 'group', group: g, matchday: md, played: false });
    });
    for (const t of all) this.cards.set(t.id, { y: 0, r: 0 });
  }

  get userGroup(): string {
    return GROUP_NAMES.find((g) => this.groups[g]!.some((t) => t.id === this.user.id)) ?? 'A';
  }

  /** The user's next fixture (or null if eliminated / champion). */
  nextUserFixture(): Fixture | null {
    return this.fixtures.find((f) => !f.played && (f.home.id === this.user.id || f.away.id === this.user.id) && (f.stage !== 'group' || f.matchday === this.matchday)) ?? null;
  }

  sortedTable(g: string): TableRow[] {
    return [...this.tables[g]!].sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf || a.team.name.localeCompare(b.team.name));
  }

  private poisson(lambda: number): number {
    const L = Math.exp(-lambda);
    let k = 0, p = 1;
    do { k++; p *= this.rng.next(); } while (p > L);
    return k - 1;
  }

  /** Statistical simulation of a CPU vs CPU match. */
  simulate(f: Fixture, knockout: boolean): void {
    const ra = f.home.rating, rb = f.away.rating;
    const la = 1.35 * Math.exp((ra - rb) / 14), lb = 1.2 * Math.exp((rb - ra) / 14);
    let ga = this.poisson(la), gb = this.poisson(lb);
    let pens: [number, number] | null = null;
    if (knockout && ga === gb) {
      ga += this.poisson(la * 0.3);
      gb += this.poisson(lb * 0.3);
      if (ga === gb) {
        let pa = 0, pb = 0;
        for (let i = 0; i < 5; i++) { if (this.rng.next() < 0.76) pa++; if (this.rng.next() < 0.76) pb++; }
        while (pa === pb) { if (this.rng.next() < 0.76) pa++; if (this.rng.next() < 0.76) pb++; }
        pens = [pa, pb];
      }
    }
    const cards = (): [number, number] => [this.poisson(1.7), this.rng.next() < 0.06 ? 1 : 0];
    this.record(f, [ga, gb], pens, [cards(), cards()]);
  }

  /** Record a played result (user or simulated). */
  record(f: Fixture, goals: [number, number], pens: [number, number] | null, cards: [[number, number], [number, number]]): void {
    f.played = true;
    f.goals = goals;
    f.pens = pens;
    let winner: TeamInfo | null = goals[0] > goals[1] ? f.home : goals[1] > goals[0] ? f.away : null;
    if (!winner && pens) winner = pens[0] > pens[1] ? f.home : f.away;
    f.winner = winner;
    const ch = this.cards.get(f.home.id)!, ca = this.cards.get(f.away.id)!;
    ch.y += cards[0][0]; ch.r += cards[0][1];
    ca.y += cards[1][0]; ca.r += cards[1][1];
    if (f.stage === 'group' && f.group) {
      const tbl = this.tables[f.group]!;
      const rh = tbl.find((r) => r.team.id === f.home.id)!, ra = tbl.find((r) => r.team.id === f.away.id)!;
      rh.p++; ra.p++;
      rh.gf += goals[0]; rh.ga += goals[1]; ra.gf += goals[1]; ra.ga += goals[0];
      rh.y += cards[0][0]; rh.r += cards[0][1]; ra.y += cards[1][0]; ra.r += cards[1][1];
      if (goals[0] > goals[1]) { rh.w++; ra.l++; rh.pts += 3; }
      else if (goals[1] > goals[0]) { ra.w++; rh.l++; ra.pts += 3; }
      else { rh.d++; ra.d++; rh.pts++; ra.pts++; }
    }
  }

  recordUser(f: Fixture, r: MatchResult): void {
    const userHome = f.home.id === this.user.id;
    const goals: [number, number] = r.goals;
    const cards: [[number, number], [number, number]] = [[r.stats[0].yellows, r.stats[0].reds], [r.stats[1].yellows, r.stats[1].reds]];
    void userHome;
    this.record(f, goals, r.pens, cards);
  }

  /** Simulate the rest of the current round and advance stages. */
  advance(): void {
    if (this.stage === 'group') {
      for (const f of this.fixtures) if (f.stage === 'group' && f.matchday === this.matchday && !f.played) this.simulate(f, false);
      this.matchday++;
      if (this.matchday > 3) {
        const q = (g: string, i: number): TeamInfo => this.sortedTable(g)[i]!.team;
        this.fixtures.push(
          { home: q('A', 0), away: q('B', 1), stage: 'QF', played: false },
          { home: q('B', 0), away: q('A', 1), stage: 'QF', played: false },
          { home: q('C', 0), away: q('D', 1), stage: 'QF', played: false },
          { home: q('D', 0), away: q('C', 1), stage: 'QF', played: false },
        );
        this.stage = 'QF';
        if (!this.fixtures.some((f) => f.stage === 'QF' && (f.home.id === this.user.id || f.away.id === this.user.id))) this.stage = 'eliminated';
      }
      return;
    }
    const round = this.stage as 'QF' | 'SF' | 'F';
    for (const f of this.fixtures) if (f.stage === round && !f.played) this.simulate(f, true);
    const winners = this.fixtures.filter((f) => f.stage === round).map((f) => f.winner!);
    const userAlive = winners.some((t) => t.id === this.user.id);
    if (round === 'F') {
      this.stage = userAlive ? 'champion' : 'eliminated';
      return;
    }
    const next: 'SF' | 'F' = round === 'QF' ? 'SF' : 'F';
    for (let i = 0; i < winners.length; i += 2) this.fixtures.push({ home: winners[i]!, away: winners[i + 1]!, stage: next, played: false });
    this.stage = userAlive ? next : 'eliminated';
    // simulate the remainder if eliminated so the bracket completes
    if (!userAlive) {
      let st: 'SF' | 'F' = next;
      for (;;) {
        for (const f of this.fixtures) if (f.stage === st && !f.played) this.simulate(f, true);
        if (st === 'F') break;
        const w = this.fixtures.filter((f) => f.stage === st).map((f) => f.winner!);
        this.fixtures.push({ home: w[0]!, away: w[1]!, stage: 'F', played: false });
        st = 'F';
      }
    }
  }

  get champion(): TeamInfo | null {
    const f = this.fixtures.find((x) => x.stage === 'F' && x.played);
    return f?.winner ?? null;
  }
}
