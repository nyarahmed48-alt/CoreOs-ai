import type { FormationId } from '../ai/Formations';
import type { TeamInfo } from '../entities/TeamsData';
import type { WorldConfig } from '../game/MatchWorld';
import { showChampionshipHub } from '../ui/ChampionshipUI';
import type { MatchResult, MatchSetup } from './MatchMode';
import { Tournament, type Fixture } from './Tournament';

export interface ChampionshipHost {
  overlay: HTMLElement;
  playMatch(setup: MatchSetup, onComplete: (r: MatchResult) => void): void;
  showTrophy(team: TeamInfo): void;
  toMenu(): void;
  closeOverlay(): void;
  /** world settings for the next fixture (stadium rotates per round) */
  worldFor(stage: Fixture['stage']): WorldConfig;
}

/**
 * Championship flow: hub (tables, fixtures, bracket) ↔ matches. Group games
 * are regular time; knockout ties use extra time and penalties.
 */
export class ChampionshipFlow {
  readonly tournament: Tournament;

  constructor(private readonly host: ChampionshipHost, readonly user: TeamInfo, private readonly formation: FormationId, private readonly halfMinutes: number) {
    this.tournament = new Tournament(user);
  }

  showHub(): void {
    showChampionshipHub(this.host.overlay, this.tournament, {
      onPlay: () => this.playNext(),
      onQuit: () => { this.host.closeOverlay(); this.host.toMenu(); },
      onTrophy: () => { this.host.closeOverlay(); this.host.showTrophy(this.user); },
    });
  }

  private playNext(): void {
    const t = this.tournament;
    const f = t.nextUserFixture();
    if (!f) return;
    const humanSide = f.home.id === this.user.id ? 0 : 1;
    const stageLabel = f.stage === 'group' ? `Group ${f.group} · Matchday ${f.matchday}` : f.stage === 'QF' ? 'Quarter-final' : f.stage === 'SF' ? 'Semi-final' : 'THE FINAL';
    const setup: MatchSetup = {
      home: f.home, away: f.away, humanSide,
      homeFormation: humanSide === 0 ? this.formation : f.home.formation,
      awayFormation: humanSide === 1 ? this.formation : f.away.formation,
      halfMinutes: this.halfMinutes, knockout: f.stage !== 'group', world: this.host.worldFor(f.stage), label: stageLabel,
    };
    this.host.closeOverlay();
    this.host.playMatch(setup, (r) => {
      t.recordUser(f, r);
      t.advance();
      this.showHub();
    });
  }
}
