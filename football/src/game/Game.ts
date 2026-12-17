import * as THREE from 'three';
import { DIFFICULTY } from '../config/constants';
import { AudioEngine } from '../engine/Audio';
import { CameraRig, type CameraMode } from '../engine/CameraRig';
import { GameLoop } from '../engine/GameLoop';
import { InputManager } from '../engine/Input';
import { RenderPipeline } from '../engine/Renderer';
import { ReplaySystem } from '../engine/Replay';
import type { BallDesignId } from '../entities/BallDesigns';
import { teamById, type TeamInfo } from '../entities/TeamsData';
import type { FormationId } from '../ai/Formations';
import type { BaseMode } from '../modes/BaseMode';
import { AttractMode, TrophyScene } from '../modes/SceneModes';
import { MatchMode, type MatchResult, type MatchSetup } from '../modes/MatchMode';
import { ChampionshipFlow } from '../modes/ChampionshipMode';
import { PracticeMode, type DrillId } from '../modes/PracticeMode';
import { FreeShootingMode } from '../modes/FreeShootingMode';
import { GoalkeeperMode } from '../modes/GoalkeeperMode';
import { FreekickMode } from '../modes/FreekickMode';
import type { Fixture } from '../modes/Tournament';
import { Hud } from '../ui/Hud';
import { TouchControls } from '../ui/TouchControls';
import { MenuUI, showPauseMenu, type EnvChoice, type MenuHost } from '../ui/Menu';
import { clear, h } from '../ui/dom';
import type { StadiumId } from '../world/Stadium';
import type { GameContext, PauseHandle, Settings } from './GameContext';
import type { WorldConfig } from './MatchWorld';

/**
 * Application root: owns renderer, loop, input, audio, camera, HUD, replay
 * and menus; switches between modes.
 */
const SETTINGS_KEY = 'pitchcraft.settings.v1';

function loadSettings(): Settings {
  const base: Settings = {
    difficulty: 'semipro', ball: 'classic', camera: 'broadcast', quality: 'high', legend: false,
    assists: { dribble: 'assisted', cpuTackles: 'gentle', shot: true },
  };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Settings>;
      return { ...base, ...saved, assists: { ...base.assists, ...(saved.assists ?? {}) } };
    }
  } catch {
    /* storage unavailable: use defaults */
  }
  return base;
}

/** Remember the player's choices between visits (best effort). */
export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}

export class Game implements GameContext, MenuHost {
  readonly pipeline: RenderPipeline;
  readonly input: InputManager;
  readonly audio = new AudioEngine();
  readonly camera = new CameraRig();
  readonly hud: Hud;
  readonly replay = new ReplaySystem(10, 60);
  readonly overlay: HTMLElement;
  readonly settings: Settings = loadSettings();
  private readonly loop: GameLoop;
  private readonly menu: MenuUI;
  private mode: BaseMode | null = null;
  private pauseHandle: PauseHandle | null = null;
  private champ: ChampionshipFlow | null = null;
  private inMenu = true;

  constructor(private readonly container: HTMLElement) {
    const placeholder = new THREE.Scene();
    this.pipeline = new RenderPipeline(container, placeholder, this.camera.camera);
    this.input = new InputManager(this.pipeline.domElement);
    const ui = h('div', { class: 'layer' });
    container.appendChild(ui);
    this.hud = new Hud(ui);
    new TouchControls(this.hud.root, this.input);
    this.menu = new MenuUI(ui, this);
    this.overlay = h('div', { class: 'overlay hidden' });
    ui.appendChild(this.overlay);
    if (window.innerWidth * window.devicePixelRatio < 1400) this.settings.quality = 'medium';
    this.loop = new GameLoop((dt) => this.fixed(dt), (alpha, dt) => this.frame(alpha, dt));
    // audio must be unlocked by a gesture
    const unlock = (): void => { this.audio.init(); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  get fps(): number {
    return this.loop.fps;
  }

  start(): void {
    this.toMenu();
    this.loop.start();
  }

  private fixed(dt: number): void {
    this.input.poll(dt);
    if (this.pauseHandle && this.input.pressed('pause')) {
      this.pauseHandle.resume();
      return;
    }
    this.mode?.fixedUpdate(dt);
  }

  private frame(alpha: number, dt: number): void {
    this.mode?.frameUpdate(dt, alpha);
    this.pipeline.render();
  }

  private worldConfig(env: EnvChoice): WorldConfig {
    return {
      stadium: env.stadium, time: env.time, weather: env.weather, condition: env.condition, ball: this.settings.ball,
      difficulty: this.settings.difficulty, wind: env.wind, highQuality: this.settings.quality === 'high',
    };
  }

  private setMode(mode: BaseMode): void {
    this.closeOverlay();
    this.mode?.exit();
    this.mode = mode;
    this.input.clearEdges();
    mode.enter();
    this.input.enabled = true;
  }

  private loading(text: string, then: () => void): void {
    clear(this.overlay);
    this.overlay.classList.remove('hidden');
    this.overlay.appendChild(h('div', { class: 'panel', style: 'text-align:center;min-width:280px' }, h('div', { style: 'font-weight:900;letter-spacing:3px' }, text), h('div', { style: 'color:var(--muted);margin-top:6px' }, 'Building stadium…')));
    // let the browser paint the loading card before heavy procedural generation
    requestAnimationFrame(() => setTimeout(then, 30));
  }

  // ---------------- GameContext ----------------

  toMenu(): void {
    this.champ = null;
    this.pauseHandle = null;
    this.inMenu = true;
    this.loading('PITCHCRAFT', () => {
      this.hud.show(false);
      const st: StadiumId = Math.random() < 0.5 ? 'cauldron' : 'glass';
      const mode = new AttractMode(this, { stadium: st, time: st === 'cauldron' ? 'night' : 'sunset', weather: 'clear', condition: 'dry', ball: this.settings.ball, difficulty: 'worldclass', wind: 0.5, highQuality: this.settings.quality === 'high' });
      this.setMode(mode);
      this.menu.showMain();
    });
  }

  openPause(handle: PauseHandle): void {
    this.pauseHandle = handle;
    const wrapped: PauseHandle = {
      ...handle,
      resume: () => { this.pauseHandle = null; handle.resume(); },
      restart: () => { this.pauseHandle = null; handle.restart(); },
      quit: () => { this.pauseHandle = null; handle.quit(); },
      replay: () => { this.pauseHandle = null; handle.replay(); },
    };
    this.pauseHandle = wrapped;
    showPauseMenu(this.overlay, wrapped, handle.tactics, this.settings, (c: CameraMode) => this.camera.setMode(c, true));
  }

  closeOverlay(): void {
    clear(this.overlay);
    this.overlay.classList.add('hidden');
  }

  // ---------------- MenuHost ----------------

  uiClick(): void {
    this.audio.init();
    this.audio.uiClick();
  }

  setBallPreview(id: BallDesignId): void {
    this.mode?.world.setBallDesign(id);
  }

  private leaveMenu(): void {
    this.inMenu = false;
    this.menu.hide();
  }

  playMatch(setup: MatchSetup, onComplete: ((r: MatchResult) => void) | null): void {
    this.leaveMenu();
    this.loading(setup.label ?? 'MATCH DAY', () => {
      const mode = new MatchMode(this, setup, onComplete);
      mode.setRestartHandler(() => this.playMatch(setup, onComplete));
      this.setMode(mode);
    });
  }

  startMatch(o: { home: string; away: string; humanSide: 0 | 1; formation: FormationId; half: number; env: EnvChoice }): void {
    const home = teamById(o.home), away = teamById(o.away);
    this.playMatch({
      home, away, humanSide: o.humanSide,
      homeFormation: o.humanSide === 0 ? o.formation : home.formation,
      awayFormation: o.humanSide === 1 ? o.formation : away.formation,
      halfMinutes: o.half, knockout: false, world: this.worldConfig(o.env),
    }, null);
  }

  startChampionship(o: { team: string; formation: FormationId; half: number }): void {
    this.leaveMenu();
    const team = teamById(o.team);
    const venues: Record<Fixture['stage'], EnvChoice> = {
      group: { stadium: 'glass', time: 'day', weather: 'clear', condition: 'dry', wind: 1 },
      QF: { stadium: 'derby', time: 'night', weather: 'rain', condition: 'wet', wind: 2.5 },
      SF: { stadium: 'glass', time: 'sunset', weather: 'clear', condition: 'dry', wind: 1 },
      F: { stadium: 'cauldron', time: 'night', weather: 'clear', condition: 'dry', wind: 0.5 },
    };
    this.champ = new ChampionshipFlow({
      overlay: this.overlay,
      playMatch: (setup, done) => this.playMatch(setup, (r) => { this.hud.show(false); done(r); }),
      showTrophy: (t) => this.showTrophy(t),
      toMenu: () => this.toMenu(),
      closeOverlay: () => this.closeOverlay(),
      worldFor: (stage) => this.worldConfig(venues[stage]),
    }, team, o.formation, o.half);
    this.champ.showHub();
  }

  showTrophy(team: TeamInfo): void {
    this.loading('CHAMPIONS', () => {
      this.setMode(new TrophyScene(this, { stadium: 'cauldron', time: 'night', weather: 'clear', condition: 'dry', ball: 'final', difficulty: 'professional', wind: 0, highQuality: this.settings.quality === 'high' }, team));
    });
  }

  startPractice(drill: DrillId, env: EnvChoice): void {
    this.leaveMenu();
    this.loading('PRACTICE', () => this.setMode(new PracticeMode(this, this.worldConfig(env), drill)));
  }

  startFreeShooting(env: EnvChoice): void {
    this.leaveMenu();
    this.loading('FREE SHOOTING', () => this.setMode(new FreeShootingMode(this, this.worldConfig(env))));
  }

  startGoalkeeper(env: EnvChoice): void {
    this.leaveMenu();
    this.loading('GOALKEEPER DUEL', () => this.setMode(new GoalkeeperMode(this, this.worldConfig(env))));
  }

  startFreekick(o: { distance: number; angle: number; wall: number; random: boolean }, env: EnvChoice): void {
    this.leaveMenu();
    this.loading('FREE KICKS', () => this.setMode(new FreekickMode(this, this.worldConfig(env), { distance: o.distance, angleDeg: o.angle, wall: o.wall, random: o.random })));
  }

  /** Debug / automation hook. */
  get debug(): { mode: BaseMode | null; inMenu: boolean; difficulty: string } {
    return { mode: this.mode, inMenu: this.inMenu, difficulty: DIFFICULTY[this.settings.difficulty].label };
  }

  get containerEl(): HTMLElement {
    return this.container;
  }
}
