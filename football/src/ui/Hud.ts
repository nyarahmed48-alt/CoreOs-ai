import { PITCH } from '../config/constants';
import type { Player } from '../entities/Player';
import type { MatchWorld } from '../game/MatchWorld';
import { clear, h } from './dom';

export interface Telemetry {
  speedKmh: number;
  spinRpm: number;
  curve: number;
  xG: number;
  result: string;
}

const LEGEND_KB: [string, string][] = [
  ['Move', 'WASD / Arrows'], ['Sprint', 'Shift'], ['Jockey / Shield', 'Space'],
  ['Pass / Switch', 'J (hold = power)'], ['Switch player', 'Z / Tab'], ['DEFEND (auto-press + tackle)', 'X (hold)'], ['Shoot / Tackle', 'K (tap = placed, hold = power)'], ['Through ball / Slide', 'L'],
  ['Lob / Cross', 'I'], ['Finesse shot / Contain', 'E + K'], ['Trivela (outside boot)', 'F + K'], ['Chip shot', 'I + K'],
  ['Skill move', 'Q + direction tap'], ['Double step-over', 'Q + ↑↑'], ['Elastico / Heel flick', 'Q + J / Q + L'],
  ['Rainbow / Fake shot', 'Q + I / Q + K (or K→J)'], ['Camera', 'C'], ['Replay', 'V'], ['Pause', 'Esc / P'],
  ['Reset (training)', 'R'], ['Mute', 'M'], ['Toggle legend', 'H'],
];
const LEGEND_PAD: [string, string][] = [
  ['Move', 'Left stick'], ['Sprint', 'RT'], ['Jockey / Shield', 'LT'], ['Pass / Switch', 'A'], ['Shoot / Tackle', 'B'],
  ['Through ball / Slide', 'Y'], ['Lob / Cross', 'X'], ['Finesse / Contain', 'RB + B'], ['Trivela', 'L3 + B'], ['Chip', 'X + B'],
  ['Skill moves', 'Right-stick flick / LB + dir'], ['Elastico / Heel / Rainbow', 'LB + A / Y / X'], ['Fake shot', 'LB + B'],
  ['DEFEND (auto-press + tackle)', 'R3 (hold)'], ['Camera', 'Back'], ['Replay', 'D-pad ↑'], ['Reset', 'D-pad ↓'], ['Pause', 'Start'],
];

/** Broadcast-style HUD built from DOM elements over the canvas. */
export class Hud {
  readonly root = h('div', { class: 'hud hidden' });
  private scoreEl = h('div', { class: 'scoreboard' });
  private homeName = h('span');
  private awayName = h('span');
  private homeBar = h('i');
  private awayBar = h('i');
  private scoreText = h('div', { class: 'score' }, '0 - 0');
  private clockText = h('div', { class: 'clock' }, '00:00');
  private periodText = h('div', { class: 'period' }, '1ST');
  private radar = h('canvas', { class: 'radar', width: 520, height: 336 });
  private radarCtx = this.radar.getContext('2d')!;
  private pinfo = h('div', { class: 'pinfo' });
  private pname = h('div', { class: 'name' });
  private stamina = h('i');
  private power = h('i');
  private powerWrap = h('div', { class: 'bar power' }, this.power);
  private powerLabel = h('div', { class: 'bar-label' }, 'POWER');
  private toasts = h('div', { class: 'toasts' });
  private big = h('div', { class: 'big hidden' });
  private telemetry = h('div', { class: 'telemetry panel hidden' });
  private info = h('div', { class: 'infopanel panel hidden' });
  private legend = h('div', { class: 'legend panel hidden' });
  private replay = h('div', { class: 'replaybar hidden' });
  private hint = h('div', { class: 'hint hidden' });
  private windEl = h('div', { class: 'wind panel hidden' });
  private fps = h('div', { class: 'fps' });
  private floatFill = h('i');
  private floatLabel = h('span');
  private floatPower = h('div', { class: 'floatpower hidden' }, this.floatLabel, h('div', { class: 'fp-bar' }, h('u'), this.floatFill));
  private legendDevice: 'keyboard' | 'gamepad' | null = null;
  private bigTimer = 0;

  constructor(parent: HTMLElement) {
    this.scoreEl.append(
      h('div', { class: 'team' }, this.homeBar, this.homeName), this.scoreText,
      h('div', { class: 'team' }, this.awayName, this.awayBar), this.clockText, this.periodText,
    );
    this.pinfo.append(this.pname, h('div', { class: 'bar-label' }, 'STAMINA'), h('div', { class: 'bar' }, this.stamina), this.powerLabel, this.powerWrap);
    this.root.append(this.scoreEl, this.radar, this.pinfo, this.toasts, this.big, this.telemetry, this.info, this.legend, this.replay, this.hint, this.windEl, this.fps, this.floatPower);
    parent.appendChild(this.root);
  }

  show(on: boolean): void {
    this.root.classList.toggle('hidden', !on);
  }

  configure(opts: { scoreboard: boolean; radar: boolean; player: boolean }): void {
    this.scoreEl.classList.toggle('hidden', !opts.scoreboard);
    this.radar.classList.toggle('hidden', !opts.radar);
    this.pinfo.classList.toggle('hidden', !opts.player);
    this.telemetry.classList.add('hidden');
    this.info.classList.add('hidden');
    this.windEl.classList.add('hidden');
    this.hint.classList.add('hidden');
    this.big.classList.add('hidden');
    clear(this.toasts);
  }

  setTeams(home: string, away: string, homeColor: string, awayColor: string): void {
    this.homeName.textContent = home;
    this.awayName.textContent = away;
    this.homeBar.style.background = homeColor;
    this.awayBar.style.background = awayColor;
  }

  setScore(a: number, b: number): void {
    this.scoreText.textContent = `${a} - ${b}`;
  }

  setClock(text: string, period: string): void {
    this.clockText.textContent = text;
    this.periodText.textContent = period;
  }

  setPlayer(p: Player | null, power: number, charging: string | null): void {
    if (!p) {
      this.pname.textContent = '';
      return;
    }
    const stars = '★'.repeat(p.stats.skill) + '☆'.repeat(5 - p.stats.skill);
    clear(this.pname);
    this.pname.append(h('b', {}, String(p.number)), p.name, h('span', { class: 'stars' }, stars));
    this.stamina.style.width = `${Math.round(p.stamina * 100)}%`;
    this.stamina.style.background = p.stamina > 0.5 ? 'var(--good)' : p.stamina > 0.25 ? 'var(--gold)' : 'var(--bad)';
    this.power.style.width = `${Math.round(power * 100)}%`;
    this.powerLabel.textContent = charging ? `POWER · ${charging.toUpperCase()}` : 'POWER';
  }

  toast(text: string, tone: 'info' | 'good' | 'bad' | 'gold' = 'info', ms = 2200): void {
    const t = h('div', { class: `toast ${tone}` }, text);
    this.toasts.appendChild(t);
    while (this.toasts.children.length > 4) this.toasts.firstChild?.remove();
    setTimeout(() => t.remove(), ms);
  }

  bigMessage(main: string, sub = '', seconds = 2.6): void {
    clear(this.big);
    this.big.append(h('div', { class: 'main' }, main));
    if (sub) this.big.append(h('div', { class: 'sub' }, sub));
    this.big.classList.remove('hidden');
    this.bigTimer = seconds;
  }

  setTelemetry(t: Telemetry | null): void {
    if (!t) {
      this.telemetry.classList.add('hidden');
      return;
    }
    this.telemetry.classList.remove('hidden');
    clear(this.telemetry);
    const m = (v: string, l: string): HTMLElement => h('div', { class: 'm' }, h('div', { class: 'v' }, v), h('div', { class: 'l' }, l));
    this.telemetry.append(
      h('h4', {}, 'Shot Telemetry'),
      h('div', { class: 'grid' },
        m(`${t.speedKmh.toFixed(0)}`, 'km/h'), m(`${t.spinRpm.toFixed(0)}`, 'Spin RPM'),
        m(`${t.curve.toFixed(2)} m`, 'Peak curve'), m(t.xG.toFixed(2), 'xG')),
      h('div', { style: 'margin-top:8px;font-weight:800;color:var(--accent)' }, t.result),
    );
  }

  setInfo(title: string | null, rows: [string, string][] = [], extra: HTMLElement | null = null): void {
    if (!title) {
      this.info.classList.add('hidden');
      return;
    }
    this.info.classList.remove('hidden');
    clear(this.info);
    this.info.append(h('h4', {}, title), ...rows.map(([k, v]) => h('div', { class: 'stat' }, h('span', {}, k), h('b', {}, v))));
    if (extra) this.info.append(extra);
  }

  setHint(text: string | null): void {
    this.hint.classList.toggle('hidden', !text);
    if (!text) return;
    if (document.body.classList.contains('touch')) {
      // speak in on-screen button names instead of keyboard keys
      const names: Record<string, string> = { J: 'PASS', K: 'SHOOT', L: 'THROUGH', I: 'LOB', E: 'FINESSE', F: 'TRIVELA', Q: 'SKILL', R: 'RESET', B: 'BALL', G: 'KEEPER' };
      text = text.replace(/Shift\+R[^·]*·?/g, '')
        .replace(/mouse \/ WASD|aim with stick|with stick/g, (m) => (m.startsWith('aim') ? 'aim with joystick' : m === 'with stick' ? 'with joystick' : 'joystick'))
        .replace(/Spin: 1-4/g, 'Spin: tap a chip')
        .replace(/\b([JKLIEFQRBG])\b/g, (_m, k: string) => names[k] ?? k)
        .replace(/hold SHOOT/gi, 'hold SHOOT');
    }
    this.hint.textContent = text;
  }

  setWind(speed: number, angleScreen: number | null): void {
    if (angleScreen === null) {
      this.windEl.classList.add('hidden');
      return;
    }
    this.windEl.classList.remove('hidden');
    clear(this.windEl);
    const arrow = h('div', { class: 'arrow' }, '➤');
    arrow.style.transform = `rotate(${angleScreen}rad)`;
    this.windEl.append(h('div', { class: 'bar-label' }, 'WIND'), arrow, h('div', { style: 'font-weight:900' }, `${speed.toFixed(1)} m/s`));
  }

  showLegend(on: boolean, device: 'keyboard' | 'gamepad'): void {
    this.legend.classList.toggle('hidden', !on);
    if (!on || this.legendDevice === device) return;
    this.legendDevice = device;
    clear(this.legend);
    const rows = device === 'gamepad' ? LEGEND_PAD : LEGEND_KB;
    this.legend.append(h('h4', { style: 'margin:0 0 8px;font-size:11px;letter-spacing:2px;color:var(--accent2)' }, `CONTROLS · ${device.toUpperCase()}`),
      h('table', {}, rows.map(([a, k]) => h('tr', {}, h('td', {}, a), h('td', {}, h('kbd', {}, k))))));
  }

  get legendVisible(): boolean {
    return !this.legend.classList.contains('hidden');
  }

  setReplay(on: boolean, speed = 0.5): void {
    this.replay.classList.toggle('hidden', !on);
    if (on) {
      clear(this.replay);
      this.replay.append('● REPLAY', h('small', {}, `${speed}x · 1/2/3 speed · drag to orbit · wheel zoom · Space skip`));
    }
  }

  /** Power meter floating above the controlled player (screen coords), with sweet-spot band. */
  setFloatPower(x: number, y: number, power: number, action: string | null): void {
    if (!action) {
      this.floatPower.classList.add('hidden');
      return;
    }
    this.floatPower.classList.remove('hidden');
    this.floatPower.style.transform = `translate(${x - 60}px, ${y - 34}px)`;
    this.floatFill.style.width = `${Math.round(power * 100)}%`;
    const over = action === 'shoot' && power > 0.95;
    const sweet = action === 'shoot' ? power >= 0.45 && power <= 0.95 : power >= 0.3 && power <= 0.8;
    this.floatFill.style.background = over ? '#ef4444' : sweet ? '#4ade80' : '#facc15';
    this.floatLabel.textContent = over ? 'TOO MUCH' : action === 'shoot' ? (sweet ? 'SHOOT · SWEET SPOT' : 'SHOOT') : action.toUpperCase();
  }

  setFps(fps: number): void {
    this.fps.textContent = `${fps.toFixed(0)} fps`;
  }

  update(dt: number): void {
    if (this.bigTimer > 0) {
      this.bigTimer -= dt;
      if (this.bigTimer <= 0) this.big.classList.add('hidden');
    }
  }

  drawRadar(world: MatchWorld, human: Player | null): void {
    if (this.radar.classList.contains('hidden')) return;
    const g = this.radarCtx;
    const W = this.radar.width, H = this.radar.height;
    g.clearRect(0, 0, W, H);
    const pad = 14;
    const sx = (W - pad * 2) / PITCH.length, sz = (H - pad * 2) / PITCH.width;
    const X = (x: number): number => pad + (x + PITCH.halfL) * sx;
    const Z = (z: number): number => pad + (z + PITCH.halfW) * sz;
    g.strokeStyle = 'rgba(255,255,255,0.45)';
    g.lineWidth = 2;
    g.strokeRect(X(-PITCH.halfL), Z(-PITCH.halfW), PITCH.length * sx, PITCH.width * sz);
    g.beginPath(); g.moveTo(X(0), Z(-PITCH.halfW)); g.lineTo(X(0), Z(PITCH.halfW)); g.stroke();
    g.beginPath(); g.arc(X(0), Z(0), PITCH.centerCircle * sx, 0, Math.PI * 2); g.stroke();
    for (const s of [-1, 1]) {
      g.strokeRect(X(s > 0 ? PITCH.halfL - PITCH.boxDepth : -PITCH.halfL), Z(-PITCH.boxHalfW), PITCH.boxDepth * sx, PITCH.boxHalfW * 2 * sz);
    }
    for (const p of world.players) {
      if (!p.active || p.sentOff) continue;
      const team = world.teams[p.team];
      g.fillStyle = team ? (p.isGK ? team.info.gk.shirt : team.kit.shirt) : '#ffffff';
      g.beginPath();
      g.arc(X(p.pos.x), Z(p.pos.z), p === human ? 7 : 5, 0, Math.PI * 2);
      g.fill();
      if (p === human) {
        g.strokeStyle = '#fff35c';
        g.lineWidth = 2.5;
        g.stroke();
      } else {
        g.strokeStyle = 'rgba(0,0,0,0.6)';
        g.lineWidth = 1;
        g.stroke();
      }
    }
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(X(world.ball.p.x), Z(world.ball.p.z), 4, 0, Math.PI * 2);
    g.fill();
  }
}
