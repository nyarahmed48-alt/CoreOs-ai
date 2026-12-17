import * as THREE from 'three';
import { PITCH } from '../config/constants';
import { clamp, dirToYaw } from '../core/math';
import type { Player } from '../entities/Player';
import type { GameContext } from '../game/GameContext';
import type { WorldConfig } from '../game/MatchWorld';
import type { ShotStyle } from '../physics/KickSolver';
import { h } from '../ui/dom';
import { jumpWall, placeWall } from './SetPieces';
import { TrainingBase, trainingSetups } from './TrainingBase';

export interface FreekickConfig {
  distance: number;
  angleDeg: number;
  wall: number;
  random: boolean;
}

const SPINS: { id: ShotStyle; label: string; key: string }[] = [
  { id: 'curl', label: 'Curl', key: 'Digit1' }, { id: 'dip', label: 'Dip (topspin)', key: 'Digit2' },
  { id: 'knuckle', label: 'Knuckleball', key: 'Digit3' }, { id: 'trivela', label: 'Trivela', key: 'Digit4' },
];

/**
 * Free-kick mode: configurable distance/angle, a 3–5 man jumping wall, an
 * aim marker on the goal (mouse or stick), spin selector (curl / dip /
 * knuckle / trivela), hold-to-power and a live wind indicator.
 */
export class FreekickMode extends TrainingBase {
  readonly title = 'Free-Kick Mode';
  private wall: Player[] = [];
  private aim = new THREE.Vector3(PITCH.halfL, 1.8, 2.4);
  private aimMarker: THREE.Mesh;
  private spin: ShotStyle = 'curl';
  private attempts = 0;
  private goals = 0;
  private streak = 0;
  private state: 'aim' | 'flight' | 'done' = 'aim';
  private timer = 0;
  private charging = false;
  private chargeT = 0;
  private spinEl: HTMLElement;
  private raycaster = new THREE.Raycaster();
  private ballSpot = new THREE.Vector3();

  constructor(ctx: GameContext, config: WorldConfig, private readonly fk: FreekickConfig) {
    super(ctx, config, trainingSetups(['MID'], ['GK', 'DEF', 'DEF', 'DEF', 'MID', 'MID']));
    this.initHuman(true);
    this.initKeeper(0);
    this.gameplayCamera = 'freekick';
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.22, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff35c).multiplyScalar(2), toneMapped: false, side: THREE.DoubleSide, depthTest: false, transparent: true }));
    ring.add(new THREE.Mesh(new THREE.CircleGeometry(0.04, 12), ring.material));
    ring.rotation.y = Math.PI / 2;
    ring.renderOrder = 10;
    this.aimMarker = ring;
    this.world.scene.add(ring);
    this.spinEl = h('div', { class: 'spinsel' });
    for (const p of this.world.teams[1]!.players) if (!p.isGK) p.aiEnabled = false;
  }

  override enter(): void {
    super.enter();
    this.ctx.hud.configure({ scoreboard: false, radar: false, player: true });
    this.ctx.hud.root.appendChild(this.spinEl);
    this.renderSpinSelector();
    this.ctx.hud.setHint('Aim: mouse / WASD · Spin: 1-4 · Hold K to shoot · R new position · Shift+R same spot');
    this.unsubs.push(
      this.world.events.on('goalLine', () => this.end(true)),
      this.world.events.on('ballOut', () => this.end(false)),
      this.world.events.on('save', () => { if (this.state === 'flight') this.timer = Math.max(this.timer, 2.2); }),
    );
    this.setupKick(!this.fk.random);
  }

  private renderSpinSelector(): void {
    this.spinEl.replaceChildren(...SPINS.map((s) => h('div', { class: `chip${s.id === this.spin ? ' sel' : ''}`, onclick: () => { this.spin = s.id; this.renderSpinSelector(); } }, `${s.key.slice(-1)} · ${s.label}`)));
  }

  private setupKick(fixed: boolean): void {
    const r = this.world.rng;
    const dist = fixed ? this.fk.distance : 18 + r.next() * 17;
    const angle = THREE.MathUtils.degToRad(fixed ? this.fk.angleDeg : (r.next() - 0.5) * 70);
    const bx = PITCH.halfL - Math.cos(angle) * dist;
    const bz = Math.sin(angle) * dist;
    this.ballSpot.set(bx, 0, bz);
    const toGoal = new THREE.Vector3(PITCH.halfL - bx, 0, -bz).normalize();
    this.striker.teleport(bx - toGoal.x * 2.2 - toGoal.z * 0.8, bz - toGoal.z * 2.2 + toGoal.x * 0.8, dirToYaw(toGoal.x, toGoal.z));
    this.world.ball.place(bx, 0.11, bz);
    this.world.ball.frozen = true;
    this.world.ballInPlay = true;
    this.world.setOwner(null, true);
    for (const g of this.world.goals) g.net.reset();
    const defs = this.world.teams[1]!.players.filter((p) => !p.isGK);
    for (const d of defs) d.teleport(80, 40, 0);
    this.wall = placeWall(defs, this.ballSpot, PITCH.halfL, clamp(this.fk.wall, 3, 5));
    const gk = this.keeperAI?.gk;
    if (gk) {
      gk.teleport(PITCH.halfL - 1, -Math.sign(bz) * 0.8, dirToYaw(-1, 0));
      this.keeperAI!.state = 'position';
    }
    this.aim.set(PITCH.halfL, 1.9, -Math.sign(bz || 1) * 2.6);
    const cam = this.ctx.camera;
    cam.fkBall.copy(this.ballSpot);
    cam.fkAim.set(PITCH.halfL, 1.2, 0);
    cam.setMode('freekick', true);
    this.state = 'aim';
    this.timer = 0;
    this.charging = false;
  }

  private end(goal: boolean): void {
    if (this.state !== 'flight') return;
    this.state = 'done';
    this.timer = 0;
    this.attempts++;
    if (goal) {
      this.goals++;
      this.streak++;
      this.ctx.hud.bigMessage('GOLAZO!', `${this.telemetry?.speedKmh.toFixed(0) ?? ''} km/h · ${this.telemetry?.curve.toFixed(2) ?? ''} m bend`, 2);
      this.ctx.audio.goal();
      this.world.stadium.celebrate(1.1);
      this.finishTelemetry('GOAL!');
    } else {
      this.streak = 0;
      this.ctx.hud.bigMessage('NO GOAL', '', 1.2);
      this.finishTelemetry('No goal');
    }
  }

  protected override onReset(): void {
    this.setupKick(this.ctx.input.isDown('sprint'));
  }

  protected override preStep(dt: number): void {
    const input = this.ctx.input;
    for (const s of SPINS) if (this.keyPressed(s.key)) { this.spin = s.id; this.renderSpinSelector(); }
    if (this.keyPressed('KeyB')) this.cycleBall();
    this.striker.moveDir.set(0, 0, 0);
    this.phase = this.state === 'aim' ? 'frozen' : 'play';
    if (this.state === 'aim') {
      // stick / keys move the aim point across the goal mouth
      this.aim.z = clamp(this.aim.z + input.move.x * dt * 3.2 * (this.ballSpot.x < PITCH.halfL ? 1 : -1), -(PITCH.goalHalfW - 0.15), PITCH.goalHalfW - 0.15);
      this.aim.y = clamp(this.aim.y + input.move.y * dt * 2.4, 0.2, PITCH.goalHeight - 0.1);
      // mouse ray onto the goal plane
      if (Math.abs(input.mouseNdc.x) < 1 && Math.abs(input.mouseNdc.y) < 1 && input.lastDevice === 'keyboard' && input.move.lengthSq() === 0) {
        this.raycaster.setFromCamera(input.mouseNdc, this.ctx.camera.camera);
        const plane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), PITCH.halfL);
        const hit = new THREE.Vector3();
        if (this.raycaster.ray.intersectPlane(plane, hit)) {
          this.aim.z = clamp(hit.z, -(PITCH.goalHalfW - 0.15), PITCH.goalHalfW - 0.15);
          this.aim.y = clamp(hit.y, 0.2, PITCH.goalHeight - 0.1);
        }
      }
      if (input.pressed('shoot')) {
        this.charging = true;
        this.chargeT = 0;
      }
      if (this.charging) {
        this.chargeT += dt;
        if (input.released('shoot') || this.chargeT > 1.2) {
          this.charging = false;
          this.shoot(clamp(this.chargeT / 1.0, 0.25, 1));
        }
      }
    } else {
      this.timer += dt;
      if (this.state === 'flight' && this.timer > 4.5) this.end(false);
      if (this.state === 'flight' && this.keeperAI && this.world.owner === this.keeperAI.gk) this.end(false);
      if (this.state === 'done' && this.timer > 2.4) this.setupKick(!this.fk.random);
    }
  }

  private shoot(power: number): void {
    const p = this.striker;
    // run-up: player steps into the ball
    p.teleport(this.ballSpot.x - (PITCH.halfL - this.ballSpot.x > 0 ? 0.5 : -0.5), this.ballSpot.z + (this.spin === 'trivela' ? 0.2 : -0.2), dirToYaw(this.aim.x - this.ballSpot.x, this.aim.z - this.ballSpot.z));
    const plan = this.kicks.shot(p, { aim: this.aim.clone(), power: 0.55 + power * 0.45, style: this.spin, errorScale: 0.45 });
    p.startKick({ ...plan, assisted: true, windup: 0.28 });
    this.state = 'flight';
    this.timer = 0;
    jumpWall(this.wall, () => this.world.rng.next());
  }

  protected override hudUpdate(): void {
    this.aimMarker.visible = this.state === 'aim';
    this.aimMarker.position.copy(this.aim);
    this.aimMarker.position.x -= 0.02;
    const hud = this.ctx.hud;
    const cam = this.ctx.camera;
    const w = this.world.wind;
    const r = w.dot(cam.groundRight), f = w.dot(cam.groundForward);
    hud.setWind(w.length(), Math.atan2(-f, r));
    hud.setPlayer(this.striker, this.charging ? Math.min(1, this.chargeT) : 0, this.charging ? 'shot' : null);
    const dist = Math.hypot(PITCH.halfL - this.ballSpot.x, this.ballSpot.z);
    hud.setInfo('Free Kicks', [
      ['Distance', `${dist.toFixed(1)} m`], ['Wall', `${this.wall.length} players`], ['Spin', SPINS.find((s) => s.id === this.spin)!.label],
      ['Goals / Attempts', `${this.goals} / ${this.attempts}`], ['Streak', String(this.streak)],
    ]);
  }

  protected override restart(): void {
    this.goals = this.attempts = this.streak = 0;
    this.setupKick(!this.fk.random);
  }

  override exit(): void {
    this.spinEl.remove();
    super.exit();
  }
}
