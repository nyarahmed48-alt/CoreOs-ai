import { AiController } from '../ai/aiController';
import { PERSONAS, type Mood, type Persona } from '../ai/personas';
import { LEVELS, LEVEL_ORDER, PARTNER, type LevelId } from '../ai/levels';
import { Sound } from '../audio/audio';
import { PlayerController, ASSIST } from '../input/playerController';
import { PointerInput } from '../input/pointer';
import { DT, HALF_L, PADDLE_R, type Side } from '../physics/constants';
import { clamp, clone, len, lerpV, v3 } from '../physics/vec';
import { AutoQuality } from '../render/quality';
import { Stage } from '../render/stage';
import { Ui } from '../ui/ui';
import type { Reason } from '../rules/referee';
import { Combo } from './combo';
import { CALLS, Lines, driveFor } from './drama';
import { POWER_NAME, PowerMeter, type PowerKind } from './power';
import { BASE_Z } from './controller';
import { MatchSim, type Format, type GameEvent } from './matchSim';
import { PRACTICE_DEFAULT, TargetGame, practiceFeed, type ModeId, type PracticeSetup } from './modes';
import { Progress } from './progress';
import { Replay } from './replay';
import { Rng } from './rng';
import { wildLevel } from './send';
import { Tutorial } from './tutorial';

const FORMAT: Record<ModeId, Format> = { quick: 'match', arcade: 'match', send: 'match', tournament: 'match', endless: 'endless', target: 'target', practice: 'practice', tutorial: 'tutorial' };

const ARCADE_REACH = 1.3;
const POWER_COLOR: Record<PowerKind, number> = { fire: 0xff5a14, curve: 0xb84bff, ghost: 0x39d6ff };
const PITCH: Record<LevelId, number> = { easy: 620, medium: 480, hard: 210, pro: 340 };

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
  private lines = new Lines();
  private introIn = 0;
  private slow = 0;
  private quiet = 0; // seconds before the opponent may speak again
  private pushed = false;
  private readyHints = 0;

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
      key: (k) => this.key(k), pause: () => this.escape(), skip: () => { if (this.replay.playing) this.stopReplay(); else if (this.introIn > 0 && this.introIn < 3.1) this.endIntro(); },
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
    this.sound.volume = s.volume; this.sound.crowdVolume = s.crowd; this.sound.musicVolume = s.music; this.sound.apply();
    this.stage.rig.shakeOn = s.shake;
    if (!s.fps) this.ui?.fps(null);
    if (this.versus) this.ai.setDrive(s.closer ? driveFor(this.sim.score) : 0);
  }
  private applySkins(): void { this.stage.you.setColor(this.progress.skin('paddle').color); this.stage.setTable(this.progress.skin('table').color); }

  /** A match to 11 against one of the four opponents. */
  private get versus(): boolean { return this.mode === 'quick' || this.mode === 'arcade' || this.mode === 'send' || this.mode === 'tournament'; }
  private get persona(): Persona { return PERSONAS[this.level]; }

  // ---- flow ----
  toMenu(): void {
    this.leavePlay(); this.mode = null; this.stage.setTheme(null, 1); this.stage.them.setPersona('hard', false);
    // Two AI players rally behind the menu.
    const a = new AiController(1, { ...LEVELS.pro, strokeNoise: 0.018, handNoise: 0.01 }, this.rng), b = new AiController(-1, { ...LEVELS.pro, strokeNoise: 0.018, handNoise: 0.01 }, this.rng);
    this.player = new PlayerController(ASSIST.easy); this.ai = b;
    this.sim = new MatchSim('match', [a, b], this.rng, this.rng.chance(0.5) ? 1 : -1);
    this.sim.start(); this.stage.showMachine(false); this.stage.showTargets([]);
    this.stage.arena.setScreen('NIGHT RALLY', '');
    this.stage.rig.set('menu', true); this.ui.menu();
  }

  private leavePlay(): void {
    this.paused = false; this.input.enabled = false; this.endIn = -1; this.wantReplay = 0; this.hitStop = 0; this.acc = 0; this.introIn = 0; this.slow = 0; this.stage.arena.mood(0); this.stage.you.charge(null); this.stage.them.charge(null); this.stage.ball.setPower(null); this.stage.ball.group.visible = true; this.setMusic('menu', 0.2);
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
    this.assistLevel = mode === 'quick' || mode === 'arcade' || mode === 'tournament' ? level : mode === 'practice' ? this.practiceAssist : 'easy';
    const send = mode === 'send';
    if (send) this.assistLevel = 'easy'; // the aiming is done for you, so all you think about is hitting
    this.player = new PlayerController(ASSIST[this.assistLevel]);
    this.ai = new AiController(-1, mode === 'endless' ? PARTNER : send ? wildLevel(LEVELS[level]) : LEVELS[level], this.rng);
    this.lastServeSide = this.lastServeSide === 1 ? -1 : 1;
    this.sim = new MatchSim(FORMAT[mode], [this.player, this.ai], this.rng, this.lastServeSide);
    const arcade = mode === 'arcade';
    if (arcade) this.sim.power = new PowerMeter();
    this.sim.full = send; this.push = 0; this.told = { v: false, c: false };
    if (arcade || send) { this.sim.paddles[1].radius = PADDLE_R * ARCADE_REACH; this.sim.deadTime = 1.9; }
    this.stage.setTheme(arcade ? 'arcade' : send ? 'send' : null, ARCADE_REACH); this.stage.them.setPersona(level, arcade || send); this.pushed = false; this.quiet = 0; this.setMusic(arcade || send ? 'arcade' : 'match', 0.1);
    if (mode === 'target') { this.targets = new TargetGame(this.rng); this.sim.feedDelay = 0.45; }
    if (mode === 'practice') this.sim.feed = () => practiceFeed(this.practice, this.rng);
    if (mode === 'tutorial') this.tutorial = new Tutorial(this.sim, matchMedia('(pointer: coarse)').matches);
    const machine = !this.sim.opponentActive;
    this.stage.showMachine(machine); this.stage.showTargets(this.targets?.targets ?? []);
    this.ui.startHud(!this.versus, mode !== 'tutorial');
    if (mode === 'practice') this.ui.machine(this.practice, this.practiceAssist);
    this.stage.canvas.classList.add('playing'); this.input.enabled = true; this.auto.reset();
    if (this.versus) { this.refreshHud(); this.startIntro(); } else { this.stage.rig.set('play', true); this.sim.start(); this.refreshHud(); }
  }

  // ---- walk-on ----
  private startIntro(): void {
    const tag = this.mode === 'tournament' ? `Round ${LEVEL_ORDER.indexOf(this.level) + 1} of 4` : this.mode === 'arcade' ? 'Arcade' : this.mode === 'send' ? 'Full Send' : LEVELS[this.level].label;
    this.introIn = 3.4; this.stage.ball.group.visible = false; this.stage.rig.set('intro', true); this.ui.intro(this.level, tag);
    this.stage.them.emote('hello'); this.stage.them.feel('happy', 3); this.stage.arena.cheer(0.7); this.sound.cheer(0.5); this.stage.fx.jets(0.8); this.sound.flame();
    this.sound.chatter(PITCH[this.level], this.persona.intro.length / 4);
  }
  private endIntro(): void {
    this.introIn = 0; this.ui.intro(null); this.stage.ball.group.visible = true; this.stage.rig.set('play', true); this.sim.start(); this.refreshHud();
  }

  private setMusic(track: 'menu' | 'match' | 'arcade', heat: number, hush = false): void {
    const m = this.sound.music; this.musicWant = { track, heat, hush }; if (m) { m.track = track; m.want = heat; m.hush = hush; }
  }
  private musicWant: { track: 'menu' | 'match' | 'arcade'; heat: number; hush: boolean } = { track: 'menu', heat: 0.2, hush: false };

  /** The opponent says something, unless they only just spoke. */
  private talk(kind: 'win' | 'lose' | 'power' | 'burned' | 'push' | 'ahead' | 'gamePoint', mood: Mood, force = false): void {
    if (this.quiet > 0 && !force) return;
    const line = this.lines.pick(this.level + kind, this.persona[kind]); this.quiet = 5;
    this.ui.say(line); this.stage.them.feel(mood, 2); this.sound.chatter(PITCH[this.level], line.length / 4);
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
    const f = { top: [0, 5], chop: [0, -4], hookL: [-5, 1], hookR: [5, 1] }[k], full = s.full ? 1.7 : 1; // keys always go all in here
    this.player.flick(f[0] * full, f[1] * full);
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
    this.input.update(dt); this.syncMusic();

    if (this.replay.playing) { this.drawReplay(dt); return; }
    if (!this.paused) this.advance(dt);
    this.draw(this.paused ? 0 : dt);
  }

  /** Sound only exists after the first tap, so the wanted track is pushed every frame. */
  private syncMusic(): void {
    const m = this.sound.music, w = this.musicWant; if (!m || !this.sound.live) return;
    m.track = w.track; m.want = this.paused ? 0.05 : w.heat; m.hush = w.hush && !this.paused; m.update();
  }

  private advance(dt: number): void {
    this.quiet = Math.max(0, this.quiet - dt);
    if (this.introIn > 0) { this.introIn -= dt; if (this.introIn <= 0) this.endIntro(); return; }
    if (this.slow > 0) { this.slow -= dt; dt *= 0.3; }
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
    if (this.sim.power) { const pw = this.sim.power; this.stage.you.charge(pw.ready(1) ? 0xff5a14 : null); this.stage.them.charge(pw.ready(-1) ? POWER_COLOR[this.persona.signature] : null); }
    if (this.wantReplay > 0) { this.wantReplay -= dt; if (this.wantReplay <= 0) this.startReplay(); }
    else if (this.endIn > 0) { this.endIn -= dt; if (this.endIn <= 0) this.finish(); }
  }

  private serveHint(): void {
    const s = this.sim, touch = matchMedia('(pointer: coarse)').matches;
    if (s.server !== 1 || !s.usesServe) this.ui.hint(null);
    else if (s.phase === 'serve') this.ui.hint(touch ? 'Touch and hold to toss' : 'Hold to toss', 'Your serve');
    else if (s.phase === 'toss') this.ui.hint('Flick to hit', 'Up, down or sideways for spin');
    else if (s.full && s.live && s.receiver === 1 && s.stats.you.fastest < 90) this.ui.hint('Swing as hard as you can', 'Up for speed, diagonal for speed and curve');
    else if (s.power?.ready(1) && s.live && s.receiver === 1 && this.readyHints <= 3) this.ui.hint('Power shot ready', 'Flick up to burn, sideways to curve, down to vanish');
    else this.ui.hint(null);
  }

  private draw(dt: number): void {
    const s = this.sim, a = clamp(this.acc / DT, 0, 1), st = this.stage;
    const jump = len(v3(s.ball.pos.x - s.prevBall.pos.x, s.ball.pos.y - s.prevBall.pos.y, s.ball.pos.z - s.prevBall.pos.z)) > 0.5;
    const ball = jump ? clone(s.ball.pos) : lerpV(s.prevBall.pos, s.ball.pos, a);
    const you = lerpV(s.prevPaddle[0], s.paddles[0].pos, a), them = this.introIn > 0 ? v3(0.32, 1.02 + Math.sin(this.introIn * 2.4) * 0.015, -1.7) : lerpV(s.prevPaddle[1], s.paddles[1].pos, a);
    st.you.pose(you, s.paddles[0].normal, dt); st.them.pose(them, s.paddles[1].normal, dt);
    const plan = this.player.plan, on = this.mode && this.player.assist.marker && s.live && s.receiver === 1 && s.arc;
    const near = plan ? clamp((plan.t - s.time) / 0.7, 0, 1) : 0;
    const land = on && s.arc!.bounce && s.time - s.arcTime < s.arc!.bounceT ? s.arc!.bounce : null;
    st.ball.guides(land, on && plan ? plan.pos : null, near, !!plan?.inZone);
    st.ball.aimAt(this.targets && plan ? this.player.preview() : null);
    if (s.hot && s.phase === 'rally' && dt > 0) st.fx.follow(ball, s.hot, dt);
    if (this.versus) this.ui.sayAt(...this.bubbleAt(them));
    st.render(dt, ball, s.ball.spin, this.mode ? you.x : 0, s.time);
  }

  private bubbleAt(p: { x: number; y: number; z: number }): [number, number] { const q = this.stage.rig.toScreen(p as never); return [q.x, q.y]; }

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
        st.ball.setTrail(e.spin, e.rps, e.smash); this.replay.mark(this.sim.time); st.ball.setPower(e.power);
        if (inPlay && this.sim.full && !e.serve) this.onSend(e); else if (inPlay && e.power) this.onPower(e.side, e.power, e.pos); else if (e.smash) st.fx.impact(e.pos, 'smash');
        if (!inPlay) break;
        if (e.side === 1) {
          if (d.settings.buzz && matchMedia('(pointer: coarse)').matches) navigator.vibrate?.(e.smash ? 28 : 9);
          d.totals.hits++; if (e.smash) d.totals.smashes++; if (e.spin !== 'flat') d.totals.spins++;
          if (!this.sim.full) d.bests.fastest = Math.max(d.bests.fastest, e.kmh);
          d.totals.style += this.combo.shot(e.spin, e.smash); this.ui.shot(e.kmh, e.spin, e.smash, this.sim.full && !e.serve ? (e.bend >= 12 ? `${Math.round(e.bend)} cm curve` : e.push >= 0.85 ? 'Full send' : '') : e.power ? POWER_NAME[e.power] : '');
          if (this.mode === 'practice') { this.practiceShot = `<b>${e.smash ? 'Smash' : this.ui.spinName(e.spin)}</b>, ${Math.round(e.kmh)} km/h, ${Math.round(e.rps)} turns a second`; this.ui.practiceStat(this.practiceShot); }
        }
        if (e.smash && !this.sim.full) { this.hitStop = e.side === 1 ? 0.055 : 0.03; st.rig.kick(e.side === 1 ? 0.9 : 0.6); this.sound.smash(); st.arena.cheer(0.45); this.sound.cheer(0.22); }
        const r = e.rally;
        if (this.sim.usesServe) { this.sound.tension(r / 20); if (r > 0 && r % 10 === 0) { this.sound.cheer(Math.min(0.9, 0.25 + r / 60)); st.arena.cheer(0.5); if (this.mode !== 'endless') this.ui.call(`${r}-shot rally`, '', false, 900); } }
        if (this.versus) { this.setMusic(this.musicWant.track, clamp(0.18 + r / 16, 0, 1), false); if (r === 14) st.fx.jets(0.6); }
        if (this.sim.power?.ready(1) && e.side === 1 && !e.power && this.readyHints < 90) { if (!this.wasReady) { this.sound.ready(); this.readyHints++; } this.wasReady = true; } else if (e.side === 1) this.wasReady = false;
        if (this.mode === 'endless') this.ai.tempo = clamp((r - 4) / 56, 0, 1);
        this.refreshHud(); break;
      }
      case 'serveReady': st.ball.trail.clear(); st.ball.setPower(null); st.ball.setTrail('flat', 0, false); this.refreshHud(); break;
      case 'feed': st.ball.trail.clear(); st.ball.setTrail(this.mode === 'practice' && this.practice.spin !== 'none' ? (this.practice.spin === 'top' ? 'topspin' : this.practice.spin === 'back' ? 'backspin' : 'sidespin') : 'flat', 30, false); if (inPlay) this.sound.hit('barrier', 5, 0, true); break;
      case 'let': if (inPlay) this.ui.call('Let', 'Net serve, play it again', false, 1300); break;
      case 'point': if (inPlay) this.onPoint(e); break;
      case 'gameOver': if (inPlay) { this.lastWinner = e.winner; this.endIn = this.wantReplay > 0 ? 0.6 : this.mode === 'target' ? 0.7 : 1.9; if (e.winner === 1) { this.sound.cheer(1); st.arena.cheer(1); } } break;
      default: break;
    }
  }

  private wasReady = false;
  private onPower(side: Side, k: PowerKind, pos: { x: number; y: number; z: number }): void {
    const st = this.stage, mine = side === 1;
    this.sound.power(k); st.fx.impact(pos as never, k); this.hitStop = 0.08; this.slow = mine ? 0.3 : 0.45; st.rig.kick(1); st.arena.cheer(0.8);
    if (mine) { this.progress.data.totals.powers++; st.them.feel('shock', 1); this.wasReady = false; }
    else { this.ui.call(POWER_NAME[k], 'Incoming', true, 800); this.talk('power', 'angry', true); }
  }

  private push = 0;
  /** Full Send: everything scales with how hard the hit was, so a real full swing feels like one. */
  private onSend(e: Extract<GameEvent, { type: 'stroke' }>): void {
    const st = this.stage, mine = e.side === 1, p = e.push, b = this.progress.data.bests;
    st.fx.impact(e.pos, e.power ?? 'smash'); st.rig.kick(0.25 + 0.75 * p); this.sound.smash();
    if (e.power && p > 0.5) this.sound.power(e.power);
    if (p >= 0.8) { this.hitStop = 0.07; this.slow = mine ? 0.16 : 0.3; st.arena.cheer(0.8); this.sound.cheer(0.35); }
    if (!mine) return;
    this.push = p; if (p >= 0.8) st.them.feel('shock', 0.9);
    if (e.kmh > b.send) { if (b.send > 0 && e.kmh > 90 && !this.told.v) { this.told.v = true; this.ui.call('New speed record', `${Math.round(e.kmh)} km/h`, false, 1000); } b.send = e.kmh; }
    if (e.bend > b.bend) { if (b.bend > 0 && e.bend > 25 && !this.told.c) { this.told.c = true; this.ui.call('New curve record', `${Math.round(e.bend)} cm`, false, 1000); } b.bend = e.bend; }
  }
  /** Records are announced once a match, so they stay special. */
  private told = { v: false, c: false };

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
    const big = e.power ?? (e.rally >= 12 ? 'rally' : e.ace ? 'ace' : e.lastSmash ? 'smash' : null);
    this.ui.call(win ? (big ? this.lines.pick(big, CALLS[big]) : 'Your point') : 'Their point', reasonText(e.reason, win, e.lastSmash));
    const hype = clamp((win ? 0.35 : 0.2) + e.rally / 30 + (e.lastSmash ? 0.35 : 0), 0, 1); this.sound.cheer(hype); this.stage.arena.cheer(hype);
    if (this.versus) this.drama(win, !!big, !!e.power);
    const great = (e.rally >= 9 ? 1 : 0) + (e.lastSmash ? 1 : 0) + (this.sim.score.winner ? 1 : 0) + (e.ace && win ? 0.5 : 0);
    if (d.settings.replays && great >= 1 && this.sinceReplay >= (great >= 2 ? 1 : 3)) this.wantReplay = 1.05;
    this.refreshHud();
  }

  /** Everything that turns a score change into a moment: effort, lights, music, body language and talk. */
  private drama(win: boolean, big: boolean, power: boolean): void {
    const s = this.sim.score, st = this.stage, over = !!s.winner, d = this.progress.data.settings.closer ? driveFor(s) : 0;
    this.ai.setDrive(d);
    st.them.emote(win ? 'lose' : 'win');
    const gp = over ? null : s.gamePoint;
    st.arena.mood(gp ? 1 : 0); this.setMusic(this.musicWant.track, 0.1, !!gp);
    if (win && big && !over) { st.fx.jets(power ? 1 : 0.7); this.sound.flame(); }
    if (over) {
      st.arena.mood(0); this.setMusic(this.musicWant.track, 1); const line = win ? this.persona.beaten : this.persona.won;
      this.ui.say(line, 3200); st.them.feel(win ? 'sad' : 'happy', 4); this.sound.chatter(PITCH[this.level], line.length / 4);
      if (win) { st.fx.confetti(); st.fx.jets(1); this.sound.flame(); }
      return;
    }
    if (win && d >= 0.6 && !this.pushed) { this.pushed = true; this.talk('push', 'angry', true); return; }
    if (d < 0.3) this.pushed = false;
    if (gp) this.talk('gamePoint', gp === 1 ? 'shock' : 'angry');
    else if (win && power) this.talk('burned', 'shock');
    else if (!win && s.opponent - s.player >= 4) this.talk('ahead', 'happy');
    else if (big || this.rng.chance(0.5)) this.talk(win ? 'lose' : 'win', win ? 'sad' : 'happy');
    else st.them.feel(win ? 'sad' : 'happy');
  }

  private refreshHud(): void {
    const s = this.sim, m = this.mode; if (!m) return;
    if (this.versus) {
      const gp = s.score.gamePoint;
      this.ui.score(s.score.player, s.score.opponent, LEVELS[this.level].name, s.server, s.score.winner ? '' : gp === 1 ? 'Game point to you' : gp === -1 ? 'Game point against you' : s.score.deuce ? 'Deuce' : '');
      if (s.full) this.ui.send(s.stats.you.fastest, s.stats.you.bend, this.push); else if (s.power) this.ui.power(s.power.level(1), s.power.level(-1), LEVELS[this.level].name, s.rally); else this.ui.meter('Rally', s.rally, this.combo);
      this.stage.arena.setScreen(`${s.score.player} : ${s.score.opponent}`, `You v ${LEVELS[this.level].name}`);
    } else if (m === 'endless') { this.ui.solo('Returns', String(s.rally)); this.ui.meter('Best', Math.max(this.progress.data.bests.endless, s.rally), this.combo); this.stage.arena.setScreen(String(s.rally), 'Endless rally'); }
    else if (m === 'target') { this.ui.solo('Time', String(Math.ceil(this.targets!.left))); this.ui.meter('Score', this.targets!.score, this.combo); }
    else if (m === 'tutorial') { this.ui.solo('Lesson', `${Math.min(3, this.tutorial!.step + 1)}/3`); }
  }

  private finish(): void {
    const d = this.progress.data, s = this.sim, mode = this.mode!, won = this.lastWinner === 1, foe = LEVELS[this.level].name, news: string[] = [];
    this.endIn = -1; this.input.enabled = false; this.stage.canvas.classList.remove('playing'); this.ui.hint(null);
    const extra = () => { const n = this.progress.collectNew(); if (n.length) news.push(`Unlocked under Colours: ${n.map((k) => `${k.name} ${k.kind}`).join(', ')}`); this.progress.save(); };
    this.stage.arena.mood(0);
    if (this.versus) {
      if (won) { d.totals.wins++; if (mode === 'arcade') d.totals.arcade++; }
      const score = `${s.score.player}-${s.score.opponent}`; let title = won ? `You beat ${foe}` : `${foe} wins`, primary = 'Play again', go = () => this.begin(mode, this.level);
      let second: string | undefined, onSecond: (() => void) | undefined;
      if (mode === 'tournament') {
        const t = d.tournament ?? { round: 0, scores: [] };
        if (won && t.round === 3) { title = 'You won the cup'; d.totals.cups++; d.tournament = null; primary = 'New tournament'; go = () => this.showBracket(); this.sound.cheer(1); }
        else if (won) { d.tournament = { round: t.round + 1, scores: [...t.scores, score] }; primary = 'Next round'; go = () => this.showBracket(); }
        else { title = `Out in round ${t.round + 1}`; d.tournament = null; primary = 'Try again'; go = () => this.showBracket(); }
      } else {
        const i = LEVEL_ORDER.indexOf(this.level);
        if (won && i < 3) { second = `Try ${LEVELS[LEVEL_ORDER[i + 1]].label}`; onSecond = () => this.begin(mode, LEVEL_ORDER[i + 1]); }
        else if (!won && i > 0) { second = `Try ${LEVELS[LEVEL_ORDER[i - 1]].label}`; onSecond = () => this.begin(mode, LEVEL_ORDER[i - 1]); }
      }
      extra();
      this.ui.results({ title, big: score.replace('-', '<span>to</span>'), stats: s.stats, foe, news, lines: [], note: s.full ? `Your records: ${Math.round(d.bests.send)} km/h and a ${Math.round(d.bests.bend)} cm curve.` : `Longest rally ${s.stats.longest} shots. Style points ${this.combo.style}.`, primary, onPrimary: go, secondary: second, onSecondary: onSecond });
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
