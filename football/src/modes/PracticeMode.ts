import * as THREE from 'three';
import { PITCH } from '../config/constants';
import { clamp, dirToYaw, distXZ } from '../core/math';
import type { Player } from '../entities/Player';
import type { GameContext } from '../game/GameContext';
import type { WorldConfig } from '../game/MatchWorld';
import { TrainingBase, trainingSetups } from './TrainingBase';

export type DrillId = 'slalom' | 'rondo' | 'oneVsOne';

export const DRILLS: { id: DrillId; name: string; description: string }[] = [
  { id: 'slalom', name: 'Slalom & Skill Gates', description: 'Dribble through cone gates against the clock. Gold gates need a skill move just before you pass through.' },
  { id: 'rondo', name: 'Passing Rondo', description: '60 seconds: keep the ball from two pressing defenders. Bonus for the lit target and perfect first touches.' },
  { id: 'oneVsOne', name: '1v1 vs Defender + GK', description: '10 attacks against a jockeying defender and the keeper. Beat your man and finish.' },
];

interface Gate {
  a: THREE.Vector3;
  b: THREE.Vector3;
  skill: boolean;
  passed: boolean;
  meshes: THREE.Object3D[];
}

/**
 * Practice drills with scoring and feedback:
 *  - Slalom dribbling with skill-move gates (time trial, medals)
 *  - Timed passing / first-touch rondo vs two pressing defenders
 *  - 1v1 attacking vs a defender and a goalkeeper
 */
export class PracticeMode extends TrainingBase {
  readonly title: string;
  // slalom
  private gates: Gate[] = [];
  private nextGate = 0;
  private time = 0;
  private penalty = 0;
  private running = false;
  private finished = false;
  private lastSkillAt = -10;
  private best = Infinity;
  private finishX = 36;
  // rondo
  private rondoPlayers: Player[] = [];
  private defenders: Player[] = [];
  private spots: THREE.Vector3[] = [];
  private rondoTime = 60;
  private score = 0;
  private passes = 0;
  private perfect = 0;
  private lit = 0;
  private litRing: THREE.Mesh | null = null;
  private lastPasser: Player | null = null;
  // 1v1
  private attempts = 0;
  private goals = 0;
  private attemptState: 'live' | 'done' = 'live';
  private attemptTimer = 0;
  private props: THREE.Object3D[] = [];

  constructor(ctx: GameContext, config: WorldConfig, readonly drill: DrillId) {
    super(ctx, config, drill === 'rondo'
      ? trainingSetups(['MID', 'MID', 'MID', 'MID', 'MID'], ['DEF', 'MID'])
      : drill === 'oneVsOne' ? trainingSetups(['FWD'], ['GK', 'DEF']) : trainingSetups(['FWD'], []));
    this.title = DRILLS.find((d) => d.id === drill)!.name;
    this.initHuman(drill !== 'rondo');
    if (drill === 'oneVsOne') this.initKeeper(0);
    this.defenders = this.world.teams[1]?.players.filter((p) => !p.isGK) ?? [];
  }

  override enter(): void {
    super.enter();
    this.ctx.hud.configure({ scoreboard: false, radar: this.drill === 'rondo', player: true });
    if (this.drill === 'slalom') this.setupSlalom();
    if (this.drill === 'rondo') this.setupRondo();
    if (this.drill === 'oneVsOne') this.setupOneVsOne();
    this.unsubs.push(this.world.events.on('skill', (e) => {
      if (e.success && e.name !== 'feint' && this.human?.player?.id === e.playerId) this.lastSkillAt = this.world.time;
    }));
  }

  // ---------------- slalom ----------------

  private setupSlalom(): void {
    this.world.detectOut = false;
    const cone = new THREE.ConeGeometry(0.17, 0.45, 14);
    const orange = new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.5 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xffc83d, roughness: 0.3, metalness: 0.6, emissive: 0x553300 });
    for (let i = 0; i < 10; i++) {
      const x = -28 + i * 6.4;
      const z = (i % 2 === 0 ? 1 : -1) * (3 + (i % 3));
      const skill = i === 3 || i === 6 || i === 9;
      const a = new THREE.Vector3(x, 0, z - 1.15), b = new THREE.Vector3(x, 0, z + 1.15);
      const meshes: THREE.Object3D[] = [];
      for (const p of [a, b]) {
        const m = new THREE.Mesh(cone, skill ? gold : orange);
        m.position.copy(p).setY(0.22);
        m.castShadow = true;
        this.world.scene.add(m);
        meshes.push(m);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.6, 6), new THREE.MeshStandardMaterial({ color: skill ? 0xffd400 : 0xf4f4f4 }));
        pole.position.copy(p).setY(0.8);
        this.world.scene.add(pole);
        meshes.push(pole);
      }
      this.gates.push({ a, b, skill, passed: false, meshes });
      this.props.push(...meshes);
    }
    const line = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(1.5), toneMapped: false }));
    line.position.set(this.finishX, 0.02, 0);
    this.world.scene.add(line);
    this.props.push(line);
    this.resetSlalom();
    this.ctx.hud.setHint('Dribble through every gate · gold gates: do a skill move (Q + direction) just before · R restart');
  }

  private resetSlalom(): void {
    this.striker.teleport(-34, 0, dirToYaw(1, 0));
    this.ballToFeet(this.striker);
    this.nextGate = 0;
    this.time = 0;
    this.penalty = 0;
    this.running = false;
    this.finished = false;
    for (const g of this.gates) {
      g.passed = false;
      for (const m of g.meshes) m.visible = true;
    }
  }

  private updateSlalom(dt: number): void {
    const p = this.striker;
    const ball = this.world.ball.p;
    if (!this.running && !this.finished && p.speed > 0.5) this.running = true;
    if (!this.running) return;
    this.time += dt;
    // lost the ball
    if (distXZ(ball, p.pos) > 3.2) {
      this.penalty += 2;
      this.ctx.hud.toast('Lost control +2s', 'bad');
      this.ballToFeet(p);
    }
    const g = this.gates[this.nextGate];
    if (g) {
      if (p.prevPos.x < g.a.x && p.pos.x >= g.a.x) {
        const inside = p.pos.z > g.a.z && p.pos.z < g.b.z && ball.z > g.a.z - 0.4 && ball.z < g.b.z + 0.4;
        if (!inside) {
          this.penalty += 3;
          this.ctx.hud.toast('Missed gate +3s', 'bad');
        } else if (g.skill && this.world.time - this.lastSkillAt > 2.6) {
          this.penalty += 2;
          this.ctx.hud.toast('No skill move at gold gate +2s', 'bad');
        } else {
          this.ctx.hud.toast(g.skill ? 'Skill gate ✓' : 'Gate ✓', 'good', 900);
        }
        g.passed = true;
        for (const m of g.meshes) if (m instanceof THREE.Mesh && m.geometry.type === 'CylinderGeometry') m.visible = false;
        this.nextGate++;
      }
    }
    if (p.pos.x > this.finishX && !this.finished) {
      this.finished = true;
      this.running = false;
      for (let i = this.nextGate; i < this.gates.length; i++) this.penalty += 3;
      const total = this.time + this.penalty;
      this.best = Math.min(this.best, total);
      const medal = total < 22 ? 'GOLD' : total < 28 ? 'SILVER' : total < 36 ? 'BRONZE' : 'KEEP PRACTISING';
      this.ctx.hud.bigMessage(`${total.toFixed(2)}s`, medal, 3.5);
      this.ctx.audio.goal();
    }
  }

  // ---------------- rondo ----------------

  private setupRondo(): void {
    this.world.detectOut = false;
    this.rondoPlayers = this.world.teams[0]!.players;
    const R = 9;
    this.rondoPlayers.forEach((p, i) => {
      const a = (i / this.rondoPlayers.length) * Math.PI * 2;
      const pos = new THREE.Vector3(Math.cos(a) * R, 0, Math.sin(a) * R);
      this.spots.push(pos);
      p.teleport(pos.x, pos.z, dirToYaw(-pos.x, -pos.z));
      p.aiTarget.copy(pos);
    });
    this.defenders.forEach((d, i) => d.teleport(i ? 1.5 : -1.5, 0, 0));
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x22d3ee).multiplyScalar(2.5), toneMapped: false, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
    this.litRing = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.95, 40).rotateX(-Math.PI / 2), ringMat);
    this.world.scene.add(this.litRing);
    this.props.push(this.litRing);
    const circle = new THREE.Mesh(new THREE.RingGeometry(R + 2.9, R + 3.05, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
    circle.position.y = 0.02;
    this.world.scene.add(circle);
    this.props.push(circle);
    this.human!.lockPlayer = false;
    this.human!.setPlayer(this.rondoPlayers[0]!);
    this.ballToFeet(this.rondoPlayers[0]!);
    this.pickLit();
    this.unsubs.push(this.world.events.on('possession', (e) => this.onRondoPossession(e.playerId)));
    this.unsubs.push(this.world.events.on('kick', (e) => {
      if (e.team === 0) this.lastPasser = this.world.players.find((x) => x.id === e.playerId) ?? null;
    }));
    this.ctx.hud.setHint('Pass (J) to keep it away · lit ring = bonus target · control switches to the receiver');
  }

  private pickLit(): void {
    const owner = this.world.owner;
    const choices = this.rondoPlayers.filter((p) => p !== owner);
    this.lit = this.rondoPlayers.indexOf(choices[Math.floor(this.world.rng.next() * choices.length)]!);
  }

  private onRondoPossession(id: number): void {
    if (this.rondoTime <= 0) return;
    const p = this.world.players.find((x) => x.id === id);
    if (!p) return;
    if (p.team === 1) {
      this.score -= 2;
      this.ctx.hud.toast('Intercepted −2', 'bad');
      const restartP = this.rondoPlayers[Math.floor(this.world.rng.next() * this.rondoPlayers.length)]!;
      setTimeout(() => {
        if (this.rondoTime > 0) {
          this.ballToFeet(restartP);
          this.human?.setPlayer(restartP);
          this.defenders.forEach((d, i) => d.teleport(i ? 1.5 : -1.5, 0, 0));
        }
      }, 600);
      return;
    }
    if (this.lastPasser && this.lastPasser !== p) {
      this.passes++;
      let pts = 1;
      if (this.rondoPlayers.indexOf(p) === this.lit) {
        pts += 2;
        this.ctx.hud.toast('Target pass +3', 'gold', 1000);
      }
      // first-touch quality: how much relative speed was absorbed cleanly
      const rel = this.world.ball.v.distanceTo(p.vel);
      if (rel < 1.5) {
        pts += 0.5;
        this.perfect++;
      }
      this.score += pts;
      this.lastPasser = null;
      this.pickLit();
    }
  }

  private updateRondo(dt: number): void {
    if (this.rondoTime <= 0) return;
    this.rondoTime -= dt;
    if (this.rondoTime <= 0) {
      this.rondoTime = 0;
      this.ctx.hud.bigMessage(`${this.score.toFixed(1)} PTS`, `${this.passes} passes · ${this.perfect} perfect touches`, 4);
      this.world.events.emit('whistle', { kind: 'long' });
      this.phase = 'frozen';
      return;
    }
    const w = this.world;
    const owner = w.owner;
    // non-controlled attackers hold their spot and face the ball
    this.rondoPlayers.forEach((p, i) => {
      if (p === this.human?.player || p === owner) return;
      const spot = this.spots[i]!;
      const d = distXZ(p.pos, spot);
      p.moveDir.copy(spot).sub(p.pos).setY(0);
      if (d > 0.4) p.moveDir.normalize().multiplyScalar(Math.min(1, d / 2));
      else p.moveDir.set(0, 0, 0);
      p.faceTarget = w.ball.p;
      // receive moving balls
      if (!owner && w.ball.speed > 1 && distXZ(w.ball.p, p.pos) < 4) {
        const i2 = w.interceptFor(p, 1);
        if (i2) p.moveDir.subVectors(i2.point, p.pos).setY(0).clampLength(0, 1);
      }
    });
    // defenders: first presses the ball, second cuts the lane to the lit player
    const [d1, d2] = this.defenders;
    const ball = w.ball.p;
    if (d1) {
      const target = owner && owner.team === 0 ? owner.pos : (w.interceptFor(d1, 1.2)?.point ?? ball);
      d1.moveDir.subVectors(target, d1.pos).setY(0);
      const dd = d1.moveDir.length();
      d1.moveDir.normalize().multiplyScalar(Math.min(1, dd / 2));
      d1.sprint = dd > 3;
      d1.faceTarget = ball;
      if (owner && owner.team === 0 && dd < 1.6 && w.rng.next() < dt * 1.6) w.tryStandingTackle(d1);
    }
    if (d2) {
      const litP = this.rondoPlayers[this.lit]!;
      const target = owner && owner.team === 0 ? owner.pos.clone().lerp(litP.pos, 0.45) : (w.interceptFor(d2, 1.2)?.point ?? ball);
      d2.moveDir.subVectors(target, d2.pos).setY(0);
      const dd = d2.moveDir.length();
      d2.moveDir.normalize().multiplyScalar(Math.min(1, dd / 2));
      d2.sprint = dd > 3;
    }
    // ball escaped the circle
    if (Math.hypot(ball.x, ball.z) > 13 && !owner) {
      this.score -= 1;
      this.ctx.hud.toast('Out of the circle −1', 'bad');
      const p = this.nearest(this.rondoPlayers, ball)!;
      this.ballToFeet(p);
      this.human?.setPlayer(p);
    }
    if (this.litRing) {
      const lp = this.rondoPlayers[this.lit]!;
      this.litRing.position.set(lp.pos.x, 0.03, lp.pos.z);
      this.litRing.rotation.y += dt;
    }
  }

  // ---------------- 1v1 ----------------

  private setupOneVsOne(): void {
    this.unsubs.push(
      this.world.events.on('goalLine', () => this.endAttempt(true)),
      this.world.events.on('ballOut', () => this.endAttempt(false)),
      this.world.events.on('save', () => this.endAttempt(false)),
      this.world.events.on('possession', (e) => { if (e.team === 1) this.endAttempt(false); }),
    );
    this.ctx.hud.setHint('Beat the defender (skills: Q + direction) and finish past the keeper');
    this.newAttempt();
  }

  private newAttempt(): void {
    if (this.attempts >= 10) {
      this.ctx.hud.bigMessage(`${this.goals} / 10`, this.goals >= 7 ? 'ELITE FINISHER' : this.goals >= 4 ? 'SOLID' : 'KEEP WORKING', 4);
      this.attempts = 0;
      this.goals = 0;
    }
    const z = (this.world.rng.next() - 0.5) * 20;
    this.striker.teleport(18, z, dirToYaw(1, 0));
    const d = this.defenders[0];
    if (d) {
      d.teleport(31, z * 0.6, dirToYaw(-1, 0));
      d.offBalance = 0;
    }
    this.keeperAI?.gk.teleport(PITCH.halfL - 1.2, 0, dirToYaw(-1, 0));
    this.ballToFeet(this.striker);
    this.attemptState = 'live';
    this.attemptTimer = 0;
  }

  private endAttempt(goal: boolean): void {
    if (this.attemptState !== 'live') return;
    this.attemptState = 'done';
    this.attemptTimer = 0;
    this.attempts++;
    if (goal) {
      this.goals++;
      this.ctx.hud.bigMessage('GOAL!', `${this.goals} / ${this.attempts}`, 1.5);
      this.ctx.audio.goal();
    } else this.ctx.hud.bigMessage('STOPPED', `${this.goals} / ${this.attempts}`, 1.2);
  }

  private updateOneVsOne(dt: number): void {
    this.attemptTimer += dt;
    const d = this.defenders[0];
    const w = this.world;
    if (d && this.attemptState === 'live') {
      const carrier = w.owner && w.owner.team === 0 ? w.owner : null;
      const goal = new THREE.Vector3(PITCH.halfL, 0, 0);
      if (carrier) {
        const goalSide = goal.clone().sub(carrier.pos).setY(0).normalize();
        const hold = carrier.pos.clone().addScaledVector(goalSide, 1.7);
        d.moveDir.subVectors(hold, d.pos).setY(0);
        const dist = distXZ(d.pos, carrier.pos);
        d.moveDir.clampLength(0, 1);
        d.jockey = dist < 3.5;
        d.sprint = dist > 5;
        d.faceTarget = w.ball.p;
        const exposed = distXZ(w.ball.p, carrier.controlPoint()) > 0.6;
        if (dist < 1.8 && (exposed || w.rng.next() < dt * w.difficulty.tackleTiming * 1.2)) w.tryStandingTackle(d);
      } else {
        const i = w.interceptFor(d, 1.2);
        if (i) d.moveDir.subVectors(i.point, d.pos).setY(0).clampLength(0, 1);
        d.sprint = true;
        d.jockey = false;
      }
    }
    if (this.attemptState === 'live' && this.attemptTimer > 14) this.endAttempt(false);
    if (this.attemptState === 'done' && this.attemptTimer > 1.8) this.newAttempt();
  }

  // ---------------- loop ----------------

  protected override preStep(dt: number): void {
    if (this.keyPressed('KeyB')) this.cycleBall();
    if (this.drill === 'slalom') this.updateSlalom(dt);
    else if (this.drill === 'rondo') this.updateRondo(dt);
    else this.updateOneVsOne(dt);
  }

  protected override onReset(): void {
    if (this.drill === 'slalom') this.resetSlalom();
    else if (this.drill === 'oneVsOne') {
      this.endAttempt(false);
      this.newAttempt();
    } else {
      this.rondoTime = 60;
      this.score = 0;
      this.passes = 0;
      this.perfect = 0;
      this.phase = 'play';
      this.ballToFeet(this.rondoPlayers[0]!);
      this.human?.setPlayer(this.rondoPlayers[0]!);
    }
  }

  protected override hudUpdate(): void {
    const hud = this.ctx.hud;
    if (this.drill === 'slalom') {
      hud.setInfo('Slalom Time Trial', [
        ['Time', `${this.time.toFixed(2)}s`], ['Penalties', `+${this.penalty.toFixed(0)}s`],
        ['Gates', `${this.nextGate} / ${this.gates.length}`], ['Best', this.best < Infinity ? `${this.best.toFixed(2)}s` : '—'],
        ['Medals', 'Gold <22 · Silver <28 · Bronze <36'],
      ]);
    } else if (this.drill === 'rondo') {
      hud.setInfo('Passing Rondo', [
        ['Time left', `${Math.ceil(this.rondoTime)}s`], ['Score', this.score.toFixed(1)], ['Passes', String(this.passes)], ['Perfect touches', String(this.perfect)],
      ]);
    } else {
      hud.setInfo('1v1 Attacking', [
        ['Attempt', `${Math.min(10, this.attempts + 1)} / 10`], ['Goals', String(this.goals)],
        ['Conversion', this.attempts ? `${Math.round((this.goals / this.attempts) * 100)}%` : '—'],
      ]);
    }
    void clamp;
  }

  override exit(): void {
    for (const p of this.props) this.world.scene.remove(p);
    super.exit();
  }
}
