import { PITCH } from '../config/constants';
import { dirToYaw } from '../core/math';
import type { GameContext } from '../game/GameContext';
import type { WorldConfig } from '../game/MatchWorld';
import { TrainingBase, trainingSetups } from './TrainingBase';

type AttemptState = 'live' | 'shot' | 'done';

/**
 * Normal Mode (Goalkeeper Only): attacker vs an elite keeper, no outfield
 * defenders. Each attempt starts from a random spot; track goals, saves,
 * streaks and the keeper's save rate.
 */
export class GoalkeeperMode extends TrainingBase {
  readonly title = 'Goalkeeper Duel';
  private attempts = 0;
  private goals = 0;
  private saves = 0;
  private misses = 0;
  private streak = 0;
  private bestStreak = 0;
  private state: AttemptState = 'live';
  private timer = 0;

  constructor(ctx: GameContext, config: WorldConfig) {
    super(ctx, config, trainingSetups(['FWD'], ['GK']));
    this.initHuman(true);
    this.initKeeper(6);
  }

  override enter(): void {
    super.enter();
    this.ctx.hud.configure({ scoreboard: false, radar: false, player: true });
    this.ctx.hud.setHint('1v1 the keeper: power, finesse (E+K), trivela (F+K), chip (I+K) · R next attempt');
    this.unsubs.push(
      this.world.events.on('kick', (e) => { if (e.isShot && this.state === 'live') { this.state = 'shot'; this.timer = 0; } }),
      this.world.events.on('goalLine', () => this.end('goal')),
      this.world.events.on('save', () => { if (this.state !== 'done') this.end('save'); }),
      this.world.events.on('ballOut', () => this.end('miss')),
    );
    this.newAttempt();
  }

  private newAttempt(): void {
    const r = this.world.rng;
    const dist = 14 + r.next() * 16;
    const ang = (r.next() - 0.5) * 1.2;
    const x = PITCH.halfL - Math.cos(ang) * dist, z = Math.sin(ang) * dist;
    this.striker.teleport(x - 0.6, z, dirToYaw(PITCH.halfL - x, -z));
    this.keeperAI?.gk.teleport(PITCH.halfL - 1.2, 0, dirToYaw(-1, 0));
    if (this.keeperAI) this.keeperAI.state = 'position';
    this.ballToFeet(this.striker);
    this.state = 'live';
    this.timer = 0;
  }

  private end(kind: 'goal' | 'save' | 'miss' | 'timeout'): void {
    if (this.state === 'done') return;
    this.state = 'done';
    this.timer = 0;
    this.attempts++;
    if (kind === 'goal') {
      this.goals++;
      this.streak++;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      this.ctx.hud.bigMessage('GOAL!', this.streak > 1 ? `${this.streak} in a row` : '', 1.5);
      this.ctx.audio.goal();
      this.finishTelemetry('GOAL!');
    } else {
      if (kind === 'save') this.saves++;
      else this.misses++;
      this.streak = 0;
      this.ctx.hud.bigMessage(kind === 'save' ? 'SAVED' : kind === 'miss' ? 'MISSED' : 'TOO SLOW', '', 1.3);
      this.finishTelemetry(kind === 'save' ? 'Saved' : 'Missed');
    }
  }

  protected override onReset(): void {
    if (this.state !== 'done') this.end('timeout');
    this.newAttempt();
  }

  protected override restart(): void {
    this.attempts = this.goals = this.saves = this.misses = this.streak = 0;
    this.newAttempt();
  }

  protected override preStep(dt: number): void {
    if (this.keyPressed('KeyB')) this.cycleBall();
    this.timer += dt;
    if (this.state === 'live' && this.timer > 9) this.end('timeout');
    if (this.state === 'shot' && this.timer > 5) this.end('miss');
    if (this.state === 'shot' && this.keeperAI && this.world.owner === this.keeperAI.gk) this.end('save');
    if (this.state === 'done' && this.timer > 1.8) this.newAttempt();
  }

  protected override hudUpdate(): void {
    const faced = this.goals + this.saves;
    this.ctx.hud.setInfo('Goalkeeper Duel', [
      ['Attempts', String(this.attempts)], ['Goals', String(this.goals)], ['Saved', String(this.saves)], ['Missed', String(this.misses)],
      ['Streak', String(this.streak)], ['Best streak', String(this.bestStreak)],
      ['Keeper save rate', faced ? `${Math.round((this.saves / faced) * 100)}%` : '—'],
    ]);
  }
}
