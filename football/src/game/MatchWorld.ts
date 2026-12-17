import * as THREE from 'three';
import { AI, DIFFICULTY, PHYS, PITCH, PLAYER, TURF, type DifficultyId, type DifficultyParams, type PitchCondition, type TurfParams } from '../config/constants';
import { Emitter, type GameEvents, type KickKind, type TeamSide } from '../core/Events';
import { clamp, closestPointOnSegment, distXZ, dirToYaw, Rng } from '../core/math';
import { InfluenceMap } from '../ai/InfluenceMap';
import { FORMATION_SLOTS, type FormationId } from '../ai/Formations';
import { BallBody, predictTrajectory, type BallCollider, type BallEnv, type ContactInfo, type TrajectorySample } from '../physics/BallPhysics';
import { GoalFrame } from '../physics/GoalFrame';
import { BoundaryBoards } from '../physics/Boundary';
import { dribbleBall } from '../physics/Dribble';
import { rollingSpin } from '../physics/KickSolver';
import { BallMesh } from '../entities/BallMesh';
import type { BallDesignId } from '../entities/BallDesigns';
import { Player, type KickPlan } from '../entities/Player';
import type { KitColors } from '../entities/Kits';
import type { PlayerProfile, TeamInfo } from '../entities/TeamsData';
import { ActiveSkill, SKILLS, type SkillHooks, type SkillId } from '../entities/SkillMoves';
import { Pitch } from '../world/Pitch';
import { Stadium, stadiumInfo, type StadiumId } from '../world/Stadium';
import { Environment, type TimeOfDay, type WeatherId } from '../world/Environment';
import { FloatArraySource, TransformListSource, type ReplaySource } from '../engine/Replay';
import { Team } from './Team';

export interface WorldConfig {
  stadium: StadiumId;
  time: TimeOfDay;
  weather: WeatherId;
  condition: PitchCondition;
  ball: BallDesignId;
  difficulty: DifficultyId;
  /** wind speed m/s (direction random) */
  wind: number;
  highQuality: boolean;
}

export interface TeamSetup {
  info: TeamInfo;
  kit: KitColors;
  formation: FormationId;
  profiles: PlayerProfile[];
  human: boolean;
  statBoost: number;
}

export interface LastKick {
  player: Player;
  kind: KickKind;
  time: number;
  isShot: boolean;
  receiver: Player | null;
  speed: number;
  spin: number;
  origin: THREE.Vector3;
  xG: number;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();

/**
 * The simulation container shared by every game mode: scene graph, ball +
 * aerodynamics, goals/nets, players, possession, tackles, collisions and
 * out-of-play detection. Modes drive it via controllers and listen to events.
 */
export class MatchWorld implements SkillHooks {
  readonly scene = new THREE.Scene();
  readonly events = new Emitter<GameEvents>();
  readonly ball = new BallBody();
  readonly ballMesh: BallMesh;
  readonly goals: [GoalFrame, GoalFrame];
  readonly boards = new BoundaryBoards();
  readonly colliders: BallCollider[];
  readonly pitch: Pitch;
  readonly stadium: Stadium;
  readonly env: Environment;
  readonly teams: Team[] = [];
  readonly players: Player[] = [];
  readonly influence = new InfluenceMap();
  readonly turf: TurfParams;
  readonly wind = new THREE.Vector3();
  private readonly baseWind = new THREE.Vector3();
  readonly ballEnv: BallEnv;
  readonly difficulty: DifficultyParams;
  readonly rng = new Rng((Math.random() * 1e9) | 0);
  readonly predicted: TrajectorySample[] = [];
  private predictTimer = 0;

  owner: Player | null = null;
  possessionTeam: TeamSide | -1 = -1;
  lastKick: LastKick | null = null;
  time = 0;
  /** emit out-of-play / goal-line events */
  detectOut = true;
  ballInPlay = true;
  private kinematic = false;
  private soundCooldown = 0;
  private netCooldown = 0;
  excitement = 0.25;
  /** player-assist settings (copied from Settings by the active mode) */
  readonly assists: { dribble: 0 | 1 | 2; gentle: boolean; shot: boolean } = { dribble: 1, gentle: true, shot: true };
  /** allow the goalkeeper to use hands (set by modes) */
  readonly gkHandlers = new Map<number, (dt: number) => void>();

  constructor(readonly renderer: THREE.WebGLRenderer, readonly config: WorldConfig, teamSetups: TeamSetup[]) {
    this.difficulty = DIFFICULTY[config.difficulty];
    this.turf = TURF[config.condition];
    const ang = Math.random() * Math.PI * 2;
    this.wind.set(Math.cos(ang) * config.wind, 0, Math.sin(ang) * config.wind);
    this.baseWind.copy(this.wind);
    this.ballEnv = { turf: this.turf, wind: this.wind };

    const info = stadiumInfo(config.stadium);
    const palette = teamSetups.length > 0 ? teamSetups.flatMap((t) => [t.kit.shirt, t.kit.secondary, t.kit.shirt]) : ['#c8102e', '#1d4ed8', '#ffffff'];
    this.stadium = new Stadium(info, palette, config.time === 'night');
    this.scene.add(this.stadium.group);
    this.pitch = new Pitch(info.mow, config.condition, config.stadium === 'training');
    this.scene.add(this.pitch.group);
    this.env = new Environment(this.scene, renderer, config.time, config.weather, this.stadium.floodlights, config.highQuality);
    this.scene.add(this.env.group);

    this.goals = [new GoalFrame(1), new GoalFrame(-1)];
    for (const g of this.goals) this.scene.add(g.group);
    this.colliders = [this.goals[0], this.goals[1], this.boards];

    this.ballMesh = new BallMesh(config.ball);
    this.ballMesh.addTo(this.scene);

    teamSetups.forEach((setup, i) => this.addTeam(i as TeamSide, setup));
  }

  addTeam(side: TeamSide, setup: TeamSetup): Team {
    const team = new Team(side, setup.info, setup.kit, setup.formation, setup.human);
    this.teams[side] = team;
    setup.profiles.forEach((profile, i) => {
      const kit = profile.role === 'GK' ? setup.info.gk : setup.kit;
      const p = new Player(side, profile, kit, setup.info.short, setup.statBoost);
      p.slotIndex = i;
      const slot = FORMATION_SLOTS[setup.formation][i];
      p.slotLabel = slot?.label ?? profile.slot;
      p.wideRole = slot?.wide ?? false;
      p.runner = slot?.runner ?? false;
      team.players.push(p);
      this.players.push(p);
      this.scene.add(p.rig.root);
    });
    return team;
  }

  /** Add a standalone player (training mannequins, wall, solo modes). */
  addPlayer(side: TeamSide, profile: PlayerProfile, kit: KitColors, short: string, boost = 0): Player {
    const p = new Player(side, profile, kit, short, boost);
    this.players.push(p);
    this.scene.add(p.rig.root);
    return p;
  }

  removePlayer(p: Player): void {
    const i = this.players.indexOf(p);
    if (i >= 0) this.players.splice(i, 1);
    this.scene.remove(p.rig.root);
    p.rig.dispose();
    if (this.owner === p) this.owner = null;
  }

  teamOf(p: Player): Team | undefined {
    return this.teams[p.team];
  }

  opponentsOf(p: Player): Player[] {
    return this.players.filter((o) => o.team !== p.team && o.active && !o.sentOff);
  }

  teammatesOf(p: Player): Player[] {
    return this.players.filter((o) => o.team === p.team && o !== p && o.active && !o.sentOff);
  }

  /** Goal frame a team attacks. */
  goalAttackedBy(team: TeamSide): GoalFrame {
    const t = this.teams[team];
    const dir = t ? t.attackDir : team === 0 ? 1 : -1;
    return dir > 0 ? this.goals[0] : this.goals[1];
  }

  replaySources(): ReplaySource[] {
    const sources: ReplaySource[] = [new TransformListSource([this.ballMesh.mesh, this.ballMesh.shadow])];
    for (const p of this.players) sources.push(new TransformListSource(p.rig.bones, false));
    for (const g of this.goals) sources.push(new FloatArraySource(g.net.positions, () => g.net.markDirty()));
    return sources;
  }

  setOwner(p: Player | null, silent = false): void {
    const prevTeam = this.possessionTeam;
    if (this.owner === p) return;
    this.owner = p;
    if (p) {
      this.possessionTeam = p.team;
      this.ball.lastTouchPlayer = p.id;
      this.ball.lastTouchTeam = p.team;
      if (!silent) this.events.emit('possession', { playerId: p.id, team: p.team, previousTeam: prevTeam });
    }
  }

  // ---------------- SkillHooks ----------------

  applyFeint(player: Player, dir: THREE.Vector3, strength: number): void {
    let bit = false;
    for (const o of this.opponentsOf(player)) {
      if (o.isGK) continue;
      const d = distXZ(o.pos, player.pos);
      if (d > 3.6) continue;
      const chance = clamp(strength * (0.5 + (player.stats.skill * 15 - o.stats.defending * 0.75) / 100) * (1 - d / 6), 0.04, 0.95);
      if (this.rng.next() < chance) {
        o.offBalance = 0.42 + 0.1 * player.stats.skill / 5;
        o.feintDir.copy(dir);
        bit = true;
      }
    }
    if (bit) this.events.emit('skill', { playerId: player.id, name: 'feint', success: true });
  }

  onNutmeg(player: Player, victim: Player): void {
    victim.nutmegImmune = 0.85;
    victim.offBalance = 0.6;
    victim.forward(victim.feintDir).multiplyScalar(-1);
    this.events.emit('toast', { text: 'NUTMEG!', tone: 'gold' });
    void player;
  }

  claimKinematic(): void {
    this.kinematic = true;
  }

  // ---------------- player actions ----------------

  /** Start a skill move if the player owns the ball and is capable. */
  trySkill(player: Player, id: SkillId, side: number): boolean {
    if (this.owner !== player || player.action !== 'move' || player.skillCooldown > 0) return false;
    let def = SKILLS[id];
    let victim: Player | null = null;
    // contextual nutmeg: step-over input with an opponent squarely in front in an open stance
    if (id === 'stepOver' || id === 'doubleStepOver') {
      const f = player.forward(_a);
      for (const o of this.opponentsOf(player)) {
        if (o.isGK) continue;
        _b.subVectors(o.pos, player.pos).setY(0);
        const d = _b.length();
        const facing = o.forward(_c).dot(f) < -0.6;
        if (d > 0.9 && d < 2.2 && _b.normalize().dot(f) > 0.88 && facing && o.action === 'move' && o.speed < 4.5) {
          def = SKILLS.nutmeg;
          victim = o;
          break;
        }
      }
    }
    const starGap = Math.max(0, def.stars - player.stats.skill);
    if (starGap >= 2) {
      this.events.emit('skill', { playerId: player.id, name: def.name, success: false });
      return false;
    }
    const pFail = 0.03 + starGap * 0.4 + Math.max(0, def.balanceCost - player.balance) * 1.5 + (1 - player.stamina) * 0.08;
    player.balance -= def.balanceCost;
    player.skillCooldown = def.cooldown + def.duration;
    if (this.rng.next() < pFail) {
      // botched: ball squirts away, player stumbles
      this.setOwner(null);
      const ang = this.rng.range(0, Math.PI * 2);
      this.ball.v.set(Math.cos(ang) * 3, 0.2, Math.sin(ang) * 3);
      player.stumble(0.7);
      player.controlCooldown = 0.6;
      this.events.emit('skill', { playerId: player.id, name: def.name, success: false });
      return false;
    }
    player.setAction('skill', def.duration);
    player.skill = new ActiveSkill(def, side, player, victim);
    this.events.emit('skill', { playerId: player.id, name: def.name, success: true });
    return true;
  }

  tryStandingTackle(p: Player): void {
    if (!p.canAct) return;
    p.setAction('tackle', 0.5);
    p.side = this.rng.next() < 0.5 ? 1 : -1;
    p.footTarget.copy(this.ball.p);
    p.hasFootTarget = true;
    p.footWeight = 1;
    this.pendingTackles.push({ p, t: 0.14 });
  }
  private pendingTackles: { p: Player; t: number }[] = [];

  trySlide(p: Player, dir: THREE.Vector3): void {
    if (!p.canAct) return;
    p.startSlide(dir, this.turf);
    this.slideState.set(p.id, { touchedBall: false, fouled: false });
    this.pitch.addSkid(p.pos.x, p.pos.z, dir.x, dir.z, 2.6 * this.turf.slideDistance, this.config.condition === 'dry' ? 0.6 : 1);
  }
  private slideState = new Map<number, { touchedBall: boolean; fouled: boolean }>();

  private resolveStandingTackle(p: Player): void {
    const foot = p.forward(_a).multiplyScalar(0.55).add(p.pos);
    const d = distXZ(foot, this.ball.p);
    const carrier = this.owner;
    if (d > PLAYER.TACKLE_RANGE * 0.75 || this.ball.p.y > 0.7) {
      p.offBalance = 0.35;
      this.events.emit('tackle', { playerId: p.id, success: false, slide: false });
      return;
    }
    if (!carrier || carrier.team === p.team) {
      // loose ball: poke it away / win it
      this.ball.v.set(this.ball.v.x * 0.2 + _a.subVectors(this.ball.p, p.pos).setY(0).normalize().x * 3, 0.1, this.ball.v.z * 0.2 + _a.z * 3);
      this.events.emit('tackle', { playerId: p.id, success: true, slide: false });
      return;
    }
    const ballOff = distXZ(this.ball.p, carrier.controlPoint(_b));
    _c.subVectors(p.pos, carrier.pos).setY(0).normalize();
    const fromBehind = carrier.forward(_b).dot(_c) < -0.4;
    const timing = this.difficultyFor(p).tackleTiming;
    let prob = 0.42 + (p.stats.defending - carrier.stats.dribbling) / 110 + ballOff * 0.55 + (timing - 0.6) * 0.35 - (carrier.action === 'skill' ? 0.25 : 0);
    if (carrier.offBalance > 0) prob += 0.2;
    if (p.human) prob += 0.18;
    if (carrier.human && this.assists.gentle) prob -= 0.25;
    prob = clamp(prob, 0.06, 0.92);
    if (this.rng.next() < prob) {
      this.setOwner(null);
      const winIt = this.rng.next() < 0.55 + (p.stats.defending - 70) / 100;
      if (winIt) {
        this.ball.p.x = foot.x;
        this.ball.p.z = foot.z;
        this.ball.v.set(p.vel.x, 0, p.vel.z);
        this.setOwner(p);
      } else {
        const ang = dirToYaw(_c.x, _c.z) + this.rng.range(-1.2, 1.2);
        this.ball.v.set(-Math.sin(ang) * 4.5, 0.4, -Math.cos(ang) * 4.5);
      }
      carrier.controlCooldown = 0.45;
      carrier.offBalance = 0.3;
      this.ball.lastTouchPlayer = p.id;
      this.ball.lastTouchTeam = p.team;
      this.events.emit('tackle', { playerId: p.id, success: true, slide: false });
      if (fromBehind && this.rng.next() < 0.35) {
        carrier.fall(1.1);
        this.events.emit('foul', { offenderId: p.id, victimId: carrier.id, pos: carrier.pos.clone(), severity: 0.45 });
      }
    } else {
      p.offBalance = 0.55;
      p.stumble(0.4);
      this.events.emit('tackle', { playerId: p.id, success: false, slide: false });
      if (fromBehind && this.rng.next() < 0.5) {
        carrier.fall(1.2);
        this.events.emit('foul', { offenderId: p.id, victimId: carrier.id, pos: carrier.pos.clone(), severity: 0.55 });
      }
    }
  }

  private updateSlides(): void {
    for (const p of this.players) {
      if (p.action !== 'slide') continue;
      const st = this.slideState.get(p.id);
      if (!st || p.actionTime > p.actionDuration * 0.8) continue;
      const dir = p.forward(_a);
      const foot = _b.copy(dir).multiplyScalar(0.95).add(p.pos);
      if (!st.touchedBall && distXZ(foot, this.ball.p) < 0.72 && this.ball.p.y < 0.55) {
        st.touchedBall = true;
        if (this.owner && this.owner !== p) {
          this.owner.controlCooldown = 0.5;
          this.owner.offBalance = 0.3;
        }
        this.setOwner(null);
        const side = this.rng.range(-0.6, 0.6);
        const sp = 7 + this.rng.range(0, 6);
        this.ball.kick(new THREE.Vector3(dir.x + side * dir.z, 0.15, dir.z - side * dir.x).normalize().multiplyScalar(sp), new THREE.Vector3(), p.id, p.team);
        this.events.emit('tackle', { playerId: p.id, success: true, slide: true });
      }
      if (st.fouled) continue;
      for (const o of this.opponentsOf(p)) {
        if (o.action === 'fallen' || o.action === 'dive') continue;
        if (distXZ(foot, o.pos) < 0.75 || distXZ(p.pos, o.pos) < 0.6) {
          o.fall(1.3);
          if (!st.touchedBall) {
            st.fouled = true;
            _c.subVectors(p.pos, o.pos).setY(0).normalize();
            const behind = o.forward(_n).dot(_c) < -0.3;
            const severity = clamp(0.5 + (behind ? 0.35 : 0) + p.speed * 0.02, 0, 1);
            this.events.emit('foul', { offenderId: p.id, victimId: o.id, pos: o.pos.clone(), severity });
          }
          break;
        }
      }
    }
  }

  difficultyFor(p: Player): DifficultyParams {
    const t = this.teams[p.team];
    return t && t.human ? DIFFICULTY.worldclass : this.difficulty;
  }

  // ---------------- kicks ----------------

  private resolveKick(p: Player): void {
    const plan = p.kickPlan as KickPlan;
    p.kickDone = true;
    const foot = p.forward(_a).multiplyScalar(0.45).add(p.pos);
    const d = distXZ(foot, this.ball.p);
    const maxH = plan.contact === 'head' ? PLAYER.HEADER_MAX + p.jump : plan.contact === 'volley' ? 1.45 : 1.0;
    const reach = plan.assisted ? 1.8 : plan.contact === 'head' ? 1.1 : PLAYER.KICK_REACH;
    const ownedByOther = this.owner && this.owner !== p;
    if (d > reach || this.ball.p.y > maxH || (ownedByOther && d > reach * 0.7)) return; // whiff
    if (ownedByOther && this.owner) this.owner.controlCooldown = 0.4;
    if (this.owner === p || ownedByOther) this.setOwner(null, true);
    this.ball.frozen = false;
    if (this.ball.p.y < PHYS.BALL_RADIUS + 0.02) this.ball.p.y = PHYS.BALL_RADIUS + 0.01;
    this.ball.kick(plan.v, plan.w, p.id, p.team);
    p.controlCooldown = 0.32;
    p.ignoreBallTime = 0.18;
    const speed = plan.v.length();
    const spinRpm = (plan.w.length() * 60) / (Math.PI * 2);
    this.lastKick = {
      player: p, kind: plan.kind, time: this.time, isShot: plan.isShot, receiver: plan.receiver,
      speed, spin: spinRpm, origin: this.ball.p.clone(), xG: plan.xG,
    };
    this.predictTimer = 0;
    this.events.emit('kick', { playerId: p.id, team: p.team, kind: plan.kind, speed, spinRpm, isShot: plan.isShot, xG: plan.xG });
  }

  // ---------------- possession / dribbling ----------------

  private updatePossession(dt: number): void {
    const ball = this.ball;
    const o = this.owner;
    if (o) {
      if (o.sentOff || !o.active || !o.canControlBall) {
        this.setOwner(null, true);
      } else if (o.action === 'gkHold' || (o.action === 'throw' && !o.kickDone)) {
        // ball in the hands
        const f = o.forward(_a);
        const throwing = o.action === 'throw';
        const t = throwing ? Math.min(1, o.actionTime / Math.max(0.01, o.actionDuration)) : 0;
        const h = throwing ? (t < 0.5 ? 2.25 : 2.25 - (t - 0.5) * 1.5) : 1.05 + o.jump;
        ball.prevP.copy(ball.p);
        ball.p.set(o.pos.x + f.x * (throwing ? -0.05 : 0.32), h * o.rig.scale, o.pos.z + f.z * (throwing ? -0.05 : 0.32));
        ball.v.copy(o.vel);
        ball.w.set(0, 0, 0);
        this.kinematic = true;
        return;
      } else if (o.action === 'skill') {
        return;
      } else {
        const cp = o.controlPoint(_a);
        const d = distXZ(cp, ball.p);
        if (d > 1.6 || ball.p.y > 1.35) {
          this.setOwner(null, true);
        } else {
          dribbleBall(o, ball, dt, () => this.rng.next());
          return;
        }
      }
    }

    // acquisition
    if (ball.frozen) return;
    let best: Player | null = null;
    let bestD = Infinity;
    for (const p of this.players) {
      if (!p.canControlBall || p.ignoreBallTime > 0 || p.action === 'kick') continue;
      if (p.nutmegImmune > 0 && ball.p.y < 0.5) continue;
      const ctrl = p.stats.ballControl / 100;
      const reach = PLAYER.CONTROL_REACH + 0.25 * ctrl;
      const cp = p.controlPoint(_a, 0.3);
      const d = distXZ(cp, ball.p);
      const hMax = 0.75 + (p.action === 'move' ? 0.75 : 0); // chest control up to ~1.5 m
      if (d < reach && ball.p.y < hMax + p.jump && d < bestD) {
        best = p;
        bestD = d;
      }
    }
    if (!best) return;
    const p = best;
    const ctrl = p.stats.ballControl / 100;
    _b.subVectors(ball.v, p.vel);
    const rel = _b.length();
    const settle = 8 + 15 * ctrl;
    const lofted = ball.p.y > 0.45;
    let quality = ctrl * (0.75 + 0.25 * p.stamina) - Math.max(0, rel - settle) * 0.06 - (lofted ? 0.12 : 0) - (p.offBalance > 0 ? 0.3 : 0);
    if (p.human) quality += 0.12;
    const heavy = !(p.human && this.assists.dribble > 0) && rel > settle * 0.6 && this.rng.next() > quality + 0.35;
    if (heavy) {
      // heavy first touch: ball bobbles off
      const ang = this.rng.range(-0.8, 0.8);
      const c = Math.cos(ang), s = Math.sin(ang);
      const vx = ball.v.x * 0.35 + p.vel.x * 0.4, vz = ball.v.z * 0.35 + p.vel.z * 0.4;
      ball.v.set(vx * c - vz * s, Math.min(2, rel * 0.08), vx * s + vz * c);
      p.controlCooldown = 0.22;
      ball.lastTouchPlayer = p.id;
      ball.lastTouchTeam = p.team;
      if (this.possessionTeam !== p.team) this.possessionTeam = p.team;
      return;
    }
    // controlled first touch: kill the ball in front of the feet
    const f = p.forward(_a);
    ball.v.set(p.vel.x + f.x * 0.5, Math.min(0, ball.v.y), p.vel.z + f.z * 0.5);
    if (lofted) ball.v.y = -1;
    rollingSpin(ball.v, ball.w);
    p.touchTimer = 0.25;
    this.setOwner(p);
  }

  // ---------------- collisions ----------------

  private ballPlayerCollisions(): void {
    const ball = this.ball;
    const r = PHYS.BALL_RADIUS;
    for (const p of this.players) {
      if (!p.active || p.sentOff) continue;
      if (p === this.owner) continue;
      if (p.ignoreBallTime > 0) continue;
      // assist: a human dribbler's ball isn't knocked loose by merely brushing a defender
      if (this.owner && this.owner.human && this.assists.gentle && p.team !== this.owner.team) continue;
      if (p.nutmegImmune > 0 && ball.p.y < 0.6) continue;
      if (this.gkHandlers.has(p.id) && (p.action === 'dive' || p.action === 'smother' || p.action === 'gkHold')) continue;
      const s = p.rig.scale;
      let pr: number = PHYS.PLAYER_BODY_RADIUS;
      if (p.action === 'slide' || p.action === 'fallen') {
        _a.copy(p.pos).setY(0.25);
        p.forward(_b).multiplyScalar(p.action === 'slide' ? 1.0 : 1.5).add(p.pos).setY(0.25);
        pr = 0.25;
      } else {
        _a.set(p.pos.x, 0.12 + p.jump, p.pos.z);
        _b.set(p.pos.x, 1.72 * s + p.jump, p.pos.z);
        // legs are narrower than the torso
        if (ball.p.y < 0.85 + p.jump) pr = 0.17;
        if (p.action === 'wallJump') pr = 0.26;
      }
      closestPointOnSegment(ball.p, _a, _b, _c);
      _n.subVectors(ball.p, _c);
      const d = _n.length();
      if (d >= r + pr || d < 1e-5) continue;
      _n.divideScalar(d);
      ball.p.addScaledVector(_n, r + pr - d);
      _c.subVectors(ball.v, p.vel);
      const vn = _c.dot(_n);
      if (vn < 0) {
        const e = PHYS.BALL_PLAYER_RESTITUTION;
        ball.v.addScaledVector(_n, -(1 + e) * vn);
        ball.w.multiplyScalar(0.45);
        ball.lastTouchPlayer = p.id;
        ball.lastTouchTeam = p.team;
        p.controlCooldown = Math.max(p.controlCooldown, 0.12);
        if (-vn > 12) {
          this.events.emit('toast', { text: 'BLOCKED!', tone: 'info' });
          this.events.emit('bounce', { speed: -vn });
        }
      }
    }
  }

  private separatePlayers(): void {
    const ps = this.players;
    const R2 = PHYS.PLAYER_RADIUS * 2;
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i]!;
      if (!a.active || a.sentOff || a.action === 'fallen') continue;
      for (let j = i + 1; j < ps.length; j++) {
        const b = ps[j]!;
        if (!b.active || b.sentOff || b.action === 'fallen') continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= R2 * R2 || d2 < 1e-8) continue;
        const d = Math.sqrt(d2);
        const pen = R2 - d;
        const nx = dx / d, nz = dz / d;
        const wa = b.stats.physical / (a.stats.physical + b.stats.physical);
        a.pos.x -= nx * pen * wa; a.pos.z -= nz * pen * wa;
        b.pos.x += nx * pen * (1 - wa); b.pos.z += nz * pen * (1 - wa);
        // shoulder-to-shoulder: strong opponent can unsettle a ball carrier
        if (a.team !== b.team && pen > 0.12) {
          const carrier = this.owner === a ? a : this.owner === b ? b : null;
          if (carrier) {
            const other = carrier === a ? b : a;
            if (!(carrier.human && this.assists.gentle) && this.rng.next() < 0.012 * (other.stats.physical - carrier.stats.physical * 0.85) / 10) {
              carrier.controlCooldown = 0.35;
              this.setOwner(null);
              this.events.emit('toast', { text: 'Shrugged off the ball!', tone: 'info' });
            }
          }
        }
      }
    }
  }

  // ---------------- main step ----------------

  private onContact = (c: ContactInfo): void => {
    if (c.kind === 'ground' && c.speed > 1.5 && this.soundCooldown <= 0) {
      this.events.emit('bounce', { speed: c.speed });
      this.soundCooldown = 0.08;
    } else if (c.kind === 'post' && this.soundCooldown <= 0) {
      this.events.emit('post', { speed: c.speed });
      this.soundCooldown = 0.15;
    } else if (c.kind === 'net' && this.netCooldown <= 0) {
      this.events.emit('net', { speed: c.speed });
      this.netCooldown = 0.5;
    } else if (c.kind === 'board' && this.soundCooldown <= 0) {
      this.events.emit('bounce', { speed: c.speed * 0.7 });
      this.soundCooldown = 0.1;
    }
  };

  step(dt: number): void {
    this.time += dt;
    // gusty wind: slow swell plus faster flutter around the base direction
    const bw = this.baseWind, t = this.time;
    const g = 1 + 0.35 * Math.sin(t * 0.37) + 0.15 * Math.sin(t * 1.13 + 1.7);
    const veer = 0.18 * Math.sin(t * 0.21 + 0.4);
    const c = Math.cos(veer), sn = Math.sin(veer);
    this.wind.set((bw.x * c - bw.z * sn) * g, 0, (bw.x * sn + bw.z * c) * g);
    this.soundCooldown -= dt;
    this.netCooldown -= dt;

    // 1. action resolution (kick contact, skills, tackles)
    for (const p of this.players) {
      if ((p.action === 'kick' || p.action === 'header') && p.kickPlan) {
        p.hasFootTarget = true;
        p.footWeight = 1;
        const plan = p.kickPlan;
        const right = p.right(_a);
        p.footTarget.copy(this.ball.p);
        if (plan.contact === 'inside') p.footTarget.addScaledVector(right, -plan.foot * 0.05);
        else if (plan.contact === 'outside') p.footTarget.addScaledVector(right, plan.foot * 0.06);
        else if (plan.contact === 'chip') p.footTarget.y -= 0.07;
        else p.footTarget.y -= 0.03;
        if (!p.kickDone && p.actionTime >= plan.windup) this.resolveKick(p);
      } else if (p.action === 'skill' && p.skill) {
        if (!p.skill.update(p, this.ball, dt, this)) p.setAction('move', 0);
      } else if (p.action !== 'tackle' && p.action !== 'skill') {
        p.footWeight = Math.max(0, p.footWeight - dt * 4);
        if (p.footWeight <= 0) p.hasFootTarget = false;
      }
    }
    for (let i = this.pendingTackles.length - 1; i >= 0; i--) {
      const t = this.pendingTackles[i]!;
      t.t -= dt;
      if (t.t <= 0) {
        this.pendingTackles.splice(i, 1);
        if (t.p.action === 'tackle') this.resolveStandingTackle(t.p);
      }
    }
    this.updateSlides();

    // 2. goalkeeper hand logic (registered by GK AI)
    for (const h of this.gkHandlers.values()) h(dt);

    // 3. possession & dribbling
    this.updatePossession(dt);

    // 4. ball physics
    if (this.kinematic || this.ball.frozen) {
      this.ball.rollVisual(dt);
      if (this.ball.frozen) this.ball.prevP.copy(this.ball.p);
    } else {
      this.ball.step(dt, this.ballEnv, this.colliders, this.onContact);
    }
    this.kinematic = false;

    // 5. ball vs bodies
    if (!this.ball.frozen) this.ballPlayerCollisions();

    // 6. players
    for (const p of this.players) p.update(dt, this.turf);
    this.separatePlayers();
    // keep players inside the arena
    for (const p of this.players) {
      p.pos.x = clamp(p.pos.x, -PITCH.halfL - 4, PITCH.halfL + 4);
      p.pos.z = clamp(p.pos.z, -PITCH.halfW - 3.5, PITCH.halfW + 3.5);
    }

    // 7. nets
    for (const g of this.goals) g.net.step(dt, this.ball.p, PHYS.BALL_RADIUS);

    // 8. rules detection
    if (this.detectOut && this.ballInPlay) this.detectOutOfPlay();

    // 9. AI support data
    this.predictTimer -= dt;
    if (this.predictTimer <= 0) {
      this.predictTimer = AI.PREDICT_UPDATE;
      predictTrajectory(this.ball, this.ballEnv, [], AI.PREDICT_HORIZON, AI.PREDICT_STEP, this.predicted);
    }
    this.influence.update(dt, this.players);
    for (const t of this.teams) if (t && this.possessionTeam === t.side) t.possessionTime += dt;
  }

  private detectOutOfPlay(): void {
    const b = this.ball;
    const r = PHYS.BALL_RADIUS;
    for (const g of this.goals) {
      if (g.crossedLine(b.prevP, b.p, r)) {
        const scoredBy = (this.teams[0] && this.teams[0].attackDir === g.side ? 0 : 1) as TeamSide;
        this.ballInPlay = false;
        this.events.emit('goalLine', { goalSide: g.side, scoredBy, lastTouchId: b.lastTouchPlayer });
        return;
      }
    }
    if (this.owner && (this.owner.action === 'gkHold' || this.owner.action === 'throw')) return;
    const lastTeam = b.lastTouchTeam === -1 ? 0 : b.lastTouchTeam;
    if (Math.abs(b.p.z) > PITCH.halfW + r) {
      this.ballInPlay = false;
      this.events.emit('ballOut', {
        type: 'throw', awardedTo: (1 - lastTeam) as TeamSide,
        pos: new THREE.Vector3(clamp(b.p.x, -PITCH.halfL + 1, PITCH.halfL - 1), 0, Math.sign(b.p.z) * PITCH.halfW),
      });
      return;
    }
    if (Math.abs(b.p.x) > PITCH.halfL + r) {
      const side = Math.sign(b.p.x);
      const defending = (this.teams[0] && this.teams[0].attackDir === -side ? 0 : 1) as TeamSide;
      const attacking = (1 - defending) as TeamSide;
      this.ballInPlay = false;
      if (lastTeam === defending) {
        this.events.emit('ballOut', { type: 'corner', awardedTo: attacking, pos: new THREE.Vector3(side * PITCH.halfL, 0, Math.sign(b.p.z || 1) * PITCH.halfW) });
      } else {
        this.events.emit('ballOut', { type: 'goalkick', awardedTo: defending, pos: new THREE.Vector3(side * (PITCH.halfL - PITCH.sixDepth), 0, Math.sign(b.p.z || 1) * (PITCH.sixHalfW - 1)) });
      }
    }
  }

  /** Earliest time a player could reach the predicted ball path. */
  interceptFor(p: Player, maxHeight = 1.6): { t: number; point: THREE.Vector3 } | null {
    const sp = p.sprintSpeed();
    const reaction = 0.12;
    if (this.predicted.length === 0) return null;
    for (const s of this.predicted) {
      if (s.p.y > maxHeight) continue;
      const d = distXZ(s.p, p.pos) - 0.5;
      if (d <= sp * Math.max(0, s.t - reaction)) return { t: s.t, point: s.p };
    }
    const last = this.predicted[this.predicted.length - 1]!;
    return { t: last.t + distXZ(last.p, p.pos) / sp, point: last.p };
  }

  /** Visual sync with interpolation alpha. */
  sync(alpha: number, dt: number, camera: THREE.Camera, focus: THREE.Vector3): void {
    this.ballMesh.sync(this.ball, alpha);
    for (const p of this.players) p.syncVisual(alpha, dt);
    this.stadium.update(dt, this.excitement);
    this.env.update(dt, focus, camera, this.wind);
    this.pitch.update(dt, focus, this.wind.length());
  }

  setBallDesign(id: BallDesignId): void {
    this.ballMesh.setDesign(id);
  }

  dispose(): void {
    for (const p of this.players) p.rig.dispose();
    this.stadium.dispose();
    this.pitch.dispose();
    this.env.dispose();
    this.events.clear();
    this.scene.clear();
  }
}
