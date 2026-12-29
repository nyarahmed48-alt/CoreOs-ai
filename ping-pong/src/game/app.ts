import { AiController } from '../ai/aiController';
import { LEVELS, LEVEL_ORDER, PARTNER, type LevelId } from '../ai/levels';
import { Sound } from '../audio/audio';
import { PlayerController, ASSIST } from '../input/playerController';
import { PointerInput } from '../input/pointer';
import { DT, HALF_L, type Side } from '../physics/constants';
import { clamp, clone, len, lerpV, v3 } from '../physics/vec';
import { AutoQuality } from '../render/quality';
import { Stage } from '../render/stage';
import { Ui } from '../ui/ui';
import type { Reason } from '../rules/referee';
import { Combo } from './combo';
import { BASE_Z } from './controller';
import { MatchSim, type Format, type GameEvent } from './matchSim';
import { PRACTICE_DEFAULT, TargetGame, practiceFeed, type ModeId, type PracticeSetup } from './modes';
import { Progress } from './progress';
import { Replay } from './replay';
import { Rng } from './rng';
import { Tutorial } from './tutorial';

const FORMAT: Record<ModeId, Format> = { quick: 'match', tournament: 'match', endless: 'endless', target: 'target', practice: 'practice', tutorial: 'tutorial' };

/** Connects input, simulation, picture, sound and menus. Holds no physics or rules of its own. */
export class App {
  readonly progress = new Progress();
  readonly stage: Stage;
  readonly sound = new Sound();
  readonly ui: Ui;
  sim!: MatchSim;
  player!: PlayerController;
  private ai!: AiController;
  private input: PointerInput;
  private auto: AutoQuality;
  private rng = new Rng();
  private replay = new Replay();
  private combo = new Combo();
  private mode: ModeId | null = null;
  private level: LevelId = 'easy';
  private practice: PracticeSetup = { ...PRACTICE_DEFAULT };
  private practiceAssist: LevelId = 'easy';
  private targets: TargetGame | null = null;
  private tutorial: Tutorial | null = null;
  private pendingMode: { mode: ModeId; level: LevelId } | null = null;
  private paused = false;
  private last = 0;
  private acc = 0;
  private hitStop = 0;
  private endIn = -1;
  private wantReplay = 0;
  private sinceReplay = 9;
  private fpsAvg = 60;
  private lastServeSide: Side = -1;
  private lastWinner: Side | null = null;
  private practiceShot = '';
  private assistLevel: LevelId = 'easy';

  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas);
    this.auto = new AutoQuality(this.stage.guess);
    this.ui = new Ui(this.progress, {
      play: (m, l) => this.play(m, l), resume: () => this.resume(), restart: () => this.begin(this.mode!, this.level), quit: () => this.toMenu(), pause: () => this.pause(),
      settingsChanged: () => this.applySettings(), skinsChanged: () => this.applySkins(),
      eraseData: () => { this.progress.erase(); this.applySettings(); this.applySkins(); },
      practice: (s) => { this.practice = s; }, assist: (l) => { this.practiceAssist = this.assistLevel = l; this.player.assist = ASSIST[l]; },
      skipTutorial: () => this.endTutorial(), click: () => { this.sound.unlock(); this.sound.click(); },
    });
    this.input = new PointerInput(canvas, {
      move: (x, y) => { const p = this.stage.rig.toPaddlePlane(x, y, BASE_Z); this.player?.point(p.x, p.y); },
      press: () => { this.sound.unlock(); this.player.press(); },
      release: () => this.player?.release(),
      key: (k) => this.key(k), pause: () => this.escape(), skip: () => { if (this.replay.playing) this.stopReplay(); },
    });
    addEventListener('resize', () => this.stage.resize());
    addEventListener('pointerdown', () => this.sound.unlock());
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.pause(); this.sound.suspend(true); } else { this.sound.suspend(false); this.last = 0; this.auto.reset(); } });
    this.applySettings(); this.applySkins();
    this.toMenu();
  }

  run(): void { this.stage.renderer.setAnimationLoop((t) => this.frame(t)); }

  // ---- settings ----
  private applySettings(): void {
    const s = this.progress.data.settings;
    const q = s.quality === 'auto' ? this.auto.current : s.quality;
    if (q !== this.stage.quality) this.stage.setQuality(q);
    this.sound.volume = s.volume; this.sound.crowdVolume = s.crowd; this.sound.apply();
    this.stage.rig.shakeOn = s.shake;
    if (!s.fps) this.ui?.fps(null);
  }
  private applySkins(): void { this.stage.you.setColor(this.progress.skin('paddle').color); this.stage.setTable(this.progress.skin('table').color); }

  // ---- flow ----
  toMenu(): void {
    this.leavePlay(); this.mode = null;
    // Two AI players rally behind the menu.
    const a = new AiController(1, { ...LEVELS.pro, strokeNoise: 0.018, handNoise: 0.01 }, this.rng), b = new AiController(-1, { ...LEVELS.pro, strokeNoise: 0.018, handNoise: 0.01 }, this.rng);
    this.player = new PlayerController(ASSIST.easy); this.ai = b;
    this.sim = new MatchSim('match', [a, b], this.rng, this.rng.chance(0.5) ? 1 : -1);
    this.sim.start(); this.stage.showMachine(false); this.stage.showTargets([]);
    this.stage.arena.setScreen('NIGHT RALLY', '');
    this.stage.rig.set('menu', true); this.ui.menu();
  }

  private leavePlay(): void {
    this.paused = false; this.input.enabled = false; this.endIn = -1; this.wantReplay = 0; this.hitStop = 0; this.acc = 0;
    this.replay.clear(); this.ui.replay(false); this.targets = null; this.tutorial = null; this.stage.canvas.classList.remove('playing'); this.stage.ball.guides(null, null, 0, false);
    this.stage.ball.trail.clear(); this.sound.tension(0);
  }

  play(mode: ModeId, level: LevelId = 'easy'): void {
    if (mode !== 'tutorial' && mode !== 'practice' && !this.progress.data.tutorialDone) { this.pendingMode = { mode, level }; this.begin('tutorial', 'easy'); return; }
    if (mode === 'tournament') { this.showBracket(); return; }
    this.begin(mode, level);
  }

  private showBracket(): void {
    const d = this.progress.data; d.tournament ??= { round: 0, scores: [] }; this.progress.save();
    this.ui.bracket(d.tournament.round, d.tournament.scores, () => this.begin('tournament', LEVEL_ORDER[d.tournament!.round]), () => { d.tournament = { round: 0, scores: [] }; this.progress.save(); this.showBracket(); });
  }

  private begin(mode: ModeId, level: LevelId): void {
    this.leavePlay();
    this.mode = mode; this.level = level; this.combo = new Combo(); this.sinceReplay = 9; this.practiceShot = '';
    this.assistLevel = mode === 'quick' || mode === 'tournament' ? level : mode === 'practice' ? this.practiceAssist : 'easy';
    this.player = new PlayerController(ASSIST[this.assistLevel]);
    this.ai = new AiController(-1, mode === 'endless' ? PARTNER : LEVELS[level], this.rng);
    this.lastServeSide = this.lastServeSide === 1 ? -1 : 1;
    this.sim = new MatchSim(FORMAT[mode], [this.player, this.ai], this.rng, this.lastServeSide);
    if (mode === 'target') { this.targets = new TargetGame(this.rng); this.sim.feedDelay = 0.45; }
    if (mode === 'practice') this.sim.feed = () => practiceFeed(this.practice, this.rng);
    if (mode === 'tutorial') this.tutorial = new Tutorial(this.sim, matchMedia('(pointer: coarse)').matches);
    const machine = !this.sim.opponentActive;
    this.stage.showMachine(machine); this.stage.showTargets(this.targets?.targets ?? []);
    this.ui.startHud(mode !== 'quick' && mode !== 'tournament', mode !== 'tutorial');
    if (mode === 'practice') this.ui.machine(this.practice, this.practiceAssist);
    this.stage.canvas.classList.add('playing'); this.stage.rig.set('play', true); this.input.enabled = true;
    this.sim.start(); this.refreshHud(); this.auto.reset();
  }

  private pause(): void {
    if (this.paused || !this.mode || this.ui.open) return;
    this.paused = true; this.input.enabled = false; this.stage.canvas.classList.remove('playing'); this.ui.pause(this.mode !== 'tutorial');
  }
  private resume(): void { this.paused = false; this.input.enabled = true; this.stage.canvas.classList.add('playing'); this.ui.close(); this.last = 0; (document.activeElement as HTMLElement | null)?.blur(); }
  private escape(): void { if (this.ui.open) this.ui.goBack(); else this.pause(); }

  private key(k: 'top' | 'chop' | 'hookL' | 'hookR'): void {
    this.sound.unlock();
    const s = this.sim;
    if (s.server === 1 && s.phase === 'serve') { this.player.press(); this.player.release(); this.player.queueToss(); return; }
    this.player.flick(...({ top: [0, 5], chop: [0, -4], hookL: [-5, 1], hookR: [5, 1] }[k] as [number, number]));
  }

  private endTutorial(): void {
    this.progress.data.tutorialDone = true; this.progress.save();
    const n = this.pendingMode; this.pendingMode = null;
    if (n) this.play(n.mode, n.level); else this.toMenu();
  }

  // ---- frame ----
  private frame(now: number): void {
    const ms = this.last ? now - this.last : 16; this.last = now;
    const dt = Math.min(0.1, ms / 1000);
    this.fpsAvg += (1000 / Math.max(1, ms) - this.fpsAvg) * 0.05;
    const set = this.progress.data.settings;
    if (set.fps) this.ui.fps(this.fpsAvg, this.stage.quality);
    if (set.quality === 'auto' && !document.hidden) { const q = this.auto.sample(ms); if (q) this.stage.setQuality(q); }
    this.input.update(dt);

    if (this.replay.playing) { this.drawReplay(dt); return; }
    if (!this.paused) this.advance(dt);
    this.draw(this.paused ? 0 : dt);
  }

  private advance(dt: number): void {
    if (this.hitStop > 0) { this.hitStop -= dt; return; }
    this.acc = Math.min(this.acc + dt, 0.1);
    const s = this.sim;
    while (this.acc >= DT) {
      s.step(); this.acc -= DT;
      this.replay.record({ ball: s.ball.pos, spin: s.ball.spin, you: s.paddles[0].pos, youN: s.paddles[0].normal, them: s.paddles[1].pos, themN: s.paddles[1].normal }, s.time);
      if (s.events.length) { const ev = s.events; s.events = []; for (const e of ev) this.onEvent(e); if (this.sim !== s) return; }
      if (this.hitStop > 0) break;
    }
    if (!this.mode) { if (s.phase === 'over') this.sim = new MatchSim('match', s.controllers, this.rng, 1), this.sim.start(); return; }
    if (this.targets && s.phase !== 'over') {
      this.targets.update(dt); this.stage.showTargets(this.targets.targets); this.ui.solo('Time', String(Math.ceil(this.targets.left)));
      if (this.targets.left <= 0) s.end(null);
    }
    if (this.tutorial) { this.tutorial.update(dt); const [a, b] = this.tutorial.hint; this.ui.hint(a, b, !this.tutorial.done); }
    else this.serveHint();
    if (this.wantReplay > 0) { this.wantReplay -= dt; if (this.wantReplay <= 0) this.startReplay(); }
    else if (this.endIn > 0) { this.endIn -= dt; if (this.endIn <= 0) this.finish(); }
  }

  private serveHint(): void {
    const s = this.sim, touch = matchMedia('(pointer: coarse)').matches;
    if (s.server !== 1 || !s.usesServe) this.ui.hint(null);
    else if (s.phase === 'serve') this.ui.hint(touch ? 'Touch and hold to toss' : 'Hold to toss', 'Your serve');
    else if (s.phase === 'toss') this.ui.hint('Flick to hit', 'Up, down or sideways for spin');
    else this.ui.hint(null);
  }

  private draw(dt: number): void {
    const s = this.sim, a = clamp(this.acc / DT, 0, 1), st = this.stage;
    const jump = len(v3(s.ball.pos.x - s.prevBall.pos.x, s.ball.pos.y - s.prevBall.pos.y, s.ball.pos.z - s.prevBall.pos.z)) > 0.5;
    const ball = jump ? clone(s.ball.pos) : lerpV(s.prevBall.pos, s.ball.pos, a);
    const you = lerpV(s.prevPaddle[0], s.paddles[0].pos, a), them = lerpV(s.prevPaddle[1], s.paddles[1].pos, a);
    st.you.pose(you, s.paddles[0].normal, dt); st.them.pose(them, s.paddles[1].normal, dt);
    const plan = this.player.plan, on = this.mode && this.player.assist.marker && s.live && s.receiver === 1 && s.arc;
    const near = plan ? clamp((plan.t - s.time) / 0.7, 0, 1) : 0;
    const land = on && s.arc!.bounce && s.time - s.arcTime < s.arc!.bounceT ? s.arc!.bounce : null;
    st.ball.guides(land, on && plan ? plan.pos : null, near, !!plan?.inZone);
    st.ball.aimAt(this.targets && plan ? this.player.preview() : null);
    st.render(dt, ball, s.ball.spin, this.mode ? you.x : 0, s.time);
  }

  // ---- replay ----
  private startReplay(): void {
    if (!this.replay.start()) return;
    this.stage.rig.set('replay'); this.ui.replay(true); this.stage.ball.trail.clear(); this.stage.ball.trail.life = 0.16; this.stage.ball.guides(null, null, 0, false); this.sinceReplay = 0;
  }
  private stopReplay(): void {
    this.replay.clear(); this.ui.replay(false); this.stage.rig.set('play'); this.stage.ball.trail.clear(); this.last = 0;
    if (this.endIn > 0) this.endIn = 0.05; else if (this.sim.phase === 'dead') this.sim.start();
  }
  private drawReplay(dt: number): void {
    const f = this.paused ? null : this.replay.advance(dt);
    if (!f) { this.stopReplay(); return; }
    this.stage.you.pose(f.you, f.youN, dt * 0.35); this.stage.them.pose(f.them, f.themN, dt * 0.35);
    this.stage.render(dt, f.ball, v3(f.spin.x * 0.35, f.spin.y * 0.35, f.spin.z * 0.35), f.you.x, f.t);
  }

  // ---- events ----
  private onEvent(e: GameEvent): void {
    const d = this.progress.data, st = this.stage, inPlay = !!this.mode;
    const praise = this.tutorial?.onEvent(e);
    if (praise) { this.ui.call(praise, '', false, 1000); this.sound.success(this.tutorial!.step); if (this.tutorial!.done) window.setTimeout(() => { if (this.tutorial?.done) this.endTutorial(); }, 1600); }
    switch (e.type) {
      case 'contact': {
        const h = e.hit; if (inPlay) this.sound.hit(h.kind, h.speed, h.pos.x, h.pos.z < 0);
        if (h.kind === 'table') st.ball.puff(h.pos, h.speed);
        if (h.kind === 'net') st.table.hitNet(h.pos.x, Math.sign(-h.pos.z) || 1, h.speed);
        if (inPlay && e.live && h.kind === 'table' && h.side === -1 && this.sim.referee.hitter === 1 && this.sim.referee.bounces === 1) this.landed(h.pos.x, h.pos.z);
        if (inPlay && h.kind === 'table' && h.edge && e.live && this.sim.referee.bounces === 1) this.ui.call('Edge ball', '', false, 900);
        break;
      }
      case 'stroke': {
        st.ball.setTrail(e.spin, e.rps, e.smash); this.replay.mark(this.sim.time);
        if (!inPlay) break;
        if (e.side === 1) {
          if (d.settings.buzz && matchMedia('(pointer: coarse)').matches) navigator.vibrate?.(e.smash ? 28 : 9);
          d.totals.hits++; if (e.smash) d.totals.smashes++; if (e.spin !== 'flat') d.totals.spins++;
          d.bests.fastest = Math.max(d.bests.fastest, e.kmh);
          d.totals.style += this.combo.shot(e.spin, e.smash); this.ui.shot(e.kmh, e.spin, e.smash);
          if (this.mode === 'practice') { this.practiceShot = `<b>${e.smash ? 'Smash' : this.ui.spinName(e.spin)}</b>, ${Math.round(e.kmh)} km/h, ${Math.round(e.rps)} turns a second`; this.ui.practiceStat(this.practiceShot); }
        }
        if (e.smash) { this.hitStop = e.side === 1 ? 0.055 : 0.03; st.rig.kick(e.side === 1 ? 0.9 : 0.6); this.sound.smash(); st.arena.cheer(0.45); this.sound.cheer(0.22); }
        const r = e.rally;
        if (this.sim.usesServe) { this.sound.tension(r / 20); if (r > 0 && r % 10 === 0) { this.sound.cheer(Math.min(0.9, 0.25 + r / 60)); st.arena.cheer(0.5); if (this.mode !== 'endless') this.ui.call(`${r}-shot rally`, '', false, 900); } }
        if (this.mode === 'endless') this.ai.tempo = clamp((r - 4) / 56, 0, 1);
        this.refreshHud(); break;
      }
      case 'serveReady': st.ball.trail.clear(); st.ball.setTrail('flat', 0, false); this.refreshHud(); break;
      case 'feed': st.ball.trail.clear(); st.ball.setTrail(this.mode === 'practice' && this.practice.spin !== 'none' ? (this.practice.spin === 'top' ? 'topspin' : this.practice.spin === 'back' ? 'backspin' : 'sidespin') : 'flat', 30, false); if (inPlay) this.sound.hit('barrier', 5, 0, true); break;
      case 'let': if (inPlay) this.ui.call('Let', 'Net serve, play it again', false, 1300); break;
      case 'point': if (inPlay) this.onPoint(e); break;
      case 'gameOver': if (inPlay) { this.lastWinner = e.winner; this.endIn = this.wantReplay > 0 ? 0.6 : this.mode === 'target' ? 0.7 : 1.9; if (e.winner === 1) { this.sound.cheer(1); st.arena.cheer(1); } } break;
      default: break;
    }
  }

  private landed(x: number, z: number): void {
    if (this.targets) {
      const got = this.targets.land(v3(x, 0, z));
      if (got) { const pts = got * this.combo.mult; this.targets.score += pts; this.progress.data.totals.targets++; this.sound.success(this.targets.streak); this.sound.cheer(0.12 + 0.05 * got); this.stage.arena.cheer(0.3); this.ui.call(`+${pts}`, got === 3 ? 'Smallest ring' : '', false, 700); } else this.combo.break();
      this.refreshHud();
    }
    if (this.mode === 'practice' && this.practiceShot) { const cm = Math.round((HALF_L - Math.abs(z)) * 100); this.ui.practiceStat(`${this.practiceShot}<br>Landed ${cm} cm from the end line`); }
  }

  private onPoint(e: Extract<GameEvent, { type: 'point' }>): void {
    const solo = !this.sim.usesServe, win = e.winner === 1, d = this.progress.data;
    if (solo) { if (e.reason === 'net' || e.reason === 'out' || e.reason === 'ownSide') { this.targets?.miss(); this.combo.break(); if (this.mode === 'practice' && this.practiceShot) this.ui.practiceStat(`${this.practiceShot}<br>${e.reason === 'out' ? 'Missed the table' : 'Into the net'}`); this.practiceShot = ''; } this.refreshHud(); return; }
    this.sound.tension(0);
    d.bests.rally = Math.max(d.bests.rally, e.rally);
    if (!win) this.combo.break();
    this.sinceReplay++;
    if (this.mode === 'endless') { if (win) return; this.ui.call('Rally over', `${e.rally} returns`, true, 1800); this.sound.gasp(); return; }
    this.ui.call(win ? (e.ace ? 'Ace' : 'Your point') : 'Their point', reasonText(e.reason, win, e.lastSmash));
    const hype = clamp((win ? 0.35 : 0.2) + e.rally / 30 + (e.lastSmash ? 0.35 : 0), 0, 1); this.sound.cheer(hype); this.stage.arena.cheer(hype);
    const great = (e.rally >= 9 ? 1 : 0) + (e.lastSmash ? 1 : 0) + (this.sim.score.winner ? 1 : 0) + (e.ace && win ? 0.5 : 0);
    if (d.settings.replays && great >= 1 && this.sinceReplay >= (great >= 2 ? 1 : 3)) this.wantReplay = 1.05;
    this.refreshHud();
  }

  private refreshHud(): void {
    const s = this.sim, m = this.mode; if (!m) return;
    if (m === 'quick' || m === 'tournament') {
      const gp = s.score.gamePoint;
      this.ui.score(s.score.player, s.score.opponent, LEVELS[this.level].name, s.server, s.score.winner ? '' : gp === 1 ? 'Game point to you' : gp === -1 ? 'Game point against you' : s.score.deuce ? 'Deuce' : '');
      this.ui.meter('Rally', s.rally, this.combo); this.stage.arena.setScreen(`${s.score.player} : ${s.score.opponent}`, `You v ${LEVELS[this.level].name}`);
    } else if (m === 'endless') { this.ui.solo('Returns', String(s.rally)); this.ui.meter('Best', Math.max(this.progress.data.bests.endless, s.rally), this.combo); this.stage.arena.setScreen(String(s.rally), 'Endless rally'); }
    else if (m === 'target') { this.ui.solo('Time', String(Math.ceil(this.targets!.left))); this.ui.meter('Score', this.targets!.score, this.combo); }
    else if (m === 'tutorial') { this.ui.solo('Lesson', `${Math.min(3, this.tutorial!.step + 1)}/3`); }
  }

  private finish(): void {
    const d = this.progress.data, s = this.sim, mode = this.mode!, won = this.lastWinner === 1, foe = LEVELS[this.level].name, news: string[] = [];
    this.endIn = -1; this.input.enabled = false; this.stage.canvas.classList.remove('playing'); this.ui.hint(null);
    const extra = () => { const n = this.progress.collectNew(); if (n.length) news.push(`Unlocked under Colours: ${n.map((k) => `${k.name} ${k.kind}`).join(', ')}`); this.progress.save(); };
    if (mode === 'quick' || mode === 'tournament') {
      if (won) d.totals.wins++;
      const score = `${s.score.player}-${s.score.opponent}`; let title = won ? `You beat ${foe}` : `${foe} wins`, primary = 'Play again', go = () => this.begin(mode, this.level);
      let second: string | undefined, onSecond: (() => void) | undefined;
      if (mode === 'tournament') {
        const t = d.tournament ?? { round: 0, scores: [] };
        if (won && t.round === 3) { title = 'You won the cup'; d.totals.cups++; d.tournament = null; primary = 'New tournament'; go = () => this.showBracket(); this.sound.cheer(1); }
        else if (won) { d.tournament = { round: t.round + 1, scores: [...t.scores, score] }; primary = 'Next round'; go = () => this.showBracket(); }
        else { title = `Out in round ${t.round + 1}`; d.tournament = null; primary = 'Try again'; go = () => this.showBracket(); }
      } else {
        const i = LEVEL_ORDER.indexOf(this.level);
        if (won && i < 3) { second = `Try ${LEVELS[LEVEL_ORDER[i + 1]].label}`; onSecond = () => this.begin('quick', LEVEL_ORDER[i + 1]); }
        else if (!won && i > 0) { second = `Try ${LEVELS[LEVEL_ORDER[i - 1]].label}`; onSecond = () => this.begin('quick', LEVEL_ORDER[i - 1]); }
      }
      extra();
      this.ui.results({ title, big: score.replace('-', '<span>to</span>'), stats: s.stats, foe, news, lines: [], note: `Longest rally ${s.stats.longest} shots. Style points ${this.combo.style}.`, primary, onPrimary: go, secondary: second, onSecondary: onSecond });
    } else if (mode === 'endless') {
      const n = s.rally, best = n > d.bests.endless; if (best) { d.bests.endless = n; news.push('New personal best'); } extra();
      this.ui.results({ title: 'Endless rally', big: String(n), small: n === 1 ? 'return' : 'returns', news, lines: [['Personal best', String(d.bests.endless)], ['Fastest shot', `${Math.round(s.stats.you.fastest)} km/h`], ['Best combo', `x${this.combo.best}`]], primary: 'Go again', onPrimary: () => this.begin('endless', this.level) });
    } else if (mode === 'target') {
      const t = this.targets!, best = t.score > d.bests.target; if (best) { d.bests.target = t.score; news.push('New personal best'); } extra();
      this.ui.results({ title: 'Target practice', big: String(t.score), small: 'points', news, lines: [['Personal best', String(d.bests.target)], ['Rings hit', `${t.hits} of ${t.shots} shots`], ['Best streak', String(t.bestStreak)], ['Best combo', `x${this.combo.best}`]], primary: 'Go again', onPrimary: () => this.begin('target', this.level) });
    }
    this.mode = null; this.stage.rig.set('menu');
    this.mode = mode; this.paused = true;
  }
}

function reasonText(r: Reason, win: boolean, smash: boolean): string {
  switch (r) {
    case 'missed': return smash ? 'Smash winner' : win ? 'Out of their reach' : 'It got past you';
    case 'doubleBounce': return 'Bounced twice';
    case 'out': return win ? 'Their shot went out' : 'Your shot went out';
    case 'net': return win ? 'They hit the net' : 'Into the net';
    case 'ownSide': return win ? 'It bounced on their own side' : 'It bounced on your own side';
    case 'serviceFault': return win ? 'Service fault by them' : 'Service fault';
    case 'volley': return win ? 'They hit it before the bounce' : 'You hit it before the bounce';
    case 'doubleHit': return 'Hit twice';
  }
}
