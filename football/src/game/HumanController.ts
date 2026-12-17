import * as THREE from 'three';
import { PITCH } from '../config/constants';
import { clamp, distXZ } from '../core/math';
import type { InputManager } from '../engine/Input';
import type { CameraRig } from '../engine/CameraRig';
import type { Player } from '../entities/Player';
import { skillFromInput } from '../entities/SkillMoves';
import type { TacticalAI } from '../ai/TacticalAI';
import type { ShotStyle } from '../physics/KickSolver';
import type { KickFactory } from './KickFactory';
import type { MatchWorld } from './MatchWorld';
import type { Team } from './Team';

export type ChargeAction = 'pass' | 'shoot' | 'through' | 'lob';

export interface RestartContext {
  taker: Player;
  type: 'kickoff' | 'throw' | 'corner' | 'goalkick' | 'freekick' | 'penalty';
  /** called with the plan when the human executes the restart */
  execute: (kind: ChargeAction, aimDir: THREE.Vector3, power: number, style: ShotStyle) => void;
}

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

/**
 * Maps the InputManager to the human-controlled player: camera-relative
 * movement, hold-to-power passing/shooting with finesse/trivela/chip
 * modifiers, contextual skill-move combos, defending (switch, jockey,
 * tackle, slide, teammate contain) and set-piece aiming.
 */
export class HumanController {
  player: Player | null = null;
  charging: ChargeAction | null = null;
  chargeTime = 0;
  /** forbid control changes (e.g. training modes with a single player) */
  lockPlayer = false;
  readonly aimArrow: THREE.Mesh;
  private lastTap = { t: -10, s: 0, f: 0 };
  private prevMoveMag = 0;
  private restartAim = new THREE.Vector3(1, 0, 0);
  private time = 0;

  constructor(
    private readonly world: MatchWorld,
    readonly team: Team | null,
    private readonly input: InputManager,
    private readonly camera: CameraRig,
    private readonly kicks: KickFactory,
    private readonly ai: TacticalAI | null,
  ) {
    const shape = new THREE.Shape();
    shape.moveTo(-0.18, 0); shape.lineTo(0.18, 0); shape.lineTo(0.18, 2.2); shape.lineTo(0.5, 2.2); shape.lineTo(0, 3.0); shape.lineTo(-0.5, 2.2); shape.lineTo(-0.18, 2.2);
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(Math.PI / 2);
    this.aimArrow = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xfff35c, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
    this.aimArrow.visible = false;
    world.scene.add(this.aimArrow);

    world.events.on('possession', (e) => {
      if (this.lockPlayer || !this.team || e.team !== this.team.side) return;
      const p = this.world.players.find((x) => x.id === e.playerId);
      if (p && !p.isGK) this.setPlayer(p);
    });
    world.events.on('kick', (e) => {
      if (this.lockPlayer || !this.team || e.team !== this.team.side || e.isShot) return;
      const lk = this.world.lastKick;
      if (lk && lk.receiver && !lk.receiver.isGK && lk.player === this.player) this.setPlayer(lk.receiver);
    });
  }

  setPlayer(p: Player | null): void {
    if (this.player === p) return;
    if (this.player) {
      this.player.human = false;
      this.player.rig.setMarker(false);
    }
    this.player = p;
    this.charging = null;
    if (p) {
      p.human = true;
      p.rig.setMarker(true, 0xfff35c);
      p.moveDir.set(0, 0, 0);
    }
  }

  get power(): number {
    return this.charging ? clamp(this.chargeTime / (this.charging === 'shoot' ? 0.7 : 0.8), 0, 1) : 0;
  }

  private stickWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.camera.stickToWorld(this.input.move.x, this.input.move.y, out);
  }

  private switchPlayer(): void {
    if (!this.team || this.lockPlayer) return;
    const ball = this.world.ball.p;
    const dir = this.stickWorld(_v);
    const cands = this.team.players.filter((p) => p !== this.player && !p.isGK && p.active && !p.sentOff);
    let best: Player | null = null;
    let bestS = -Infinity;
    for (const c of cands) {
      let s = -distXZ(c.pos, ball);
      if (dir.lengthSq() > 0.1 && this.player) {
        _w.subVectors(c.pos, this.player.pos).setY(0).normalize();
        s += _w.dot(dir.normalize()) * 12;
      }
      if (s > bestS) {
        bestS = s;
        best = c;
      }
    }
    if (best) this.setPlayer(best);
  }

  private tackleCooldown = 0;

  /** Switch to the outfield teammate nearest the ball (if clearly closer). */
  private switchToClosest(): void {
    if (!this.team || this.lockPlayer) return;
    const ball = this.world.ball.p;
    const cur = this.player;
    let best: Player | null = null;
    let bd = Infinity;
    for (const c of this.team.players) {
      if (c.isGK || !c.active || c.sentOff) continue;
      const d = distXZ(c.pos, ball);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    if (best && best !== cur && (!cur || distXZ(cur.pos, ball) > bd + 3)) this.setPlayer(best);
  }

  /** Best teammate in a direction for a pass. */
  private passTarget(p: Player, dir: THREE.Vector3, through: boolean): Player | null {
    if (!this.team) return null;
    let best: Player | null = null;
    let bestS = -Infinity;
    for (const m of this.world.teammatesOf(p)) {
      _w.subVectors(m.pos, p.pos).setY(0);
      const d = _w.length();
      if (d < 3 || d > 55) continue;
      _w.divideScalar(d);
      const cos = _w.dot(dir);
      if (cos < 0.55) continue;
      let s = cos * 2.2 - d / 45;
      if (through && (m.role === 'FWD' || m.runner)) s += 0.3;
      if (m.isGK) s -= 0.8;
      if (s > bestS) {
        bestS = s;
        best = m;
      }
    }
    return best;
  }

  private shotStyle(): ShotStyle {
    if (this.input.isDown('lob')) return 'chip';
    if (this.input.isDown('finesse')) return 'finesse';
    if (this.input.isDown('trivela')) return 'trivela';
    return 'power';
  }

  /** Lateral aim (−1..1, shooter's right +) from the stick relative to the goal direction. */
  private aimLateral(p: Player): number | null {
    const st = this.stickWorld(_v);
    if (st.lengthSq() < 0.05 || !this.team) return null;
    const gx = this.team.oppGoalX;
    const f = _w.set(gx - p.pos.x, 0, -p.pos.z).normalize();
    const right = new THREE.Vector3(-f.z, 0, f.x);
    const lat = st.dot(right);
    // convert shooter-right lateral into goal z
    return clamp(lat * Math.sign(right.z || 1), -1, 1);
  }

  /** Aim assist when the stick is neutral: the corner away from the keeper. */
  private autoAim(p: Player): number | null {
    const opp = this.world.teams[1 - p.team];
    const gk = opp?.gk;
    if (!gk) return null;
    if (!this.world.assists.shot) return null;
    return gk.pos.z > 0 ? -0.45 : 0.45;
  }

  /** Main per-tick update. */
  update(dt: number, phase: 'play' | 'restart' | 'frozen', restart: RestartContext | null): void {
    this.time += dt;
    const p = this.player;
    this.aimArrow.visible = false;
    if (!p) return;
    p.dribbleAssist = this.world.assists.dribble;
    if (phase === 'frozen') {
      p.moveDir.set(0, 0, 0);
      return;
    }
    if (phase === 'restart') {
      if (restart && restart.taker === p) this.restartControl(dt, restart);
      else {
        p.moveDir.set(0, 0, 0);
        if (restart && this.team && restart.taker.team === this.team.side) {
          // allow taking control of the taker
          if (restart.taker !== p && !this.lockPlayer && !restart.taker.isGK) this.setPlayer(restart.taker);
        }
      }
      return;
    }

    const w = this.world;
    const input = this.input;
    const hasBall = w.owner === p;
    const ballDist = distXZ(p.pos, w.ball.p);
    const looseNear = !w.owner && ballDist < 1.4 && w.ball.p.y < 1.1;
    const attacking = hasBall || (w.possessionTeam === p.team && !w.owner);

    // movement
    // SWITCH: change to the best team-mate any time you don't have the ball
    if (input.pressed('switch') && !hasBall && !this.lockPlayer) {
      this.switchPlayer();
      return;
    }
    const skillMod = input.isDown('skill') && hasBall;
    this.stickWorld(_v);
    if (skillMod) p.moveDir.set(0, 0, 0);
    else p.moveDir.copy(_v);
    p.sprint = input.isDown('sprint');
    p.jockey = input.isDown('jockey') && !hasBall;
    p.faceTarget = p.jockey ? w.ball.p : null;
    if (input.isDown('jockey') && hasBall) {
      // shielding: slow, face away from nearest opponent
      p.moveDir.multiplyScalar(0.45);
      p.sprint = false;
    }

    // teammate contain (press)
    if (this.ai) {
      this.ai.forcedPresser = null;
      if (!attacking && input.isDown('finesse') && w.owner && w.owner.team !== p.team && this.team) {
        const mates = this.team.outfield.filter((m) => m !== p).sort((a, b) => distXZ(a.pos, w.owner!.pos) - distXZ(b.pos, w.owner!.pos));
        this.ai.forcedPresser = mates[0] ?? null;
      }
    }

    // --- skill moves ---
    const moveMag = this.input.move.length();
    if (hasBall && p.canAct) {
      const flick = input.consumeFlick();
      let skillDir: { s: number; f: number } | null = null;
      let doubleTap = false;
      if (flick) {
        const dw = this.camera.stickToWorld(flick.x, flick.y, _w);
        skillDir = { s: dw.dot(p.right(_v)), f: dw.dot(p.forward(new THREE.Vector3())) };
      } else if (skillMod && moveMag > 0.6 && this.prevMoveMag <= 0.6) {
        const dw = this.stickWorld(_w).normalize();
        skillDir = { s: dw.dot(p.right(_v)), f: dw.dot(p.forward(new THREE.Vector3())) };
      }
      if (skillDir) {
        const same = Math.sign(skillDir.f) === Math.sign(this.lastTap.f) && Math.abs(skillDir.f) > 0.5;
        doubleTap = same && this.time - this.lastTap.t < 0.38;
        this.lastTap = { t: this.time, s: skillDir.s, f: skillDir.f };
        const id = skillFromInput(skillDir, null, doubleTap);
        if (id) w.trySkill(p, id, skillDir.s >= 0 ? 1 : -1);
      }
      if (skillMod) {
        const btn = input.pressed('pass') ? 'pass' : input.pressed('through') ? 'through' : input.pressed('lob') ? 'lob' : input.pressed('shoot') ? 'shoot' : null;
        if (btn) {
          const id = skillFromInput(null, btn, false);
          const side = this.input.move.x >= 0 ? 1 : -1;
          if (id) w.trySkill(p, id, side);
          this.prevMoveMag = moveMag;
          return;
        }
      }
    }
    this.prevMoveMag = moveMag;

    // --- attacking actions (with ball, or first-time on a loose ball) ---
    if ((hasBall || looseNear) && p.canAct && !skillMod) {
      for (const a of ['pass', 'shoot', 'through', 'lob'] as ChargeAction[]) {
        if (input.pressed(a)) {
          if (this.charging === 'shoot' && a === 'pass') {
            // shot cancel → fake shot / Cruyff
            this.charging = null;
            if (hasBall) w.trySkill(p, 'fakeShot', this.input.move.x >= 0 ? 1 : -1);
            return;
          }
          if (!this.charging || (this.charging === 'lob' && a === 'shoot')) {
            this.charging = a;
            this.chargeTime = 0;
          }
        }
      }
      if (this.charging) {
        this.chargeTime += dt;
        const releasedNow = input.released(this.charging) || this.chargeTime > 1.25;
        if (releasedNow) {
          this.fire(p, this.charging, this.power);
          this.charging = null;
        }
      }
      return;
    }
    if (!hasBall && this.charging && !looseNear) {
      // keep the charge alive briefly for first-time finishes as the ball arrives
      this.chargeTime += dt;
      if (input.released(this.charging) || this.chargeTime > 1.5) this.charging = null;
    }

    // headers: ball in the air nearby
    const b = w.ball.p;
    if (!w.owner && ballDist < 2.2 && b.y > 1.2 && b.y < 2.6 && p.canAct) {
      if (input.pressed('shoot') || input.pressed('pass')) {
        const shoot = input.pressed('shoot');
        const target = shoot && this.team
          ? this.kicks.aimPoint(p, this.aimLateral(p), 0.2)
          : (this.passTarget(p, this.stickWorld(_v).lengthSq() > 0.05 ? _v.normalize() : p.forward(_w), false)?.pos.clone() ?? p.forward(_w).multiplyScalar(12).add(p.pos));
        p.startHeader({ ...this.kicks.header(p, target, 0.7, shoot), windup: 0.18 }, clamp(b.y - 1.75, 0.15, 0.7));
        return;
      }
    }

    // --- assisted defending (DEFEND button): auto-press, stay goal-side, auto-tackle ---
    this.tackleCooldown = Math.max(0, this.tackleCooldown - dt);
    if (!attacking && input.isDown('defend')) {
      if (input.pressed('defend')) this.switchToClosest();
      const q = this.player ?? p;
      const carrier = w.owner && w.owner.team !== q.team ? w.owner : null;
      let target: THREE.Vector3;
      if (carrier) {
        // cut off the route to our goal, slightly ahead of the carrier
        const ownGoalX = this.team ? this.team.ownGoalX : -52.5;
        const goalSide = _w.set(ownGoalX - carrier.pos.x, 0, -carrier.pos.z).normalize();
        target = carrier.pos.clone().addScaledVector(carrier.vel, 0.35).addScaledVector(goalSide, distXZ(q.pos, carrier.pos) > 3 ? 0.6 : 0.2);
      } else {
        target = w.interceptFor(q, 2.2)?.point.clone() ?? w.ball.p.clone();
      }
      const d = distXZ(q.pos, target);
      q.moveDir.set(target.x - q.pos.x, 0, target.z - q.pos.z);
      if (d > 0.05) q.moveDir.normalize().multiplyScalar(Math.min(1, d / 1.2));
      q.sprint = d > 2.5;
      q.jockey = false;
      q.faceTarget = d < 3 ? w.ball.p : null;
      if (carrier && this.tackleCooldown <= 0 && distXZ(q.pos, w.ball.p) < 1.9 && q.canAct) {
        w.tryStandingTackle(q);
        this.tackleCooldown = 0.75;
      }
    }

    // --- defending ---
    if (!attacking) {
      if (input.pressed('pass')) this.switchPlayer();
      if (input.pressed('shoot') && ballDist < 2.4) w.tryStandingTackle(p);
      if (input.pressed('through')) {
        const dir = this.stickWorld(_v).lengthSq() > 0.05 ? _v.clone().normalize() : _w.subVectors(w.ball.p, p.pos).setY(0).normalize().clone();
        w.trySlide(p, dir);
      }
    } else if (input.pressed('pass') && !hasBall && w.owner && w.owner.team === p.team) {
      // call for the ball: nothing to do, but allow switching when teammate has it far away
    } else if (input.pressed('pass') && !w.owner) {
      this.switchPlayer();
    }
  }

  private fire(p: Player, action: ChargeAction, power: number): void {
    const w = this.world;
    if (!p.canAct) return;
    const stick = this.stickWorld(_v);
    const dir = stick.lengthSq() > 0.05 ? stick.clone().normalize() : p.forward(new THREE.Vector3());
    const errScale = 0.85;
    switch (action) {
      case 'pass': {
        const m = this.passTarget(p, dir, false);
        const target = m ? m.pos.clone().addScaledVector(m.vel, clamp(distXZ(m.pos, p.pos) / 18, 0.15, 1)) : dir.clone().multiplyScalar(8 + power * 22).add(p.pos);
        if (m) {
          target.x = clamp(target.x, -PITCH.halfL + 1.5, PITCH.halfL - 1.5);
          target.z = clamp(target.z, -PITCH.halfW + 1.5, PITCH.halfW - 1.5);
        }
        p.startKick(this.kicks.groundPass(p, target, m, power, errScale));
        break;
      }
      case 'through': {
        const m = this.passTarget(p, dir, true);
        const lead = 5 + power * 12;
        const target = m ? m.pos.clone().addScaledVector(m.vel, 0.9).addScaledVector(dir, lead * 0.6).addScaledVector(new THREE.Vector3(this.team?.attackDir ?? 1, 0, 0), lead * 0.4) : dir.clone().multiplyScalar(14 + power * 20).add(p.pos);
        target.x = clamp(target.x, -PITCH.halfL + 3, PITCH.halfL - 3);
        target.z = clamp(target.z, -PITCH.halfW + 3, PITCH.halfW - 3);
        p.startKick(this.kicks.throughBall(p, target, m, power, errScale));
        break;
      }
      case 'lob': {
        const team = this.team;
        const wideFinalThird = team && p.pos.x * team.attackDir > 28 && Math.abs(p.pos.z) > 13;
        if (wideFinalThird && stick.lengthSq() < 0.05 && team) {
          const target = new THREE.Vector3(team.oppGoalX - team.attackDir * (6 + power * 7), 0, clamp(-p.pos.z * 0.12, -5, 5));
          p.startKick(this.kicks.lob(p, target, null, power, errScale, true));
        } else {
          const m = this.passTarget(p, dir, false);
          const target = m ? m.pos.clone().addScaledVector(m.vel, 1.2) : dir.clone().multiplyScalar(15 + power * 30).add(p.pos);
          p.startKick(this.kicks.lob(p, target, m, power, errScale, !!wideFinalThird));
        }
        break;
      }
      case 'shoot': {
        const style = this.shotStyle();
        // a quick tap is a well-placed finish, not a weak scuff
        const pw = this.chargeTime < 0.14 ? 0.68 : power;
        const aim = this.kicks.aimPoint(p, this.aimLateral(p) ?? this.autoAim(p), pw * pw * 0.9);
        p.startKick(this.kicks.shot(p, { aim, power: pw, style, errorScale: this.world.assists.shot ? 0.45 : 0.8 }));
        break;
      }
    }
    void w;
  }

  /** Error-free preview of the shot being charged (for the aim reticle / path), or null. */
  shotPreview(): { aim: THREE.Vector3; v: THREE.Vector3; w: THREE.Vector3; power: number; goalX: number } | null {
    const p = this.player;
    if (!p || this.charging !== 'shoot' || !this.team) return null;
    const w = this.world;
    const near = w.owner === p || (!w.owner && distXZ(p.pos, w.ball.p) < 2.5 && w.ball.p.y < 1.2);
    if (!near) return null;
    const power = this.power;
    const style = this.shotStyle();
    const aim = this.kicks.aimPoint(p, this.aimLateral(p) ?? this.autoAim(p), power * power * 0.9);
    const plan = this.kicks.shot(p, { aim, power, style, errorScale: 0 });
    return { aim, v: plan.v, w: plan.w, power, goalX: this.team.oppGoalX };
  }

  /** Set-piece aiming: stick rotates the aim arrow; buttons execute. */
  private restartControl(dt: number, ctx: RestartContext): void {
    const p = ctx.taker;
    p.moveDir.set(0, 0, 0);
    const st = this.stickWorld(_v);
    if (this.restartAim.lengthSq() < 0.1 || st.lengthSq() > 0.05) {
      if (st.lengthSq() > 0.05) this.restartAim.lerp(st.normalize(), Math.min(1, dt * 6)).normalize();
      else this.restartAim.copy(p.forward(_w));
    }
    if (this.restartAim.lengthSq() < 0.1) this.restartAim.copy(p.forward(_w));
    p.faceTarget = _w.copy(p.pos).add(this.restartAim);
    this.aimArrow.visible = true;
    this.aimArrow.position.set(this.world.ball.p.x, 0.04, this.world.ball.p.z);
    this.aimArrow.rotation.y = Math.atan2(this.restartAim.x, this.restartAim.z);
    for (const a of ['pass', 'shoot', 'through', 'lob'] as ChargeAction[]) {
      if (this.input.pressed(a) && !this.charging) {
        this.charging = a;
        this.chargeTime = 0;
      }
    }
    if (this.charging) {
      this.chargeTime += dt;
      if (this.input.released(this.charging) || this.chargeTime > 1.25) {
        ctx.execute(this.charging, this.restartAim.clone(), this.power, this.shotStyle());
        this.charging = null;
      }
    }
  }

  resetAim(dir: THREE.Vector3): void {
    this.restartAim.copy(dir).setY(0).normalize();
  }

  dispose(): void {
    this.world.scene.remove(this.aimArrow);
  }
}
