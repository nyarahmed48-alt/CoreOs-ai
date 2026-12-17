import { PITCH } from '../config/constants';
import type { TeamSide } from '../core/Events';
import { FORMATION_SLOTS, defaultTactics, type FormationId, type Tactics } from '../ai/Formations';
import type { KitColors } from '../entities/Kits';
import type { Player } from '../entities/Player';
import type { TeamInfo } from '../entities/TeamsData';

export class Team {
  readonly players: Player[] = [];
  tactics: Tactics;
  attackDir: 1 | -1;
  score = 0;
  shots = 0;
  shotsOnTarget = 0;
  xG = 0;
  possessionTime = 0;
  yellows = 0;
  reds = 0;
  fouls = 0;
  corners = 0;
  saves = 0;

  constructor(readonly side: TeamSide, readonly info: TeamInfo, readonly kit: KitColors, formation: FormationId, readonly human: boolean) {
    this.tactics = defaultTactics(formation);
    this.attackDir = side === 0 ? 1 : -1;
  }

  get gk(): Player | undefined {
    return this.players.find((p) => p.isGK && p.active && !p.sentOff);
  }

  get outfield(): Player[] {
    return this.players.filter((p) => !p.isGK && p.active && !p.sentOff);
  }

  get active(): Player[] {
    return this.players.filter((p) => p.active && !p.sentOff);
  }

  /** x of the goal this team defends. */
  get ownGoalX(): number {
    return -this.attackDir * PITCH.halfL;
  }

  get oppGoalX(): number {
    return this.attackDir * PITCH.halfL;
  }

  /** Convert a formation slot to world space for this team. */
  slotWorld(index: number): { x: number; z: number } {
    const slot = FORMATION_SLOTS[this.tactics.formation][index] ?? FORMATION_SLOTS[this.tactics.formation][0]!;
    return { x: this.attackDir * slot.x * PITCH.halfL, z: this.attackDir * slot.z * PITCH.halfW };
  }
}
