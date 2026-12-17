import { DIFFICULTY, DIFFICULTY_ORDER, type DifficultyId, type PitchCondition } from '../config/constants';
import { FORMATIONS, type FormationId, type Mentality, type PressLevel, type Tactics } from '../ai/Formations';
import { BALL_DESIGNS, getBallTextures, type BallDesignId } from '../entities/BallDesigns';
import { TEAMS } from '../entities/TeamsData';
import { STADIUMS, type StadiumId } from '../world/Stadium';
import { TIMES, WEATHERS, type TimeOfDay, type WeatherId } from '../world/Environment';
import { CAMERA_LABEL, GAMEPLAY_CAMERAS, type CameraMode } from '../engine/CameraRig';
import type { DribbleAssist, PauseHandle, Settings } from '../game/GameContext';
import { saveSettings } from '../game/Game';
import { DRILLS, type DrillId } from '../modes/PracticeMode';
import { chips, clear, field, h, select, slider } from './dom';

export interface EnvChoice {
  stadium: StadiumId;
  time: TimeOfDay;
  weather: WeatherId;
  condition: PitchCondition;
  wind: number;
}

export interface MenuHost {
  readonly settings: Settings;
  startMatch(o: { home: string; away: string; humanSide: 0 | 1; formation: FormationId; half: number; env: EnvChoice }): void;
  startChampionship(o: { team: string; formation: FormationId; half: number }): void;
  startPractice(drill: DrillId, env: EnvChoice): void;
  startFreeShooting(env: EnvChoice): void;
  startGoalkeeper(env: EnvChoice): void;
  startFreekick(o: { distance: number; angle: number; wall: number; random: boolean }, env: EnvChoice): void;
  setBallPreview(id: BallDesignId): void;
  uiClick(): void;
}

const state = {
  home: TEAMS[0]!.id, away: TEAMS[1]!.id, humanSide: 0 as 0 | 1, formation: '4-3-3' as FormationId, half: 4,
  env: { stadium: 'cauldron', time: 'night', weather: 'clear', condition: 'dry', wind: 1.5 } as EnvChoice,
  champTeam: TEAMS[0]!.id, drill: 'slalom' as DrillId,
  fk: { distance: 24, angle: -12, wall: 4, random: false },
};

const ICONS: Record<string, string> = { champ: '🏆', match: '⚽', practice: '🎯', shoot: '💥', gk: '🧤', fk: '🌀' };

/** DOM menu system: main menu, mode setup screens, pause & tactics. */
export class MenuUI {
  readonly root = h('div', { class: 'menu hidden' });

  constructor(parent: HTMLElement, private readonly host: MenuHost) {
    parent.appendChild(this.root);
  }

  hide(): void {
    this.root.classList.add('hidden');
  }

  private screen(...children: (HTMLElement | null)[]): void {
    clear(this.root);
    this.root.classList.remove('hidden');
    for (const c of children) if (c) this.root.appendChild(c);
    this.root.scrollTop = 0;
  }

  private back(): HTMLElement {
    return h('button', { class: 'btn ghost small back', onclick: () => { this.host.uiClick(); this.showMain(); } }, '← Back');
  }

  showMain(): void {
    const card = (k: string, t: string, d: string, icon: string, fn: () => void): HTMLElement =>
      h('div', { class: 'card', onclick: () => { this.host.uiClick(); fn(); } }, h('div', { class: 'ico' }, icon), h('div', { class: 'k' }, k), h('div', { class: 't' }, t), h('div', { class: 'd' }, d));
    this.screen(
      h('h1', {}, 'PITCH', h('span', {}, 'CRAFT')),
      h('div', { class: 'tagline' }, 'Ultra-realistic 3D football · aerodynamic ball physics · tactical AI'),
      h('div', { class: 'cards' },
        card('Mode 1', 'Championships', 'Group stage, tables & cards, knockout bracket with extra time and penalties, trophy celebration.', ICONS.champ!, () => this.showChampSetup()),
        card('Mode 2', 'Full Match', 'Pick teams, stadium, weather, time of day, half length and formation.', ICONS.match!, () => this.showMatchSetup()),
        card('Mode 3 · Training', 'Practice Drills', 'Slalom & skill gates, passing rondo with first-touch scoring, 1v1 vs defender + GK.', ICONS.practice!, () => this.showPracticeSetup()),
        card('Mode 4 · Training', 'Free Shooting', 'Sandbox with instant reset, corner target zones and live shot telemetry.', ICONS.shoot!, () => this.showSimpleSetup('Free Shooting', (env) => this.host.startFreeShooting(env), 'training')),
        card('Mode 5', 'Goalkeeper Duel', 'Normal Mode: you vs an elite keeper. Streaks and save-rate tracking.', ICONS.gk!, () => this.showSimpleSetup('Goalkeeper Duel', (env) => this.host.startGoalkeeper(env), 'glass')),
        card('Mode 6', 'Free-Kick Mode', 'Set distance & angle, jumping wall, curl / dip / knuckle spin, wind.', ICONS.fk!, () => this.showFreekickSetup()),
      ),
      this.globalSettings(),
      h('div', { class: 'footer-note' }, 'Press H in-game for the control legend · Keyboard + Mouse and Standard Gamepads supported'),
    );
  }

  private globalSettings(): HTMLElement {
    const s = this.host.settings;
    const balls = h('div', { class: 'balls' });
    const renderBalls = (): void => {
      clear(balls);
      for (const d of BALL_DESIGNS) {
        const c = getBallTextures(d.id).preview;
        const cv = h('canvas', { width: 128, height: 128 });
        cv.getContext('2d')!.drawImage(c, 0, 0);
        balls.appendChild(h('div', { class: `ballcard${s.ball === d.id ? ' sel' : ''}`, title: d.description, onclick: () => { s.ball = d.id; this.host.setBallPreview(d.id); this.host.uiClick(); renderBalls(); } }, cv, d.name));
      }
    };
    renderBalls();
    return h('div', { class: 'settings panel' },
      field('Difficulty', chips(DIFFICULTY_ORDER.map((id) => ({ value: id, label: DIFFICULTY[id].label })), s.difficulty, (v: DifficultyId) => { s.difficulty = v; saveSettings(s); })),
      h('div', { class: 'field', style: 'grid-column: span 2' }, h('label', {}, 'Match ball'), balls),
      field('Default camera', select(GAMEPLAY_CAMERAS.map((c) => ({ value: c, label: CAMERA_LABEL[c] })), s.camera, (v: CameraMode) => { s.camera = v; })),
      ...assistFields(s),
      field('Graphics', chips([{ value: 'high', label: 'High (4K shadows)' }, { value: 'medium', label: 'Performance' }], s.quality, (v: 'high' | 'medium') => { s.quality = v; saveSettings(s); })),
    );
  }

  private envFields(env: EnvChoice, showStadium = true): HTMLElement {
    const stadiums = h('div', { class: 'cards', style: 'grid-template-columns:repeat(auto-fit,minmax(200px,1fr))' });
    const renderSt = (): void => {
      clear(stadiums);
      for (const st of STADIUMS) {
        stadiums.appendChild(h('div', { class: `card${env.stadium === st.id ? ' sel' : ''}`, onclick: () => {
          env.stadium = st.id; env.time = st.time; env.weather = st.weather; env.condition = st.weather === 'rain' ? 'wet' : 'dry';
          this.host.uiClick();
          renderSt();
          renderEnv();
        } }, h('div', { class: 't', style: 'font-size:17px' }, st.name), h('div', { class: 'd' }, st.description)));
      }
    };
    const envRow = h('div', { class: 'settings', style: 'margin-top:12px' });
    const renderEnv = (): void => {
      clear(envRow);
      envRow.append(
        field('Time of day', chips(TIMES.map((t) => ({ value: t.id, label: t.label })), env.time, (v: TimeOfDay) => { env.time = v; })),
        field('Weather', chips(WEATHERS.map((w) => ({ value: w.id, label: w.label })), env.weather, (v: WeatherId) => { env.weather = v; if (v === 'rain' && env.condition === 'dry') env.condition = 'wet'; })),
        field('Pitch condition', chips([{ value: 'dry', label: 'Dry' }, { value: 'wet', label: 'Wet (fast skid)' }, { value: 'heavy', label: 'Heavy' }], env.condition, (v: PitchCondition) => { env.condition = v; })),
        field('Wind', slider(0, 8, 0.5, env.wind, (v) => { env.wind = v; }, (v) => `${v.toFixed(1)} m/s`)),
      );
    };
    renderSt();
    renderEnv();
    return h('div', { style: 'width:min(1180px,100%)' }, showStadium ? h('div', {}, h('div', { class: 'field' }, h('label', {}, 'Stadium')), stadiums) : null, envRow);
  }

  private teamOptions(): { value: string; label: string }[] {
    return TEAMS.map((t) => ({ value: t.id, label: `${t.name} (${t.rating})` }));
  }

  showMatchSetup(): void {
    const formation = h('div');
    const renderForm = (): void => { clear(formation); formation.appendChild(chips(FORMATIONS.map((f) => ({ value: f, label: f })), state.formation, (v: FormationId) => { state.formation = v; })); };
    renderForm();
    this.screen(this.back(), h('h2', {}, 'Full Match'),
      h('div', { class: 'settings panel' },
        field('Home team', select(this.teamOptions(), state.home, (v) => { state.home = v; })),
        field('Away team', select(this.teamOptions(), state.away, (v) => { state.away = v; })),
        field('You control', chips([{ value: '0', label: 'Home' }, { value: '1', label: 'Away' }], String(state.humanSide) as '0' | '1', (v) => { state.humanSide = v === '0' ? 0 : 1; })),
        field('Your formation', formation),
        field('Half length', chips([2, 3, 4, 6, 8, 10].map((m) => ({ value: String(m), label: `${m} min` })), String(state.half), (v) => { state.half = Number(v); })),
      ),
      this.envFields(state.env),
      h('div', { class: 'row', style: 'margin-top:18px' }, h('button', { class: 'btn', onclick: () => {
        this.host.uiClick();
        this.host.startMatch({ home: state.home, away: state.away === state.home ? TEAMS.find((t) => t.id !== state.home)!.id : state.away, humanSide: state.humanSide, formation: state.formation, half: state.half, env: { ...state.env } });
      } }, 'Kick Off')),
    );
  }

  showChampSetup(): void {
    this.screen(this.back(), h('h2', {}, 'Championship'),
      h('div', { class: 'settings panel' },
        field('Your club', select(this.teamOptions(), state.champTeam, (v) => { state.champTeam = v; })),
        field('Formation', chips(FORMATIONS.map((f) => ({ value: f, label: f })), state.formation, (v: FormationId) => { state.formation = v; })),
        field('Half length', chips([2, 3, 4, 6].map((m) => ({ value: String(m), label: `${m} min` })), String(Math.min(6, state.half)), (v) => { state.half = Number(v); })),
      ),
      h('div', { class: 'panel', style: 'width:min(1180px,100%);margin-top:12px;color:var(--muted);line-height:1.6' },
        '16 clubs · 4 groups of 4 · top two advance to the Quarter-finals. Knockout ties go to extra time and penalties. Yellow and red cards are tracked across the tournament. Venues rotate each round.'),
      h('div', { class: 'row', style: 'margin-top:18px' }, h('button', { class: 'btn', onclick: () => { this.host.uiClick(); this.host.startChampionship({ team: state.champTeam, formation: state.formation, half: Math.min(6, state.half) }); } }, 'Start Championship')),
    );
  }

  showPracticeSetup(): void {
    const drills = h('div', { class: 'cards' });
    const render = (): void => {
      clear(drills);
      for (const d of DRILLS) drills.appendChild(h('div', { class: `card${state.drill === d.id ? ' sel' : ''}`, onclick: () => { state.drill = d.id; this.host.uiClick(); render(); } }, h('div', { class: 't' }, d.name), h('div', { class: 'd' }, d.description)));
    };
    render();
    const env: EnvChoice = { ...state.env, stadium: 'training', time: 'day', weather: 'clear', condition: 'dry' };
    this.screen(this.back(), h('h2', {}, 'Practice Drills'), drills, this.envFields(env),
      h('div', { class: 'row', style: 'margin-top:18px' }, h('button', { class: 'btn', onclick: () => { this.host.uiClick(); this.host.startPractice(state.drill, env); } }, 'Start Drill')));
  }

  showSimpleSetup(title: string, start: (env: EnvChoice) => void, stadium: StadiumId): void {
    const st = STADIUMS.find((s) => s.id === stadium)!;
    const env: EnvChoice = { ...state.env, stadium, time: st.time, weather: st.weather, condition: st.weather === 'rain' ? 'wet' : 'dry' };
    this.screen(this.back(), h('h2', {}, title), this.envFields(env),
      h('div', { class: 'row', style: 'margin-top:18px' }, h('button', { class: 'btn', onclick: () => { this.host.uiClick(); start(env); } }, 'Start')));
  }

  showFreekickSetup(): void {
    const env: EnvChoice = { ...state.env, stadium: 'cauldron', time: 'night', weather: 'clear', condition: 'dry', wind: 3 };
    const fk = state.fk;
    this.screen(this.back(), h('h2', {}, 'Free-Kick Mode'),
      h('div', { class: 'settings panel' },
        field('Distance', slider(18, 35, 0.5, fk.distance, (v) => { fk.distance = v; }, (v) => `${v.toFixed(1)} m`)),
        field('Angle', slider(-45, 45, 1, fk.angle, (v) => { fk.angle = v; }, (v) => `${v.toFixed(0)}°`)),
        field('Wall size', chips([3, 4, 5].map((n) => ({ value: String(n), label: `${n} players` })), String(fk.wall), (v) => { fk.wall = Number(v); })),
        field('Position', chips([{ value: 'fixed', label: 'Fixed (above)' }, { value: 'random', label: 'Random each kick' }], fk.random ? 'random' : 'fixed', (v) => { fk.random = v === 'random'; })),
      ),
      this.envFields(env),
      h('div', { class: 'row', style: 'margin-top:18px' }, h('button', { class: 'btn', onclick: () => { this.host.uiClick(); this.host.startFreekick({ ...fk }, env); } }, 'Start Free Kicks')));
  }
}

/** Assist controls shared by the main menu and the pause menu. */
export function assistFields(s: Settings): HTMLElement[] {
  const a = s.assists;
  const save = (): void => saveSettings(s);
  return [
    field('Dribble assist', chips([{ value: 'off', label: 'Off' }, { value: 'assisted', label: 'Assisted' }, { value: 'locked', label: 'Locked to feet' }], a.dribble, (v: DribbleAssist) => { a.dribble = v; save(); })),
    field('CPU tackles on you', chips([{ value: 'gentle', label: 'Gentle' }, { value: 'normal', label: 'Normal' }], a.cpuTackles, (v: 'gentle' | 'normal') => { a.cpuTackles = v; save(); })),
    field('Shot assist', chips([{ value: 'on', label: 'On (auto-aim)' }, { value: 'off', label: 'Off' }], a.shot ? 'on' : 'off', (v) => { a.shot = v === 'on'; save(); })),
  ];
}

/** Pause overlay with resume / tactics / camera / replay / restart / quit. */
export function showPauseMenu(overlay: HTMLElement, handle: PauseHandle, tactics: Tactics | null, settings: Settings, onCamera: (c: CameraMode) => void): void {
  clear(overlay);
  overlay.classList.remove('hidden');
  const left = h('div', { class: 'col' },
    h('button', { class: 'btn', onclick: handle.resume }, '▶ Resume'),
    h('button', { class: 'btn ghost', onclick: handle.replay }, '⏪ Instant Replay'),
    h('button', { class: 'btn ghost', onclick: handle.restart }, '↻ Restart'),
    h('button', { class: 'btn ghost', onclick: handle.quit }, '⏏ Quit to Menu'),
  );
  const right = h('div', { class: 'col' },
    field('Camera', select(GAMEPLAY_CAMERAS.map((c) => ({ value: c, label: CAMERA_LABEL[c] })), settings.camera, (v: CameraMode) => { settings.camera = v; onCamera(v); saveSettings(settings); })),
    ...assistFields(settings),
  );
  if (tactics) {
    right.append(
      field('Formation', chips(FORMATIONS.map((f) => ({ value: f, label: f })), tactics.formation, (v: FormationId) => { tactics.formation = v; })),
      field('Mentality', chips([{ value: 'defensive', label: 'Defensive' }, { value: 'balanced', label: 'Balanced' }, { value: 'attacking', label: 'Attacking' }], tactics.mentality, (v: Mentality) => { tactics.mentality = v; })),
      field('Pressing', chips([{ value: 'low', label: 'Low block' }, { value: 'mid', label: 'Mid' }, { value: 'high', label: 'High press' }], tactics.pressing, (v: PressLevel) => { tactics.pressing = v; })),
      field('Width', slider(0.75, 1.25, 0.05, tactics.width, (v) => { tactics.width = v; }, (v) => `${Math.round(v * 100)}%`)),
    );
  }
  overlay.appendChild(h('div', { class: 'box panel' }, h('h2', {}, `Paused · ${handle.title}`), h('div', { class: 'pause-menu' }, left, right),
    h('div', { class: 'footer-note' }, 'Esc to resume')));
}
