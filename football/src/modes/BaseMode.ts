import * as THREE from 'three';
import { DIFFICULTY, PITCH } from '../config/constants';
import { clamp, smoothstep } from '../core/math';
import type { CameraMode } from '../engine/CameraRig';
import { TacticalAI, type AIPhase } from '../ai/TacticalAI';
import { GoalkeeperAI } from '../ai/GoalkeeperAI';
import { HumanController, type RestartContext } from '../game/HumanController';
import { KickFactory } from '../game/KickFactory';
import { MatchWorld, type TeamSetup, type WorldConfig } from '../game/MatchWorld';
import type { GameContext } from '../game/GameContext';
import type { Player } from '../entities/Player';
import type { Telemetry } from '../ui/Hud';
import { ShotGuide } from '../game/ShotGuide';

const _focus = new THREE.Vector3();

/**
 * Shared mode skeleton: owns the world, AI brains, human controller,
 * replay recording/playback, audio + HUD event wiring and camera.
 * Concrete modes implement rules in `preStep` / `postStep` / `hudUpdate`.
 */
export abstract class BaseMode {
  readonly world: MatchWorld;
  readonly kicks: KickFactory;
  protected readonly guide: ShotGuide;
  private guideTimer = 0;
  readonly ais: TacticalAI[] = [];
  readonly gks: GoalkeeperAI[] = [];
  human: HumanController | null = null;
  phase: AIPhase = 'play';
  restartCtx: RestartContext | null = null;
  paused = false;
  replaying = false;
  protected gameplayCamera: CameraMode;
  protected readonly unsubs: (() => void)[] = [];
  /** shot telemetry tracking */
  protected telemetry: (Telemetry & { active: boolean; origin: THREE.Vector3; dir: THREE.Vector3; t: number }) | null = null;
  abstract readonly title: string;
  protected allowReplayKey = true;
  private replaySpeed = 0.5;

  constructor(protected readonly ctx: GameContext, config: WorldConfig, teams: TeamSetup[]) {
    this.world = new MatchWorld(ctx.pipeline.renderer, config, teams);
    this.kicks = new KickFactory(this.world);
    this.guide = new ShotGuide(this.world);
    this.gameplayCamera = ctx.settings.camera;
  }

  /** Create team AIs + keepers for every team in the world. */
  protected setupTeamBrains(humanSide: 0 | 1 | null): void {
    for (const team of this.world.teams) {
      if (!team) continue;
      const ai = new TacticalAI(this.world, team, this.kicks);
      this.ais.push(ai);
      const gk = team.gk;
      if (gk) {
        const side = (-team.attackDir) as 1 | -1;
        const diffFn = (): typeof DIFFICULTY.legendary => this.world.difficultyFor(gk);
        this.gks.push(new GoalkeeperAI(this.world, gk, team, this.kicks, diffFn, side));
      }
      if (humanSide === team.side) {
        this.human = new HumanController(this.world, team, this.ctx.input, this.ctx.camera, this.kicks, ai);
      }
    }
  }

  enter(): void {
    const { pipeline, camera, hud, audio, replay } = this.ctx;
    pipeline.setScene(this.world.scene, camera.camera);
    const look = this.world.env.look;
    pipeline.setExposure(look.exposure);
    pipeline.setBloom(look.bloomStrength, look.bloomThreshold);
    camera.setMode(this.gameplayCamera, true);
    replay.setSources(this.world.replaySources());
    audio.setCrowdLevel(this.world.stadium.crowdLevel);
    audio.setRain(this.world.env.rainIntensity);
    hud.show(true);
    hud.showLegend(this.ctx.settings.legend, this.ctx.input.lastDevice);
    this.wireEvents();
  }

  private wireEvents(): void {
    const { audio, hud, camera } = this.ctx;
    const ev = this.world.events;
    this.unsubs.push(
      ev.on('kick', (e) => {
        audio.kick(clamp(e.speed / 30, 0.1, 1));
        if (e.isShot) {
          audio.swell(0.55);
          this.beginTelemetry(e.speed, e.spinRpm, e.xG);
        }
      }),
      ev.on('bounce', (e) => audio.bounce(e.speed)),
      ev.on('post', (e) => {
        audio.post(e.speed);
        camera.shake(0.12);
        if (e.speed > 6) hud.toast('OFF THE WOODWORK!', 'gold');
        this.world.stadium.celebrate(0.8);
      }),
      ev.on('net', (e) => audio.net(e.speed)),
      ev.on('save', (e) => {
        audio.save();
        this.world.stadium.celebrate(0.7);
        if (e.spectacular) hud.toast(e.caught ? 'WHAT A CATCH!' : 'STUNNING SAVE!', 'gold');
        else hud.toast(e.caught ? 'Comfortable catch' : 'Parried!', 'info');
        this.finishTelemetry(e.caught ? 'Caught by keeper' : 'Saved');
      }),
      ev.on('whistle', (e) => audio.whistle(e.kind)),
      ev.on('toast', (e) => hud.toast(e.text, e.tone)),
      ev.on('skill', (e) => {
        if (e.name !== 'feint' && this.human?.player?.id === e.playerId) hud.toast(e.success ? e.name.toUpperCase() : `${e.name} failed`, e.success ? 'good' : 'bad', 1400);
      }),
    );
  }

  // ---------------- telemetry ----------------

  protected beginTelemetry(speed: number, spinRpm: number, xG: number): void {
    const v = this.world.ball.v;
    this.telemetry = {
      active: true, speedKmh: speed * 3.6, spinRpm, curve: 0, xG, result: 'In flight…',
      origin: this.world.ball.p.clone(), dir: new THREE.Vector3(v.x, 0, v.z).normalize(), t: 0,
    };
  }

  protected finishTelemetry(result: string): void {
    if (this.telemetry && this.telemetry.active) {
      this.telemetry.active = false;
      this.telemetry.result = result;
    }
  }

  private updateTelemetry(dt: number): void {
    const t = this.telemetry;
    if (!t || !t.active) return;
    t.t += dt;
    const b = this.world.ball.p;
    const rx = b.x - t.origin.x, rz = b.z - t.origin.z;
    const along = rx * t.dir.x + rz * t.dir.z;
    const lat = Math.abs(rx * t.dir.z - rz * t.dir.x);
    if (along > 0) t.curve = Math.max(t.curve, lat);
    if (t.t > 5 || (this.world.ball.speed < 1 && t.t > 0.6)) this.finishTelemetry('Shot finished');
  }

  // ---------------- loop ----------------

  /** Mode logic before AI/controllers (rules, restarts). */
  protected preStep(_dt: number): void {}
  /** Mode logic after the world step. */
  protected postStep(_dt: number): void {}
  /** Per-frame HUD updates. */
  protected hudUpdate(_dt: number): void {}
  /** Restart / reset key in training modes. */
  protected onReset(): void {}

  protected humanPlayer(): Player | null {
    return this.human?.player ?? null;
  }

  fixedUpdate(dt: number): void {
    const input = this.ctx.input;
    if (input.pressed('mute')) this.ctx.hud.toast(this.ctx.audio.toggleMute() ? 'Audio muted' : 'Audio on');
    if (input.pressed('legend')) {
      this.ctx.settings.legend = !this.ctx.settings.legend;
      this.ctx.hud.showLegend(this.ctx.settings.legend, input.lastDevice);
    }
    if (this.replaying) {
      if (input.key('Digit1')) this.setReplaySpeed(0.25);
      if (input.key('Digit2')) this.setReplaySpeed(0.5);
      if (input.key('Digit3')) this.setReplaySpeed(1);
      if (input.pressed('jockey') || input.pressed('pause') || input.pressed('pass')) this.stopReplay();
      return;
    }
    if (this.paused) return;
    if (input.pressed('pause')) {
      this.openPause();
      return;
    }
    if (input.pressed('camera')) {
      this.gameplayCamera = this.ctx.camera.cycleGameplay();
      this.ctx.settings.camera = this.gameplayCamera;
      this.ctx.hud.toast(`Camera: ${this.gameplayCamera.toUpperCase()}`, 'info', 1200);
    }
    if (input.pressed('replay') && this.allowReplayKey) {
      this.startReplay(8, 0.5);
      return;
    }
    if (input.pressed('reset')) this.onReset();

    const a = this.ctx.settings.assists;
    const wa = this.world.assists;
    wa.dribble = a.dribble === 'locked' ? 2 : a.dribble === 'assisted' ? 1 : 0;
    wa.gentle = a.cpuTackles === 'gentle';
    wa.shot = a.shot;
    this.preStep(dt);
    this.human?.update(dt, this.phase, this.restartCtx);
    const humanP = this.humanPlayer();
    for (const ai of this.ais) ai.update(dt, this.phase, humanP);
    for (const gk of this.gks) gk.update(dt, this.phase);
    this.world.step(dt);
    this.postStep(dt);
    this.updateTelemetry(dt);
    this.ctx.replay.record(dt);
  }

  protected openPause(): void {
    this.paused = true;
    this.ctx.openPause({
      title: this.title,
      tactics: this.human?.team?.tactics ?? null,
      resume: () => { this.paused = false; this.ctx.closeOverlay(); },
      restart: () => { this.ctx.closeOverlay(); this.paused = false; this.restart(); },
      quit: () => { this.ctx.closeOverlay(); this.ctx.toMenu(); },
      replay: () => { this.ctx.closeOverlay(); this.paused = false; this.startReplay(8, 0.5); },
    });
  }

  /** Restart the current mode from scratch (default: re-enter). */
  protected restart(): void {
    this.onReset();
  }

  startReplay(seconds: number, speed: number): boolean {
    const ok = this.ctx.replay.start(seconds, speed);
    if (!ok) return false;
    this.replaying = true;
    this.replaySpeed = speed;
    const cam = this.ctx.camera;
    cam.orbitTarget.copy(this.world.ballMesh.mesh.position);
    cam.orbitDist = 12;
    cam.orbitPitch = 0.32;
    cam.orbitYaw = Math.atan2(cam.camera.position.x - cam.orbitTarget.x, cam.camera.position.z - cam.orbitTarget.z);
    cam.setMode('replay', false);
    this.ctx.hud.setReplay(true, speed);
    return true;
  }

  private setReplaySpeed(s: number): void {
    this.replaySpeed = s;
    this.ctx.replay.speed = s;
    this.ctx.hud.setReplay(true, s);
  }

  protected stopReplay(): void {
    if (!this.replaying) return;
    this.ctx.replay.stop();
    this.replaying = false;
    this.ctx.hud.setReplay(false);
    this.ctx.camera.setMode(this.gameplayCamera, true);
    this.onReplayEnd();
  }

  protected onReplayEnd(): void {}

  frameUpdate(dt: number, alpha: number): void {
    const { camera, hud, audio, input } = this.ctx;
    if (this.replaying) {
      const still = this.ctx.replay.update(dt);
      const md = input.consumeMouseDelta();
      if (input.mouseDown) camera.orbit(md.x, md.y);
      else camera.orbitYaw += dt * 0.15;
      const wh = input.consumeWheel();
      if (wh) camera.zoom(wh);
      // orbit target follows the recorded ball smoothly
      camera.orbitTarget.lerp(this.world.ballMesh.mesh.position, Math.min(1, dt * 4));
      camera.update(dt, this.cameraContext());
      this.world.stadium.update(dt, this.world.excitement);
      this.world.env.update(dt, camera.orbitTarget, camera.camera, this.world.wind);
      if (!still) this.stopReplay();
    } else {
      input.consumeMouseDelta();
      input.consumeWheel();
      camera.update(dt, this.cameraContext());
      _focus.copy(this.world.ballMesh.mesh.position);
      this.world.sync(this.paused ? 0 : alpha, this.paused ? 0 : dt, camera.camera, _focus);
      // shooting aids: reticle + predicted path while charging (refreshed at ~30 Hz)
      this.guideTimer -= dt;
      if (this.guideTimer <= 0) {
        this.guideTimer = 1 / 30;
        const pv = this.human?.shotPreview() ?? null;
        this.guide.showAim(pv?.aim ?? null, pv?.v ?? null, pv?.w ?? null, pv?.power ?? 0, pv?.goalX ?? 0);
      }
      this.guide.update(this.paused ? 0 : dt, _focus);
      const hp0 = this.humanPlayer();
      if (hp0 && this.human?.charging) {
        const v = hp0.rig.root.position.clone().setY(2.25).project(camera.camera);
        hud.setFloatPower((v.x * 0.5 + 0.5) * window.innerWidth, (-v.y * 0.5 + 0.5) * window.innerHeight, this.human.power, this.human.charging);
      } else hud.setFloatPower(0, 0, 0, null);
    }
    // crowd excitement from danger
    const b = this.world.ball.p;
    const dGoal = Math.min(Math.hypot(PITCH.halfL - b.x, b.z), Math.hypot(-PITCH.halfL - b.x, b.z));
    const danger = 0.2 + 0.55 * smoothstep(38, 8, dGoal);
    this.world.excitement = danger;
    audio.setExcitement(danger);
    audio.update(dt);
    hud.update(dt);
    const hp = this.humanPlayer();
    hud.setPlayer(hp, this.human?.power ?? 0, this.human?.charging ?? null);
    hud.drawRadar(this.world, hp);
    hud.setFps(this.ctx.fps);
    if (this.telemetry) hud.setTelemetry(this.telemetry);
    this.hudUpdate(dt);
  }

  protected cameraContext(): { ball: THREE.Vector3; ballVel: THREE.Vector3; player: { pos: THREE.Vector3; yaw: number; vel: THREE.Vector3 } | null; attackDir: number } {
    const hp = this.humanPlayer();
    const team = this.human?.team;
    return {
      ball: this.world.ballMesh.mesh.position,
      ballVel: this.world.ball.v,
      player: hp ? { pos: hp.rig.root.position, yaw: hp.yaw, vel: hp.vel } : null,
      attackDir: team ? team.attackDir : 1,
    };
  }

  exit(): void {
    this.ctx.hud.setFloatPower(0, 0, 0, null);
    this.guide.dispose();
    for (const u of this.unsubs) u();
    for (const g of this.gks) g.dispose();
    this.human?.dispose();
    this.ctx.replay.stop();
    this.ctx.hud.setReplay(false);
    this.ctx.hud.setTelemetry(null);
    this.ctx.hud.setInfo(null);
    this.ctx.hud.setHint(null);
    this.ctx.hud.setWind(0, null);
    this.world.dispose();
  }
}
