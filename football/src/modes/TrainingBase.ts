import * as THREE from 'three';
import { PHYS } from '../config/constants';
import { dirToYaw, distXZ } from '../core/math';
import type { Role } from '../ai/Formations';
import { BALL_DESIGNS } from '../entities/BallDesigns';
import { TEAMS, buildSquad, type PlayerProfile, type TeamInfo } from '../entities/TeamsData';
import type { Player } from '../entities/Player';
import type { GameContext } from '../game/GameContext';
import type { TeamSetup, WorldConfig } from '../game/MatchWorld';
import { GoalkeeperAI } from '../ai/GoalkeeperAI';
import { HumanController } from '../game/HumanController';
import { BaseMode } from './BaseMode';

/** Pick `n` profiles of a role (cycling) from a club's deterministic squad. */
export function profilesFor(team: TeamInfo, roles: Role[]): PlayerProfile[] {
  const squad = buildSquad(team, '4-3-3');
  const used = new Set<PlayerProfile>();
  return roles.map((r) => {
    const p = squad.find((x) => x.role === r && !used.has(x)) ?? squad.find((x) => !used.has(x) && x.role !== 'GK') ?? squad[1]!;
    used.add(p);
    return p;
  });
}

export function trainingSetups(attackRoles: Role[], defendRoles: Role[], userTeam: TeamInfo = TEAMS[0]!, oppTeam: TeamInfo = TEAMS[1]!): TeamSetup[] {
  return [
    { info: userTeam, kit: userTeam.home, formation: '4-3-3', profiles: profilesFor(userTeam, attackRoles), human: true, statBoost: 0 },
    { info: oppTeam, kit: oppTeam.away, formation: '4-3-3', profiles: profilesFor(oppTeam, defendRoles), human: false, statBoost: 0 },
  ];
}

/**
 * Base for training modes: one human player on team 0 attacking +x, optional
 * keeper on team 1, ball reset helpers, and ball-design cycling.
 */
export abstract class TrainingBase extends BaseMode {
  protected striker!: Player;
  protected keeperAI: GoalkeeperAI | null = null;
  private keyLatch = new Set<string>();

  constructor(ctx: GameContext, config: WorldConfig, teams: TeamSetup[]) {
    super(ctx, config, teams);
    this.allowReplayKey = true;
  }

  protected initHuman(lock = true): void {
    const team = this.world.teams[0]!;
    this.striker = team.players.find((p) => !p.isGK)!;
    this.human = new HumanController(this.world, team, this.ctx.input, this.ctx.camera, this.kicks, null);
    this.human.lockPlayer = lock;
    this.human.setPlayer(this.striker);
  }

  protected initKeeper(boost = 0): void {
    const t1 = this.world.teams[1];
    const gk = t1?.players.find((p) => p.isGK);
    if (!gk || !t1) return;
    if (boost) {
      gk.stats.diving = Math.min(99, gk.stats.diving + boost);
      gk.stats.reflexes = Math.min(99, gk.stats.reflexes + boost);
      gk.stats.handling = Math.min(99, gk.stats.handling + boost);
    }
    this.keeperAI = new GoalkeeperAI(this.world, gk, t1, this.kicks, () => this.world.difficulty, 1);
    this.gks.push(this.keeperAI);
    gk.teleport(51.5, 0, dirToYaw(-1, 0));
  }

  /** Put the ball at a player's feet. */
  protected ballToFeet(p: Player): void {
    const f = p.forward();
    this.world.ball.place(p.pos.x + f.x * 0.45, PHYS.BALL_RADIUS, p.pos.z + f.z * 0.45);
    this.world.ball.frozen = false;
    this.world.ballInPlay = true;
    this.world.setOwner(p, true);
    for (const g of this.world.goals) g.net.reset();
  }

  /** Edge-detect raw keys not in the action map (G, B, digits). */
  protected keyPressed(code: string): boolean {
    const down = this.ctx.input.key(code);
    if (down && !this.keyLatch.has(code)) {
      this.keyLatch.add(code);
      return true;
    }
    if (!down) this.keyLatch.delete(code);
    return false;
  }

  protected cycleBall(): void {
    const i = BALL_DESIGNS.findIndex((d) => d.id === this.world.ballMesh.design);
    const next = BALL_DESIGNS[(i + 1) % BALL_DESIGNS.length]!;
    this.world.setBallDesign(next.id);
    this.ctx.settings.ball = next.id;
    this.ctx.hud.toast(`Ball: ${next.name}`, 'info');
  }

  protected nearest(players: Player[], to: THREE.Vector3): Player | null {
    let best: Player | null = null;
    let bd = Infinity;
    for (const p of players) {
      const d = distXZ(p.pos, to);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }
}
