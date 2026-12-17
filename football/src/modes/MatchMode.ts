import * as THREE from 'three';
import { DIFFICULTY, PHYS, PITCH } from '../config/constants';
import { clamp, dirToYaw, distXZ, formatClock } from '../core/math';
import type { TeamSide } from '../core/Events';
import type { FormationId } from '../ai/Formations';
import { buildSquad, type TeamInfo } from '../entities/TeamsData';
import { kitDistance } from '../entities/Kits';
import type { Player } from '../entities/Player';
import type { GameContext } from '../game/GameContext';
import type { ChargeAction } from '../game/HumanController';
import type { TeamSetup, WorldConfig } from '../game/MatchWorld';
import type { Team } from '../game/Team';
import type { ShotStyle } from '../physics/KickSolver';
import { showMatchSummary } from '../ui/Screens';
import { BaseMode } from './BaseMode';
import { boxPositions, clearRadius, jumpWall, placeWall, wallSize } from './SetPieces';

export interface MatchSetup {
  home: TeamInfo;
  away: TeamInfo;
  humanSide: TeamSide | null;
  homeFormation: FormationId;
  awayFormation: FormationId;
  halfMinutes: number;
  knockout: boolean;
  world: WorldConfig;
  label?: string;
}

export interface TeamStats {
  goals: number;
  shots: number;
  onTarget: number;
  xG: number;
  possession: number;
  fouls: number;
  yellows: number;
  reds: number;
  corners: number;
  saves: number;
}

export interface MatchResult {
  home: TeamInfo;
  away: TeamInfo;
  goals: [number, number];
  pens: [number, number] | null;
  winner: TeamSide | null;
  stats: [TeamStats, TeamStats];
  scorers: { side: TeamSide; name: string; minute: number }[];
}

type RestartType = 'kickoff' | 'throw' | 'corner' | 'goalkick' | 'freekick' | 'penalty';
type MatchState = 'restart' | 'play' | 'goal' | 'break' | 'shootout' | 'over';

interface RestartInfo {
  type: RestartType;
  team: TeamSide;
  pos: THREE.Vector3;
  taker: Player;
  timer: number;
  aiAt: number;
  wall: Player[];
  shootoutKick: boolean;
}

const R = PHYS.BALL_RADIUS;

export class MatchMode extends BaseMode {
  readonly title: string;
  state: MatchState = 'restart';
  period = 1;
  gameSeconds = 0;
  private periodStart = 0;
  private periodGameLen = 45 * 60;
  private addedTime = 0;
  private realPerPeriod: number;
  private firstKickoff: TeamSide = 0;
  private restartInfo: RestartInfo | null = null;
  private offside: { team: TeamSide; ids: Set<number> } | null = null;
  private goalTimer = 0;
  private scorer: Player | null = null;
  private pendingThrow: { taker: Player; target: THREE.Vector3; power: number } | null = null;
  private shootout: { kicks: [boolean[], boolean[]]; turn: TeamSide; order: [Player[], Player[]]; waiting: number; kickTaken: boolean } | null = null;
  private scorers: MatchResult['scorers'] = [];
  private readonly stats: [TeamStats, TeamStats];
  private ended = false;

  constructor(ctx: GameContext, readonly setup: MatchSetup, private readonly onComplete: ((r: MatchResult) => void) | null) {
    super(ctx, setup.world, MatchMode.teamSetups(setup, DIFFICULTY[setup.world.difficulty].cpuStatBoost));
    this.title = setup.label ?? `${setup.home.name} vs ${setup.away.name}`;
    this.realPerPeriod = setup.halfMinutes * 60;
    const blank = (): TeamStats => ({ goals: 0, shots: 0, onTarget: 0, xG: 0, possession: 0, fouls: 0, yellows: 0, reds: 0, corners: 0, saves: 0 });
    this.stats = [blank(), blank()];
    this.setupTeamBrains(setup.humanSide);
  }

  static teamSetups(s: MatchSetup, cpuBoost: number): TeamSetup[] {
    const awayKit = kitDistance(s.home.home.shirt, s.away.home.shirt) < 0.45 ? s.away.away : s.away.home;
    return [
      { info: s.home, kit: s.home.home, formation: s.homeFormation, profiles: buildSquad(s.home, s.homeFormation), human: s.humanSide === 0, statBoost: s.humanSide === 0 ? 0 : cpuBoost },
      { info: s.away, kit: awayKit, formation: s.awayFormation, profiles: buildSquad(s.away, s.awayFormation), human: s.humanSide === 1, statBoost: s.humanSide === 1 ? 0 : cpuBoost },
    ];
  }

  private team(side: TeamSide): Team {
    return this.world.teams[side]!;
  }

  override enter(): void {
    super.enter();
    const { hud } = this.ctx;
    hud.configure({ scoreboard: true, radar: true, player: this.setup.humanSide !== null });
    const t0 = this.team(0), t1 = this.team(1);
    hud.setTeams(t0.info.short, t1.info.short, t0.kit.shirt, t1.kit.shirt);
    hud.setScore(0, 0);
    this.wireRules();
    if (this.human) {
      const fwd = this.team(this.setup.humanSide!).players.find((p) => p.role === 'FWD') ?? this.team(this.setup.humanSide!).outfield[0]!;
      this.human.setPlayer(fwd);
    }
    this.startKickoff(this.firstKickoff);
    hud.bigMessage(`${t0.info.short} v ${t1.info.short}`, this.setup.label ?? 'Kick-off', 2.2);
  }

  // ---------------- events ----------------

  private wireRules(): void {
    const ev = this.world.events;
    const { hud, audio } = this.ctx;
    this.unsubs.push(
      ev.on('kick', (e) => {
        const ri = this.restartInfo;
        if (ri && e.playerId === ri.taker.id && (this.state === 'restart' || this.state === 'shootout') && this.phase === 'restart') {
          if (this.state === 'shootout' && this.shootout) this.shootout.kickTaken = true;
          this.endRestart(e.isShot);
        }
        if (e.isShot) {
          this.stats[e.team].shots++;
          this.stats[e.team].xG += e.xG;
        }
        // offside snapshot on forward passes
        if (this.state === 'play' && (e.kind === 'pass' || e.kind === 'through' || e.kind === 'lob' || e.kind === 'cross' || e.kind === 'header')) {
          this.snapshotOffside(e.team, e.playerId);
        } else this.offside = null;
      }),
      ev.on('possession', (e) => {
        if (this.state !== 'play') return;
        if (this.offside && this.offside.ids.has(e.playerId) && e.team === this.offside.team) {
          const p = this.world.players.find((x) => x.id === e.playerId)!;
          this.offside = null;
          hud.toast('OFFSIDE', 'bad');
          this.world.events.emit('whistle', { kind: 'short' });
          this.beginRestart('freekick', (1 - e.team) as TeamSide, p.pos.clone());
          return;
        }
        this.offside = null;
      }),
      ev.on('save', (e) => {
        const shooterTeam = (1 - e.team) as TeamSide;
        this.stats[shooterTeam].onTarget++;
        this.stats[e.team].saves++;
      }),
      ev.on('goalLine', (e) => {
        if (this.state === 'shootout') {
          if (this.shootout && !this.shootoutResolved) this.resolveShootoutKick(true);
          return;
        }
        if (this.state !== 'play') return;
        this.onGoal(e.scoredBy, e.lastTouchId);
      }),
      ev.on('ballOut', (e) => {
        if (this.state === 'shootout') {
          if (this.shootout && !this.shootoutResolved && this.shootout.kickTaken) this.resolveShootoutKick(false);
          return;
        }
        if (this.state !== 'play') return;
        this.world.events.emit('whistle', { kind: 'short' });
        if (e.type === 'corner') {
          this.stats[e.awardedTo].corners++;
          hud.toast('CORNER', 'info');
        } else if (e.type === 'goalkick') hud.toast('GOAL KICK', 'info');
        else hud.toast('THROW-IN', 'info', 1200);
        this.finishTelemetry(e.type === 'goalkick' ? 'Wide of the target' : 'Out of play');
        if (e.type === 'goalkick' || e.type === 'corner') audio.ooh();
        this.beginRestart(e.type, e.awardedTo, e.pos);
      }),
      ev.on('foul', (e) => {
        if (this.state !== 'play') return;
        const offender = this.world.players.find((p) => p.id === e.offenderId);
        const victim = this.world.players.find((p) => p.id === e.victimId);
        if (!offender || !victim) return;
        this.stats[offender.team].fouls++;
        this.world.events.emit('whistle', { kind: 'short' });
        hud.toast(`FOUL — ${offender.name}`, 'bad');
        this.decideCard(offender, e.severity);
        const defTeam = this.team(offender.team);
        const inBox = Math.abs(e.pos.x - defTeam.ownGoalX) < PITCH.boxDepth && Math.abs(e.pos.z) < PITCH.boxHalfW;
        if (inBox) {
          hud.bigMessage('PENALTY!', `${victim.name} brought down`, 2);
          this.beginRestart('penalty', victim.team, e.pos.clone());
        } else {
          this.beginRestart('freekick', victim.team, e.pos.clone());
        }
      }),
    );
  }

  private decideCard(p: Player, severity: number): void {
    const rng = this.world.rng;
    let color: 'yellow' | 'red' | null = null;
    if (severity > 0.88 && rng.next() < 0.35) color = 'red';
    else if (severity > 0.55 && rng.next() < severity * 0.75) color = 'yellow';
    if (!color) return;
    if (color === 'yellow') {
      p.yellow++;
      this.stats[p.team].yellows++;
      if (p.yellow >= 2) color = 'red';
    }
    this.world.events.emit('card', { playerId: p.id, color });
    if (color === 'red') {
      this.stats[p.team].reds++;
      this.ctx.hud.toast(`RED CARD — ${p.name}`, 'bad', 3200);
      p.sentOff = true;
      p.setAction('sentOff', 0);
      if (this.world.owner === p) this.world.setOwner(null);
      if (this.human?.player === p) {
        const next = this.team(p.team).outfield[0];
        this.human.setPlayer(next ?? null);
      }
    } else {
      this.ctx.hud.toast(`YELLOW CARD — ${p.name}`, 'gold', 2600);
    }
  }

  private snapshotOffside(team: TeamSide, kickerId: number): void {
    const t = this.team(team);
    const dir = t.attackDir;
    const opp = this.team((1 - team) as TeamSide).active.map((p) => p.pos.x * dir).sort((a, b) => b - a);
    const second = opp[1] ?? PITCH.halfL;
    const ballX = this.world.ball.p.x * dir;
    const ids = new Set<number>();
    for (const p of t.active) {
      if (p.id === kickerId) continue;
      const x = p.pos.x * dir;
      if (x > 0 && x > ballX + 0.2 && x > second + 0.25) ids.add(p.id);
    }
    this.offside = ids.size > 0 ? { team, ids } : null;
  }

  // ---------------- goals ----------------

  private onGoal(scoredBy: TeamSide, lastTouchId: number): void {
    const team = this.team(scoredBy);
    team.score++;
    this.stats[scoredBy].goals++;
    this.stats[scoredBy].onTarget++;
    const toucher = this.world.players.find((p) => p.id === lastTouchId) ?? null;
    const ownGoal = !!toucher && toucher.team !== scoredBy;
    const minute = Math.min(120, Math.floor(this.gameSeconds / 60) + 1);
    const name = toucher ? `${toucher.name}${ownGoal ? ' (OG)' : ''}` : team.info.short;
    this.scorers.push({ side: scoredBy, name, minute });
    this.scorer = toucher && !ownGoal ? toucher : team.outfield.sort((a, b) => distXZ(a.pos, this.world.ball.p) - distXZ(b.pos, this.world.ball.p))[0] ?? null;
    this.ctx.hud.setScore(this.team(0).score, this.team(1).score);
    this.ctx.hud.bigMessage('GOAL!', `${name} ${minute}'`, 3.2);
    this.ctx.audio.goal();
    this.world.stadium.celebrate(1.2);
    this.world.events.emit('whistle', { kind: 'short' });
    this.finishTelemetry('GOAL!');
    this.state = 'goal';
    this.phase = 'frozen';
    this.goalTimer = 0;
    this.offside = null;
    if (this.scorer) {
      const sc = this.scorer;
      const corner = new THREE.Vector3(team.oppGoalX * 0.85, 0, Math.sign(sc.pos.z || 1) * PITCH.halfW * 0.85);
      sc.aiTarget.copy(corner);
    }
  }

  private updateCelebration(dt: number): void {
    this.goalTimer += dt;
    const sc = this.scorer;
    if (sc) {
      const team = this.team(sc.team);
      if (sc.action === 'move' || sc.action === 'celebrate') {
        const d = distXZ(sc.pos, sc.aiTarget);
        if (d > 2 && this.goalTimer < 2.2) {
          sc.moveDir.subVectors(sc.aiTarget, sc.pos).setY(0).normalize();
          sc.sprint = true;
        } else if (sc.action === 'move') {
          sc.moveDir.set(0, 0, 0);
          if (this.world.rng.next() < 0.5) sc.setAction('kneeSlide', 1.2);
          else sc.setAction('celebrate', 3);
        }
      }
      for (const m of team.outfield) {
        if (m === sc) continue;
        if (distXZ(m.pos, sc.pos) > 2.5) {
          m.moveDir.subVectors(sc.pos, m.pos).setY(0).normalize();
          m.sprint = true;
        } else {
          m.moveDir.set(0, 0, 0);
          if (m.action === 'move') m.setAction('celebrate', 2.5);
        }
      }
      for (const o of this.team((1 - sc.team) as TeamSide).active) o.moveDir.set(0, 0, 0);
      const cam = this.ctx.camera;
      if (cam.mode !== 'replay') {
        cam.orbitTarget.copy(sc.pos).setY(1.2);
        cam.orbitDist = 9;
        cam.orbitPitch = 0.25;
        cam.orbitYaw = Math.atan2(-sc.pos.x * 0.1, 1);
        cam.setMode('replay', false);
      }
      cam.orbitTarget.lerp(new THREE.Vector3(sc.pos.x, 1.2, sc.pos.z), Math.min(1, dt * 3));
      cam.orbitYaw += dt * 0.25;
    }
    if (this.goalTimer > 3.6) {
      this.ctx.camera.setMode(this.gameplayCamera, true);
      for (const p of this.world.players) if (p.action === 'celebrate' || p.action === 'kneeSlide') p.setAction('move', 0);
      if (!this.startReplay(6, 0.5)) this.afterGoal();
    }
  }

  protected override onReplayEnd(): void {
    if (this.state === 'goal') this.afterGoal();
  }

  private afterGoal(): void {
    if (this.state !== 'goal') return;
    const conceding = this.scorer ? ((1 - this.scorer.team) as TeamSide) : 0;
    this.startKickoff(conceding);
  }

  // ---------------- restarts ----------------

  private chooseTaker(type: RestartType, team: Team, pos: THREE.Vector3): Player {
    const outs = team.outfield;
    if (type === 'goalkick' && team.gk) return team.gk;
    if (type === 'kickoff') return outs.find((p) => p.role === 'FWD') ?? outs[0]!;
    if (type === 'penalty') return [...outs].sort((a, b) => (b.stats.shotPower + b.stats.ballControl) - (a.stats.shotPower + a.stats.ballControl))[0]!;
    if (type === 'corner' || type === 'freekick') {
      const near = outs.filter((p) => distXZ(p.pos, pos) < 30);
      const pool = near.length ? near : outs;
      if (this.human && this.human.team === team && this.human.player && pool.includes(this.human.player) && type === 'freekick') return this.human.player;
      return [...pool].sort((a, b) => (b.stats.curve + b.stats.passing) - (a.stats.curve + a.stats.passing))[0]!;
    }
    return [...outs].sort((a, b) => distXZ(a.pos, pos) - distXZ(b.pos, pos))[0]!;
  }

  private startKickoff(team: TeamSide): void {
    this.world.ball.place(0, R, 0);
    this.world.ball.frozen = true;
    for (const t of this.world.teams) {
      if (!t) continue;
      t.players.forEach((p, i) => {
        if (p.sentOff) return;
        const s = t.slotWorld(i);
        let x = s.x * 0.92, z = s.z;
        if (x * t.attackDir > -1) x = -t.attackDir * 1;
        if (t.side !== team && Math.hypot(x, z) < PITCH.centerCircle + 0.5) {
          const k = (PITCH.centerCircle + 0.6) / Math.max(0.1, Math.hypot(x, z));
          x *= k;
          z *= k;
        }
        p.teleport(x, z, dirToYaw(t.attackDir, 0));
        p.aiTarget.set(x, 0, z);
        p.stamina = Math.min(1, p.stamina + 0.05);
      });
    }
    const kt = this.team(team);
    const taker = this.chooseTaker('kickoff', kt, this.world.ball.p);
    taker.teleport(-kt.attackDir * 0.45, 0.15, dirToYaw(kt.attackDir, 0));
    taker.aiTarget.copy(taker.pos);
    const mate = kt.outfield.find((p) => p !== taker && p.role === 'FWD') ?? kt.outfield.find((p) => p !== taker && p.role === 'MID');
    if (mate) {
      mate.teleport(-kt.attackDir * 1.2, -2.4, dirToYaw(kt.attackDir, 0));
      mate.aiTarget.copy(mate.pos);
    }
    this.beginRestartCommon('kickoff', team, this.world.ball.p.clone(), taker, []);
    this.world.events.emit('whistle', { kind: 'short' });
  }

  private beginRestart(type: RestartType, team: TeamSide, pos: THREE.Vector3): void {
    const w = this.world;
    const t = this.team(team);
    const opp = this.team((1 - team) as TeamSide);
    const ball = w.ball;
    pos.x = clamp(pos.x, -PITCH.halfL, PITCH.halfL);
    pos.z = clamp(pos.z, -PITCH.halfW, PITCH.halfW);
    let ballPos = pos.clone();
    if (type === 'corner') ballPos.set(Math.sign(pos.x) * (PITCH.halfL - 0.4), 0, Math.sign(pos.z) * (PITCH.halfW - 0.4));
    if (type === 'penalty') ballPos.set(opp.ownGoalX - Math.sign(opp.ownGoalX) * PITCH.penaltySpot, 0, 0);
    if (type === 'freekick') {
      // never inside the defending box for a free kick
      const inBox = Math.abs(ballPos.x - opp.ownGoalX) < PITCH.boxDepth && Math.abs(ballPos.z) < PITCH.boxHalfW;
      if (inBox) ballPos.x = opp.ownGoalX - Math.sign(opp.ownGoalX) * (PITCH.boxDepth + 0.5);
    }
    ball.place(ballPos.x, R, ballPos.z);
    ball.frozen = true;
    w.setOwner(null, true);
    const taker = this.chooseTaker(type, t, ballPos);
    const goalX = t.oppGoalX;
    const toGoal = new THREE.Vector3(goalX - ballPos.x, 0, -ballPos.z).normalize();
    let facing = toGoal.clone();
    if (type === 'throw') facing = new THREE.Vector3(0, 0, -Math.sign(ballPos.z));
    if (type === 'corner') facing = new THREE.Vector3(-Math.sign(ballPos.x) * 0.4, 0, -Math.sign(ballPos.z)).normalize();
    if (type === 'goalkick') facing = new THREE.Vector3(t.attackDir, 0, 0);
    const behind = ballPos.clone().addScaledVector(facing, type === 'throw' ? 0.35 : -0.7);
    if (type === 'throw') behind.z = Math.sign(ballPos.z) * (PITCH.halfW + 0.35);
    taker.teleport(behind.x, behind.z, dirToYaw(facing.x, facing.z));
    taker.aiTarget.copy(taker.pos);
    let wall: Player[] = [];
    const excluded = new Set<Player>([taker]);

    if (type === 'corner') {
      boxPositions(t, opp, ballPos, goalX, excluded);
    } else if (type === 'penalty') {
      for (const p of w.players) {
        if (p === taker || p.isGK || p.sentOff) continue;
        const sx = goalX - Math.sign(goalX) * (PITCH.boxDepth + 1.5 + Math.random() * 3);
        const z = (Math.random() - 0.5) * 30;
        p.teleport(sx, z, dirToYaw(goalX - sx, -z));
        p.aiTarget.copy(p.pos);
      }
      const gkAI = this.gks.find((g) => g.gk.team === opp.side);
      gkAI?.setPenaltyStance();
      this.ctx.camera.setMode('goalkeeper', true);
    } else if (type === 'freekick') {
      const dist = Math.hypot(goalX - ballPos.x, ballPos.z);
      const n = Math.abs(ballPos.z) < 22 ? wallSize(dist) : 0;
      if (n > 0) {
        const defs = opp.outfield.sort((a, b) => distXZ(a.pos, ballPos) - distXZ(b.pos, ballPos));
        wall = placeWall(defs, ballPos, goalX, n);
        wall.forEach((p) => excluded.add(p));
      }
      if (dist < 40) boxPositions(t, opp, ballPos, goalX, excluded);
      clearRadius(opp.active, ballPos, 9.15, null);
    } else if (type === 'goalkick') {
      for (const tm of [t, opp]) tm.players.forEach((p, i) => {
        if (p === taker || p.sentOff || p.isGK) return;
        const s = tm.slotWorld(i);
        let x = s.x * 0.9 + t.attackDir * 6;
        if (tm === opp) x = clamp(x, -PITCH.halfL + PITCH.boxDepth + 1, PITCH.halfL - PITCH.boxDepth - 1);
        p.teleport(x, s.z, p.yaw);
        p.aiTarget.copy(p.pos);
      });
    } else if (type === 'throw') {
      clearRadius(opp.active, ballPos, 2.5, null);
      for (const p of w.players) p.aiTarget.copy(p.pos);
    }
    if (type !== 'penalty') for (const g of this.gks) g.penaltyMode = false;
    for (const g of this.gks) if (!g.penaltyMode) g.gk.aiTarget.copy(g.gk.pos);
    this.beginRestartCommon(type, team, ballPos, taker, wall);
  }

  private beginRestartCommon(type: RestartType, team: TeamSide, pos: THREE.Vector3, taker: Player, wall: Player[]): void {
    this.state = this.state === 'shootout' ? 'shootout' : 'restart';
    this.phase = 'restart';
    this.world.ballInPlay = false;
    this.offside = null;
    this.restartInfo = { type, team, pos, taker, timer: 0, aiAt: 1.4 + this.world.rng.next() * 0.8, wall, shootoutKick: this.state === 'shootout' };
    if (type === 'throw') {
      this.world.setOwner(taker, true);
      taker.setAction('throw', 999);
      taker.kickDone = false;
    }
    const humanTeam = this.human?.team;
    if (this.human && humanTeam && humanTeam.side === team && !taker.isGK) {
      this.human.setPlayer(taker);
      this.human.resetAim(taker.forward());
      this.restartCtx = { taker, type, execute: (k, aim, power, style) => this.humanRestartKick(k, aim, power, style) };
      const hints: Record<RestartType, string> = {
        kickoff: 'Kick-off: aim with stick · J pass', throw: 'Throw-in: aim · J short / I long',
        corner: 'Corner: aim · I cross · J short', goalkick: 'Goal kick', freekick: 'Free kick: aim · K shoot (E finesse, F trivela) · J pass · I lob',
        penalty: 'Penalty: aim with stick · hold K for power',
      };
      this.ctx.hud.setHint(hints[type]);
    } else {
      this.restartCtx = null;
      this.ctx.hud.setHint(null);
    }
  }

  private endRestart(isShot: boolean): void {
    const ri = this.restartInfo;
    if (!ri) return;
    if (ri.wall.length && isShot) jumpWall(ri.wall, () => this.world.rng.next());
    this.restartInfo = ri.shootoutKick ? ri : null;
    this.restartCtx = null;
    this.ctx.hud.setHint(null);
    if (this.state !== 'shootout') {
      this.state = 'play';
      this.phase = 'play';
      this.world.ballInPlay = true;
      if (ri.type === 'penalty') {
        for (const g of this.gks) g.penaltyMode = false;
        this.ctx.camera.setMode(this.gameplayCamera, false);
      }
    } else {
      this.phase = 'play';
      this.world.ballInPlay = true;
      for (const g of this.gks) g.penaltyMode = false;
    }
  }

  private humanRestartKick(kind: ChargeAction, aim: THREE.Vector3, power: number, style: ShotStyle): void {
    const ri = this.restartInfo;
    if (!ri) return;
    const p = ri.taker;
    if (ri.type === 'throw') {
      const target = p.pos.clone().addScaledVector(aim, kind === 'lob' ? 14 + power * 14 : 7 + power * 10);
      this.startThrow(p, target, power);
      return;
    }
    const plan = this.buildRestartPlan(p, kind, aim, power, style);
    if (plan) p.startKick(plan);
  }

  private aimOnGoal(from: THREE.Vector3, aim: THREE.Vector3, goalX: number, height: number): THREE.Vector3 {
    const dx = goalX - from.x;
    const z = Math.abs(aim.x) > 1e-3 && Math.sign(aim.x) === Math.sign(dx) ? from.z + (aim.z / aim.x) * dx : 0;
    return new THREE.Vector3(goalX, 0.3 + height * (PITCH.goalHeight - 0.55), clamp(z, -(PITCH.goalHalfW - 0.3), PITCH.goalHalfW - 0.3));
  }

  private buildRestartPlan(p: Player, kind: ChargeAction, aim: THREE.Vector3, power: number, style: ShotStyle) {
    const team = this.team(p.team);
    const ball = this.world.ball.p;
    const mates = this.world.teammatesOf(p);
    const aligned = mates.filter((m) => !m.isGK).map((m) => {
      const d = new THREE.Vector3().subVectors(m.pos, ball).setY(0);
      const dist = d.length();
      return { m, s: d.normalize().dot(aim) * 2 - dist / 50, dist };
    }).filter((e) => e.s > 0.9).sort((a, b) => b.s - a.s)[0]?.m ?? null;
    let plan;
    switch (kind) {
      case 'shoot': {
        const target = this.aimOnGoal(ball, aim, team.oppGoalX, power * power * 0.85);
        plan = this.kicks.shot(p, { aim: target, power, style, errorScale: 0.75 });
        break;
      }
      case 'lob': {
        const target = aligned ? aligned.pos.clone() : ball.clone().addScaledVector(aim, 15 + power * 35);
        plan = this.kicks.lob(p, target, aligned, power, 0.8, this.restartInfo?.type === 'corner');
        break;
      }
      case 'through': {
        const target = aligned ? aligned.pos.clone().addScaledVector(aim, 6) : ball.clone().addScaledVector(aim, 15 + power * 20);
        plan = this.kicks.throughBall(p, target, aligned, power, 0.8);
        break;
      }
      case 'pass':
      default: {
        const target = aligned ? aligned.pos.clone() : ball.clone().addScaledVector(aim, 8 + power * 20);
        plan = this.kicks.groundPass(p, target, aligned, power, 0.8);
        break;
      }
    }
    plan.assisted = true;
    plan.windup = Math.max(plan.windup, 0.22);
    void 0;
    return plan;
  }

  private startThrow(p: Player, target: THREE.Vector3, power: number): void {
    p.setAction('throw', 0.75);
    p.kickDone = false;
    this.world.setOwner(p, true);
    this.pendingThrow = { taker: p, target, power };
  }

  private updateThrow(): void {
    const t = this.pendingThrow;
    if (!t) return;
    const p = t.taker;
    if (p.action !== 'throw') {
      this.pendingThrow = null;
      return;
    }
    if (p.actionTime / p.actionDuration < 0.55) return;
    p.kickDone = true;
    this.world.setOwner(null, true);
    // released from behind the line: start the flight just inside so it isn't instantly "out"
    const bp = this.world.ball.p;
    bp.z = clamp(bp.z, -PITCH.halfW + 0.3, PITCH.halfW - 0.3);
    bp.x = clamp(bp.x, -PITCH.halfL + 0.3, PITCH.halfL - 0.3);
    this.world.ball.prevP.copy(bp);
    const res = this.kicks.throwTo(p, t.target, false);
    this.world.ball.frozen = false;
    this.world.ball.kick(res.v, res.w, p.id, p.team);
    p.controlCooldown = 0.6;
    p.ignoreBallTime = 0.35;
    this.pendingThrow = null;
    this.world.lastKick = { player: p, kind: 'throw', time: this.world.time, isShot: false, receiver: null, speed: res.v.length(), spin: 0, origin: this.world.ball.p.clone(), xG: 0 };
    this.world.events.emit('kick', { playerId: p.id, team: p.team, kind: 'throw', speed: res.v.length(), spinRpm: 0, isShot: false, xG: 0 });
  }

  private aiRestart(ri: RestartInfo): void {
    const p = ri.taker;
    const w = this.world;
    const team = this.team(ri.team);
    const ball = w.ball.p;
    const mates = w.teammatesOf(p).filter((m) => !m.isGK || ri.type === 'goalkick');
    const openMate = (minD: number, maxD: number): Player | null => {
      let best: Player | null = null;
      let bs = -Infinity;
      for (const m of mates) {
        if (m.isGK) continue;
        if (Math.abs(m.pos.z) > PITCH.halfW - 1.5 || Math.abs(m.pos.x) > PITCH.halfL - 1) continue;
        const d = distXZ(m.pos, ball);
        if (d < minD || d > maxD) continue;
        const s = w.influence.openness(team.side, m.pos.x, m.pos.z) + (m.pos.x * team.attackDir) / 80;
        if (s > bs) {
          bs = s;
          best = m;
        }
      }
      return best;
    };
    switch (ri.type) {
      case 'throw': {
        const m = openMate(4, 22);
        const target = m ? m.pos.clone() : ball.clone().add(new THREE.Vector3(team.attackDir * 10, 0, -Math.sign(ball.z) * 6));
        target.x = clamp(target.x, -PITCH.halfL + 3, PITCH.halfL - 3);
        target.z = clamp(target.z, -PITCH.halfW + 4, PITCH.halfW - 4);
        this.startThrow(p, target, 0.5);
        return;
      }
      case 'kickoff': {
        const m = mates.filter((x) => !x.isGK).sort((a, b) => distXZ(a.pos, ball) - distXZ(b.pos, ball))[0];
        if (m) p.startKick({ ...this.kicks.groundPass(p, m.pos, m, 0.3, 0.6), assisted: true, windup: 0.25 });
        return;
      }
      case 'corner': {
        if (w.rng.next() < 0.15) {
          const m = openMate(5, 16);
          if (m) {
            p.startKick({ ...this.kicks.groundPass(p, m.pos, m, 0.3, 0.8), assisted: true, windup: 0.25 });
            return;
          }
        }
        const inBox = mates.filter((m) => Math.abs(m.pos.x - team.oppGoalX) < 14 && Math.abs(m.pos.z) < 10);
        const tgt = inBox.length ? inBox[Math.floor(w.rng.next() * inBox.length)]!.pos.clone() : new THREE.Vector3(team.oppGoalX - team.attackDir * 7, 0, 0);
        p.startKick({ ...this.kicks.lob(p, tgt, null, 0.7, this.diffErr(), true), assisted: true, windup: 0.28 });
        return;
      }
      case 'goalkick': {
        const short = openMate(8, 25);
        if (short && w.rng.next() < 0.45) p.startKick({ ...this.kicks.groundPass(p, short.pos, short, 0.5, 0.8), assisted: true, windup: 0.25 });
        else {
          const fwd = mates.filter((m) => m.role === 'FWD' || m.role === 'MID').sort((a, b) => (b.pos.x - a.pos.x) * team.attackDir)[0];
          const tgt = fwd ? fwd.pos.clone() : new THREE.Vector3(0, 0, 0);
          p.startKick({ ...this.kicks.lob(p, tgt, fwd ?? null, 0.9, this.diffErr()), assisted: true, windup: 0.3 });
        }
        return;
      }
      case 'penalty': {
        const lateral = (w.rng.next() < 0.5 ? -1 : 1) * (0.55 + w.rng.next() * 0.35);
        const style: ShotStyle = w.rng.next() < 0.05 ? 'chip' : w.rng.next() < 0.5 ? 'finesse' : 'power';
        const aim = this.kicks.aimPoint(p, lateral, w.rng.next() * 0.5);
        const plan = this.kicks.shot(p, { aim, power: 0.7 + w.rng.next() * 0.15, style, errorScale: this.diffErr() * 0.7 });
        p.startKick({ ...plan, assisted: true, windup: Math.max(plan.windup, 0.3) });
        return;
      }
      case 'freekick': {
        const dist = Math.hypot(team.oppGoalX - ball.x, ball.z);
        if (dist < 32 && Math.abs(ball.z) < 22) {
          const styles: ShotStyle[] = ['finesse', 'dip', 'knuckle', 'curl'];
          const style = styles[Math.floor(w.rng.next() * styles.length)]!;
          const far = -Math.sign(ball.z || (w.rng.next() - 0.5));
          const aim = this.kicks.aimPoint(p, far * (0.7 + w.rng.next() * 0.2), 0.55 + w.rng.next() * 0.35);
          const plan = this.kicks.shot(p, { aim, power: 0.75, style, errorScale: this.diffErr() });
          p.startKick({ ...plan, assisted: true, windup: Math.max(plan.windup, 0.3) });
        } else {
          const m = openMate(8, 40);
          if (m && distXZ(m.pos, ball) > 22) p.startKick({ ...this.kicks.lob(p, m.pos, m, 0.6, this.diffErr()), assisted: true, windup: 0.28 });
          else if (m) p.startKick({ ...this.kicks.groundPass(p, m.pos, m, 0.4, this.diffErr()), assisted: true, windup: 0.25 });
          else p.startKick({ ...this.kicks.clearance(p, new THREE.Vector3(team.attackDir, 0, 0)), assisted: true, windup: 0.25 });
        }
        return;
      }
    }
  }

  /** If an AI restart kick whiffed (taker drifted), step back behind the ball and retry. */
  private retryWhiff(ri: RestartInfo): void {
    if (this.restartCtx || ri.aiAt !== 1e9 || ri.type === 'throw' || this.pendingThrow) return;
    if (ri.taker.action !== 'move') return;
    const b = this.world.ball.p;
    const f = ri.taker.forward();
    ri.taker.teleport(b.x - f.x * 0.7, b.z - f.z * 0.7, ri.taker.yaw);
    ri.taker.aiTarget.copy(ri.taker.pos);
    ri.aiAt = ri.timer + 0.6;
  }

  private diffErr(): number {
    return this.world.difficulty.passError;
  }

  // ---------------- clock & periods ----------------

  private periodLabel(): string {
    if (this.state === 'shootout') return 'PENS';
    return ['1ST', '2ND', 'ET1', 'ET2'][this.period - 1] ?? 'FT';
  }

  private updateClock(dt: number): void {
    const scale = this.periodGameLen / (this.period <= 2 ? this.realPerPeriod : this.realPerPeriod / 3);
    this.gameSeconds += dt * scale;
    const elapsed = this.gameSeconds - this.periodStart;
    if (elapsed >= this.periodGameLen && this.addedTime === 0) {
      this.addedTime = 60 + Math.floor(this.world.rng.next() * 3) * 60;
      this.ctx.hud.toast(`+${this.addedTime / 60} min added time`, 'info');
    }
    if (this.addedTime > 0 && elapsed >= this.periodGameLen + this.addedTime) this.endPeriod();
  }

  private endPeriod(): void {
    const { hud } = this.ctx;
    const s0 = this.team(0).score, s1 = this.team(1).score;
    const last = this.period === 2 && !(this.setup.knockout && s0 === s1) || this.period === 4;
    this.world.events.emit('whistle', { kind: last || this.period === 2 ? 'triple' : 'long' });
    this.addedTime = 0;
    if (this.period === 4 && s0 === s1 && this.setup.knockout) {
      this.startShootout();
      return;
    }
    if (last) {
      this.finishMatch();
      return;
    }
    const label = this.period === 1 ? 'HALF TIME' : this.period === 2 ? 'FULL TIME · EXTRA TIME' : 'END OF ET 1ST HALF';
    hud.bigMessage(label, `${this.team(0).info.short} ${s0} - ${s1} ${this.team(1).info.short}`, 2.5);
    this.state = 'break';
    this.phase = 'frozen';
    this.period++;
    this.periodStart = this.period === 2 ? 45 * 60 : this.period === 3 ? 90 * 60 : 105 * 60;
    this.gameSeconds = this.periodStart;
    this.periodGameLen = this.period <= 2 ? 45 * 60 : 15 * 60;
    showMatchSummary(this.ctx.overlay, {
      title: label, result: this.buildResult(), primary: { label: this.period === 2 ? 'Second Half' : 'Continue', fn: () => this.resumeAfterBreak() },
      secondary: null, autoSeconds: 6,
    });
  }

  private resumeAfterBreak(): void {
    this.ctx.closeOverlay();
    for (const t of this.world.teams) if (t) t.attackDir = (-t.attackDir) as 1 | -1;
    for (const g of this.gks) g.goalSide = (-g.goalSide) as 1 | -1;
    for (const p of this.world.players) p.stamina = Math.min(1, p.stamina + 0.35);
    const kick: TeamSide = this.period % 2 === 0 ? ((1 - this.firstKickoff) as TeamSide) : this.firstKickoff;
    this.startKickoff(kick);
  }

  private buildResult(): MatchResult {
    const total = Math.max(0.001, this.team(0).possessionTime + this.team(1).possessionTime);
    this.stats[0].possession = Math.round((this.team(0).possessionTime / total) * 100);
    this.stats[1].possession = 100 - this.stats[0].possession;
    const g: [number, number] = [this.team(0).score, this.team(1).score];
    let pens: [number, number] | null = null;
    let winner: TeamSide | null = g[0] > g[1] ? 0 : g[1] > g[0] ? 1 : null;
    if (this.shootout) {
      pens = [this.shootout.kicks[0].filter(Boolean).length, this.shootout.kicks[1].filter(Boolean).length];
      if (pens[0] !== pens[1]) winner = pens[0] > pens[1] ? 0 : 1;
    }
    return { home: this.setup.home, away: this.setup.away, goals: g, pens, winner, stats: [{ ...this.stats[0] }, { ...this.stats[1] }], scorers: [...this.scorers] };
  }

  private finishMatch(): void {
    if (this.ended) return;
    this.ended = true;
    this.state = 'over';
    this.phase = 'frozen';
    const result = this.buildResult();
    const humanSide = this.setup.humanSide;
    let title = 'FULL TIME';
    if (humanSide !== null && result.winner !== null) title = result.winner === humanSide ? 'VICTORY!' : 'DEFEAT';
    if (result.winner === null) title = 'DRAW';
    this.ctx.hud.bigMessage(title, '', 2);
    showMatchSummary(this.ctx.overlay, {
      title, result,
      primary: this.onComplete ? { label: 'Continue', fn: () => { this.ctx.closeOverlay(); this.onComplete!(result); } } : { label: 'Rematch', fn: () => { this.ctx.closeOverlay(); this.restartMatch(); } },
      secondary: { label: 'Main Menu', fn: () => { this.ctx.closeOverlay(); this.ctx.toMenu(); } },
      autoSeconds: 0,
    });
  }

  private restartMatchFn: (() => void) | null = null;
  setRestartHandler(fn: () => void): void {
    this.restartMatchFn = fn;
  }
  private restartMatch(): void {
    if (this.restartMatchFn) this.restartMatchFn();
  }
  protected override restart(): void {
    this.restartMatch();
  }

  // ---------------- penalty shootout ----------------

  private shootoutResolved = false;

  private startShootout(): void {
    const { hud } = this.ctx;
    hud.bigMessage('PENALTIES', 'Sudden drama', 2.5);
    this.state = 'shootout';
    const order = (side: TeamSide): Player[] => [...this.team(side).outfield].sort((a, b) => (b.stats.shotPower + b.stats.ballControl) - (a.stats.shotPower + a.stats.ballControl));
    this.shootout = { kicks: [[], []], turn: this.firstKickoff, order: [order(0), order(1)], waiting: 0, kickTaken: false };
    this.nextShootoutKick();
  }

  private nextShootoutKick(): void {
    const so = this.shootout!;
    this.shootoutResolved = false;
    so.kickTaken = false;
    so.waiting = 0;
    const side = so.turn;
    const kickTeam = this.team(side), defTeam = this.team((1 - side) as TeamSide);
    // shooters always attack the +x goal
    kickTeam.attackDir = 1;
    defTeam.attackDir = -1;
    const gkAI = this.gks.find((g) => g.gk.team === defTeam.side);
    if (gkAI) gkAI.goalSide = 1;
    const otherGk = this.gks.find((g) => g.gk.team === kickTeam.side);
    if (otherGk) {
      otherGk.gk.teleport(0, -6, 0);
      otherGk.gk.aiTarget.copy(otherGk.gk.pos);
    }
    const idx = so.kicks[side].length % Math.max(1, so.order[side].length);
    const taker = so.order[side][idx]!;
    for (const p of this.world.players) {
      if (p.isGK || p === taker || p.sentOff) continue;
      const k = (p.id % 11) - 5;
      p.teleport(k * 1.2, (p.team === 0 ? -1 : 1) * 2, 0);
      p.aiTarget.copy(p.pos);
    }
    const spot = new THREE.Vector3(PITCH.halfL - PITCH.penaltySpot, 0, 0);
    this.world.ball.place(spot.x, R, 0);
    this.world.ball.frozen = true;
    taker.teleport(spot.x - 1.2, 0.3, dirToYaw(1, 0));
    taker.aiTarget.copy(taker.pos);
    gkAI?.setPenaltyStance();
    this.ctx.camera.setMode('goalkeeper', true);
    this.restartInfo = null;
    this.beginRestartCommon('penalty', side, spot, taker, []);
    this.restartInfo!.shootoutKick = true;
    this.updateShootoutHud();
  }

  private resolveShootoutKick(scored: boolean): void {
    const so = this.shootout!;
    if (this.shootoutResolved) return;
    this.shootoutResolved = true;
    so.kicks[so.turn].push(scored);
    this.ctx.hud.toast(scored ? 'SCORED!' : 'MISSED!', scored ? 'good' : 'bad');
    if (scored) this.ctx.audio.goal();
    else this.ctx.audio.ooh();
    this.updateShootoutHud();
    so.waiting = 0.001;
  }

  private shootoutDecided(): boolean {
    const so = this.shootout!;
    const a = so.kicks[0], b = so.kicks[1];
    const ga = a.filter(Boolean).length, gb = b.filter(Boolean).length;
    if (a.length <= 5 && b.length <= 5) {
      const ra = 5 - a.length, rb = 5 - b.length;
      if (ga + ra < gb || gb + rb < ga) return true;
      return false;
    }
    return a.length === b.length && ga !== gb;
  }

  private updateShootoutHud(): void {
    const so = this.shootout;
    if (!so) return;
    const fmt = (k: boolean[]): string => k.map((x) => (x ? '●' : '✕')).join(' ') || '—';
    this.ctx.hud.setInfo('Penalty Shootout', [[this.team(0).info.short, fmt(so.kicks[0])], [this.team(1).info.short, fmt(so.kicks[1])]]);
  }

  private updateShootout(dt: number): void {
    const so = this.shootout!;
    const ri = this.restartInfo;
    if (!this.shootoutResolved && so.kickTaken) {
      so.waiting += dt;
      const b = this.world.ball;
      const owner = this.world.owner;
      if ((owner && owner.isGK) || so.waiting > 3.2 || (b.speed < 0.6 && so.waiting > 0.8) || (b.v.x < -1 && so.waiting > 0.6)) this.resolveShootoutKick(false);
    } else if (this.shootoutResolved) {
      so.waiting += dt;
      if (so.waiting > 1.6) {
        if (this.shootoutDecided()) {
          this.ctx.hud.setInfo(null);
          this.finishMatch();
          return;
        }
        so.turn = (1 - so.turn) as TeamSide;
        this.nextShootoutKick();
      }
    } else if (ri && this.phase === 'restart') {
      ri.timer += dt;
      if (!this.restartCtx && ri.timer > ri.aiAt) {
        ri.aiAt = 1e9;
        this.aiRestart(ri);
      } else this.retryWhiff(ri);
    }
  }

  // ---------------- loop hooks ----------------

  protected override preStep(dt: number): void {
    this.updateThrow();
    switch (this.state) {
      case 'play':
        this.updateClock(dt);
        break;
      case 'restart': {
        const ri = this.restartInfo;
        if (!ri) {
          this.state = 'play';
          this.phase = 'play';
          break;
        }
        ri.timer += dt;
        if (ri.type === 'throw' && ri.taker.action === 'throw' && !this.pendingThrow) {
          ri.taker.actionTime = 0;
          this.world.setOwner(ri.taker, true);
        }
        if (!this.restartCtx && ri.timer > ri.aiAt) {
          ri.aiAt = 1e9;
          this.aiRestart(ri);
        } else this.retryWhiff(ri);
        if (this.restartCtx && ri.timer > 25) {
          // human idle too long: AI takes it
          this.restartCtx = null;
          this.aiRestart(ri);
        }
        break;
      }
      case 'goal':
        this.updateCelebration(dt);
        break;
      case 'shootout':
        this.updateShootout(dt);
        break;
      default:
        break;
    }
  }

  protected override hudUpdate(): void {
    const label = this.state === 'shootout' ? '' : formatClock(this.gameSeconds);
    this.ctx.hud.setClock(label || 'PENS', this.periodLabel());
  }

  protected override cameraContext() {
    const c = super.cameraContext();
    if (this.state === 'shootout') c.attackDir = 1;
    else if (this.restartInfo && this.restartInfo.type === 'penalty') c.attackDir = this.team(this.restartInfo.team).attackDir;
    return c;
  }
}
