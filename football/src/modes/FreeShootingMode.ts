import * as THREE from 'three';
import { PITCH } from '../config/constants';
import { distXZ, dirToYaw } from '../core/math';
import type { Player } from '../entities/Player';
import type { GameContext } from '../game/GameContext';
import type { WorldConfig } from '../game/MatchWorld';
import { TrainingBase, trainingSetups } from './TrainingBase';

interface Target {
  mesh: THREE.Mesh;
  center: THREE.Vector3;
  points: number;
  flash: number;
}

/**
 * Free Shooting & Playing: open-pitch sandbox with instant ball reset, goal
 * corner target zones, two wall-pass teammates, optional keeper and live shot
 * telemetry (speed, spin RPM, peak curve deviation, xG).
 */
export class FreeShootingMode extends TrainingBase {
  readonly title = 'Free Shooting & Playing';
  private targets: Target[] = [];
  private mates: Player[] = [];
  private keeperOn = true;
  private shots = 0;
  private goals = 0;
  private targetHits = 0;
  private points = 0;
  private bestSpeed = 0;
  private longest = 0;
  private resetTimer = -1;
  private lastShotFrom = new THREE.Vector3();
  private passBack = new Map<number, number>();

  constructor(ctx: GameContext, config: WorldConfig) {
    super(ctx, config, trainingSetups(['FWD', 'MID', 'MID'], ['GK']));
    this.initHuman(true);
    this.initKeeper(0);
    this.mates = this.world.teams[0]!.players.filter((p) => p !== this.striker);
    this.buildTargets();
  }

  private buildTargets(): void {
    const gx = PITCH.halfL;
    const W = PITCH.goalHalfW - 0.8, T = PITCH.goalHeight - 0.5;
    const spots: [number, number, number][] = [[-W, T, 3], [W, T, 3], [-W, 0.45, 2], [W, 0.45, 2], [0, T + 0.1, 1]];
    for (const [z, y, pts] of spots) {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(pts === 3 ? 0xffd400 : pts === 2 ? 0x22d3ee : 0xa3e635).multiplyScalar(2.2), toneMapped: false, transparent: true, opacity: 0.9 });
      const mesh = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.045, 10, 40), mat);
      mesh.position.set(gx + 0.05, y, z);
      mesh.rotation.y = Math.PI / 2;
      this.world.scene.add(mesh);
      this.targets.push({ mesh, center: mesh.position.clone(), points: pts, flash: 0 });
    }
  }

  override enter(): void {
    super.enter();
    this.ctx.hud.configure({ scoreboard: false, radar: false, player: true });
    this.ctx.hud.setHint('R reset ball · B change ball · G toggle keeper · E/F/I + K finesse/trivela/chip');
    this.resetPositions();
    this.unsubs.push(
      this.world.events.on('goalLine', () => this.onGoal()),
      this.world.events.on('ballOut', () => { this.finishTelemetry('Missed'); this.resetTimer = 1.2; }),
      this.world.events.on('kick', (e) => {
        if (e.isShot) {
          this.shots++;
          this.bestSpeed = Math.max(this.bestSpeed, e.speed * 3.6);
          this.lastShotFrom.copy(this.world.ball.p);
        }
      }),
      this.world.events.on('save', () => { this.resetTimer = 2.2; }),
      this.world.events.on('possession', (e) => {
        const m = this.mates.find((x) => x.id === e.playerId);
        if (m) this.passBack.set(m.id, 0.7);
      }),
    );
  }

  private resetPositions(): void {
    this.striker.teleport(28, 0, dirToYaw(1, 0));
    this.mates[0]?.teleport(24, -14, dirToYaw(0.4, 1));
    this.mates[1]?.teleport(36, 16, dirToYaw(0.3, -1));
    for (const m of this.mates) m.aiTarget.copy(m.pos);
    this.ballToFeet(this.striker);
  }

  private onGoal(): void {
    this.goals++;
    const b = this.world.ball.p;
    const dist = distXZ(this.lastShotFrom, new THREE.Vector3(PITCH.halfL, 0, 0));
    this.longest = Math.max(this.longest, dist);
    let hit: Target | null = null;
    for (const t of this.targets) {
      if (Math.hypot(b.z - t.center.z, b.y - t.center.y) < 0.62) hit = t;
    }
    if (hit) {
      this.targetHits++;
      this.points += hit.points;
      hit.flash = 1.5;
      this.ctx.hud.bigMessage(`TARGET +${hit.points}`, `${this.telemetry ? this.telemetry.speedKmh.toFixed(0) : '?'} km/h`, 1.6);
    } else {
      this.points += 1;
      this.ctx.hud.bigMessage('GOAL', '', 1.2);
    }
    this.ctx.audio.goal();
    this.finishTelemetry(hit ? `TARGET! +${hit.points}` : 'GOAL!');
    this.resetTimer = 1.4;
  }

  protected override onReset(): void {
    // instant reset at the player's feet
    this.world.ballInPlay = true;
    this.ballToFeet(this.striker);
    this.resetTimer = -1;
  }

  protected override preStep(dt: number): void {
    if (this.keyPressed('KeyB')) this.cycleBall();
    if (this.keyPressed('KeyG') && this.keeperAI) {
      this.keeperOn = !this.keeperOn;
      const gk = this.keeperAI.gk;
      gk.active = this.keeperOn;
      this.keeperAI.enabled = this.keeperOn;
      gk.teleport(this.keeperOn ? 51.5 : 70, this.keeperOn ? 0 : 30, dirToYaw(-1, 0));
      this.ctx.hud.toast(this.keeperOn ? 'Keeper ON' : 'Keeper OFF', 'info');
    }
    if (this.resetTimer > 0) {
      this.resetTimer -= dt;
      if (this.resetTimer <= 0) {
        this.ballToFeet(this.striker);
        this.resetTimer = -1;
      }
    }
    // teammates: hold position, return passes to the striker (wall passes)
    for (const m of this.mates) {
      m.faceTarget = this.world.ball.p;
      const t = this.passBack.get(m.id);
      if (this.world.owner === m && t !== undefined) {
        const nt = t - dt;
        this.passBack.set(m.id, nt);
        m.moveDir.set(0, 0, 0);
        if (nt <= 0 && m.canAct) {
          this.passBack.delete(m.id);
          const lead = this.striker.pos.clone().addScaledVector(this.striker.vel, 0.8);
          m.startKick(this.kicks.groundPass(m, lead, this.striker, 0.5, 0.5));
        }
      } else if (this.world.owner !== m) {
        const d = distXZ(m.pos, m.aiTarget);
        if (d > 0.6) m.moveDir.subVectors(m.aiTarget, m.pos).setY(0).normalize().multiplyScalar(Math.min(1, d / 3));
        else m.moveDir.set(0, 0, 0);
      }
    }
    // keeper holding the ball: roll it back out after a moment
    if (this.keeperAI && this.world.owner === this.keeperAI.gk && this.resetTimer < 0) this.resetTimer = 1.8;
    if (this.world.ball.p.x < -10 && !this.world.owner && this.resetTimer < 0) this.resetTimer = 0.5;
  }

  protected override hudUpdate(dt: number): void {
    for (const t of this.targets) {
      t.flash = Math.max(0, t.flash - dt);
      t.mesh.scale.setScalar(1 + Math.sin(t.flash * 18) * 0.25 * Math.min(1, t.flash));
      t.mesh.rotation.x += dt * 0.6;
    }
    this.ctx.hud.setInfo('Free Shooting', [
      ['Shots', String(this.shots)], ['Goals', String(this.goals)], ['Targets hit', String(this.targetHits)],
      ['Points', String(this.points)], ['Fastest', `${this.bestSpeed.toFixed(0)} km/h`], ['Longest goal', `${this.longest.toFixed(1)} m`],
      ['Keeper', this.keeperOn ? 'ON' : 'OFF'],
    ]);
  }

  protected override restart(): void {
    this.shots = this.goals = this.targetHits = this.points = 0;
    this.resetPositions();
  }
}
