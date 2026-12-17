import * as THREE from 'three';
import { PITCH, type DifficultyParams } from '../config/constants';
import { clamp, distXZ, pointSegmentDistXZ } from '../core/math';
import { FORMATION_SLOTS } from './Formations';
import type { Player } from '../entities/Player';
import type { Team } from '../game/Team';
import type { MatchWorld } from '../game/MatchWorld';
import type { KickFactory } from '../game/KickFactory';
import type { SkillId } from '../entities/SkillMoves';

export type AIPhase = 'play' | 'restart' | 'frozen';

interface Option {
  kind: 'shoot' | 'pass' | 'through' | 'cross' | 'dribble' | 'skill' | 'clear' | 'hold';
  util: number;
  target?: THREE.Vector3;
  receiver?: Player;
  skill?: SkillId;
  side?: number;
}

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

/**
 * Team brain: utility AI for the ball carrier, influence-map driven support
 * runs (half-spaces, triangles, overlaps, runs in behind), and an
 * out-of-possession block with coordinated press + cover, jockeying,
 * tackle timing and offside-line discipline.
 */
export class TacticalAI {
  /** set by the human controller: teammate asked to press ("contain") */
  forcedPresser: Player | null = null;
  private carrierTarget = new Map<number, THREE.Vector3>();
  private runs = new Map<number, { target: THREE.Vector3; until: number }>();
  private containSince = new Map<number, number>();

  constructor(
    private readonly world: MatchWorld,
    readonly team: Team,
    private readonly kicks: KickFactory,
  ) {}

  private get diff(): DifficultyParams {
    return this.world.difficultyFor(this.team.players[0]!);
  }

  private get dir(): number {
    return this.team.attackDir;
  }

  /** attack-relative x (−1 own goal … +1 opp goal) */
  private rel(x: number): number {
    return (x * this.dir) / PITCH.halfL;
  }

  private worldX(rel: number): number {
    return rel * PITCH.halfL * this.dir;
  }

  /** x of the opponents' second-last defender (offside line), in world space. */
  offsideLineX(): number {
    const opp = this.world.teams[1 - this.team.side];
    if (!opp) return this.team.oppGoalX;
    const xs = opp.active.map((p) => p.pos.x * this.dir).sort((a, b) => b - a);
    const second = xs[1] ?? xs[0] ?? PITCH.halfL;
    const ballRel = this.world.ball.p.x * this.dir;
    return Math.max(second, ballRel, 0) * this.dir;
  }

  private anchorFor(p: Player, attacking: boolean): THREE.Vector3 {
    const slot = FORMATION_SLOTS[this.team.tactics.formation][p.slotIndex] ?? FORMATION_SLOTS[this.team.tactics.formation][0]!;
    const ball = this.world.ball.p;
    const bRel = this.rel(ball.x);
    const bZ = (ball.z * this.dir) / PITCH.halfW;
    const ment = this.team.tactics.mentality === 'attacking' ? 0.1 : this.team.tactics.mentality === 'defensive' ? -0.1 : 0;
    let x: number, z: number;
    if (attacking) {
      x = slot.x + 0.42 + ment + bRel * 0.38;
      z = slot.z * 1.08 * this.team.tactics.width + bZ * 0.18;
      if (slot.role === 'DEF') x = Math.min(x, bRel + 0.05);
    } else {
      x = slot.x + 0.18 + ment + bRel * 0.42;
      z = slot.z * 0.72 + bZ * 0.32;
      // never deeper than the box edge for midfield / attack, compact distance to ball
      x = Math.min(x, bRel + (slot.role === 'FWD' ? 0.25 : 0.1));
    }
    x = clamp(x, -0.92, 0.9);
    z = clamp(z, -0.95, 0.95);
    return new THREE.Vector3(this.worldX(x), 0, z * PITCH.halfW * this.dir);
  }

  update(dt: number, phase: AIPhase, human: Player | null): void {
    if (phase === 'frozen') {
      for (const p of this.team.players) if (p !== human && !p.isGK && p.aiEnabled) this.stop(p);
      return;
    }
    if (phase === 'restart') {
      for (const p of this.team.players) {
        if (p === human || p.isGK || !p.aiEnabled || !p.canAct) continue;
        this.moveTo(p, p.aiTarget, 0.4, true);
        p.faceTarget = this.world.ball.p;
      }
      return;
    }

    const w = this.world;
    const owner = w.owner;
    const attacking = (owner ? owner.team : w.possessionTeam) === this.team.side;
    const players = this.team.players.filter((p) => p.canAct && !p.isGK && p.aiEnabled);

    // loose-ball chasers
    let chasers: Player[] = [];
    if (!owner) {
      const ranked = this.team.players
        .filter((p) => p.active && !p.sentOff && !p.isGK)
        .map((p) => ({ p, i: w.interceptFor(p, 2.2) }))
        .filter((e) => e.i !== null)
        .sort((a, b) => a.i!.t - b.i!.t);
      chasers = ranked.slice(0, this.diff.pressIntensity > 0.7 ? 2 : 1).map((e) => e.p);
      for (const { p, i } of ranked.slice(0, 2)) if (chasers.includes(p) && i) p.aiTarget.copy(i.point);
    }

    // defending roles
    let presser: Player | null = null;
    let cover: Player | null = null;
    if (owner && owner.team !== this.team.side) {
      const byDist = this.team.players.filter((p) => p.active && !p.sentOff && !p.isGK).sort((a, b) => distXZ(a.pos, owner.pos) - distXZ(b.pos, owner.pos));
      presser = this.forcedPresser && byDist.includes(this.forcedPresser) ? this.forcedPresser : byDist[0] ?? null;
      const others = byDist.filter((p) => p !== presser);
      if (this.diff.pressIntensity > 0.5 || this.team.tactics.pressing === 'high') cover = others[0] ?? null;
      // the human may be the natural presser: AI still assigns cover
      if (presser === human) presser = null;
    }

    for (const p of players) {
      if (p === human) continue;
      if (p === owner) {
        this.carrier(p, dt);
        continue;
      }
      p.jockey = false;
      if (chasers.includes(p)) {
        this.moveTo(p, p.aiTarget, 0.2, true);
        p.faceTarget = null;
        continue;
      }
      if (attacking) this.support(p, owner);
      else if (p === presser && owner) this.press(p, owner);
      else if (p === cover && owner) this.coverLane(p, owner);
      else this.defendShape(p, owner);
    }
  }

  private stop(p: Player): void {
    p.moveDir.set(0, 0, 0);
    p.sprint = false;
    p.jockey = false;
  }

  private moveTo(p: Player, target: THREE.Vector3, arrive = 0.6, urgent = false): void {
    _v.set(target.x - p.pos.x, 0, target.z - p.pos.z);
    const d = _v.length();
    if (d < arrive) {
      p.moveDir.set(0, 0, 0);
      p.sprint = false;
      return;
    }
    _v.divideScalar(d);
    const mag = clamp(d / 2.5, 0.25, 1);
    p.moveDir.copy(_v).multiplyScalar(mag);
    p.sprint = urgent ? d > 3 : d > 9;
  }

  // ---------------- in possession: ball carrier ----------------

  private carrier(p: Player, dt: number): void {
    const w = this.world;
    const tgt = this.carrierTarget.get(p.id);
    if (w.time < p.nextDecision && tgt) {
      this.moveTo(p, tgt, 0.3, distXZ(p.pos, tgt) > 5);
      return;
    }
    p.nextDecision = w.time + this.diff.decisionInterval * (0.8 + w.rng.next() * 0.4);
    const opts = this.evaluate(p);
    const noise = this.diff.decisionNoise;
    let best: Option | null = null;
    let bestU = -Infinity;
    for (const o of opts) {
      const u = o.util + w.rng.gauss() * noise * 0.25;
      if (u > bestU) {
        bestU = u;
        best = o;
      }
    }
    if (!best) return;
    this.execute(p, best);
    void dt;
  }

  private laneSafety(from: THREE.Vector3, to: THREE.Vector3, passSpeed: number): number {
    let safety = 1;
    const len = distXZ(from, to);
    for (const o of this.world.opponentsOf(this.team.players[0]!)) {
      const { d, t } = pointSegmentDistXZ(o.pos.x, o.pos.z, from.x, from.z, to.x, to.z);
      const ballTime = (t * len) / passSpeed;
      const oppTime = Math.max(0, d - 0.9) / (o.sprintSpeed() * 0.85) + 0.22 + (1 - this.diff.awareness) * 0.1;
      const margin = oppTime - ballTime;
      const s = 1 / (1 + Math.exp(-margin * 5));
      safety = Math.min(safety, s);
    }
    return safety;
  }

  private evaluate(p: Player): Option[] {
    const w = this.world;
    const opts: Option[] = [];
    const team = this.team;
    const goalX = team.oppGoalX;
    const ballP = w.ball.p;
    const dGoal = Math.hypot(goalX - p.pos.x, p.pos.z);
    const pressure = this.kicks.pressureOn(p);
    const offside = this.offsideLineX();
    const nearestOpp = w.opponentsOf(p).reduce((m, o) => Math.min(m, distXZ(o.pos, p.pos)), 99);

    // shoot
    if (dGoal < 33) {
      const xg = this.kicks.xgFor(p);
      const shootBias = 0.6 + this.diff.awareness * 0.6;
      opts.push({ kind: 'shoot', util: xg * 6 * shootBias + (dGoal < 18 ? 0.3 : 0) + (dGoal < 11 ? 0.45 : 0) - (dGoal > 26 ? 0.25 : 0) });
    }

    // passes
    for (const m of w.teammatesOf(p)) {
      const d = distXZ(m.pos, p.pos);
      if (d < 4 || d > 48) continue;
      if (m.isGK && pressure < 1.2) continue;
      if (Math.abs(m.pos.z) > PITCH.halfW - 0.8 || Math.abs(m.pos.x) > PITCH.halfL - 0.5) continue;
      const lead = _w.copy(m.pos).addScaledVector(m.vel, clamp(d / 17, 0.2, 1.2));
      lead.x = clamp(lead.x, -PITCH.halfL + 2, PITCH.halfL - 2);
      lead.z = clamp(lead.z, -PITCH.halfW + 2.5, PITCH.halfW - 2.5);
      const mateOff = (lead.x * this.dir > offside * this.dir + 0.3) && lead.x * this.dir > 0;
      if (mateOff) continue;
      const speed = 12 + d * 0.25;
      const safety = this.laneSafety(ballP, lead, speed);
      const open = w.influence.openness(team.side, lead.x, lead.z);
      const progress = ((lead.x - p.pos.x) * this.dir) / 30;
      const danger = Math.max(0, (lead.x * this.dir - 18) / 34);
      const backPenalty = progress < -0.2 ? 0.15 + Math.max(0, p.pos.x * this.dir - 20) / 60 : 0;
      const value = 0.3 + progress * 0.55 + danger * 0.5 - backPenalty + (pressure > 1 ? 0.15 : 0);
      opts.push({ kind: 'pass', util: safety * safety * open * value, target: lead.clone(), receiver: m });

      // through ball for runners
      if ((m.runner || m.role === 'FWD' || m.wideRole) && m.vel.x * this.dir > 1.5) {
        const tb = lead.clone().addScaledVector(new THREE.Vector3(this.dir, 0, 0), 6 + m.speed * 0.5);
        tb.x = clamp(tb.x, -PITCH.halfL + 6, PITCH.halfL - 6);
        tb.z = clamp(tb.z, -PITCH.halfW + 6, PITCH.halfW - 6);
        const onsideNow = m.pos.x * this.dir <= offside * this.dir + 0.2;
        if (onsideNow) {
          const s2 = this.laneSafety(ballP, tb, 15);
          const open2 = w.influence.openness(team.side, tb.x, tb.z);
          const v2 = 0.45 + (tb.x * this.dir) / 60 + Math.max(0, (tb.x * this.dir - 25) / 30);
          opts.push({ kind: 'through', util: s2 * s2 * open2 * v2 * (0.5 + this.diff.awareness * 0.3), target: tb, receiver: m });
        }
      }
    }

    // cross from wide final third
    if (p.pos.x * this.dir > 30 && Math.abs(p.pos.z) > 14) {
      const inBox = w.teammatesOf(p).filter((m) => m.pos.x * this.dir > PITCH.halfL - 18 && Math.abs(m.pos.z) < 12);
      if (inBox.length > 0) {
        const target = inBox.sort((a, b) => b.stats.physical - a.stats.physical)[0]!;
        const tp = new THREE.Vector3(goalX - this.dir * (7 + w.rng.next() * 4), 0, clamp(target.pos.z, -6, 6));
        opts.push({ kind: 'cross', util: 0.42 + inBox.length * 0.1, target: tp, receiver: target });
      }
    }

    // dribble lanes
    const toGoal = Math.atan2(goalX - p.pos.x, -p.pos.z);
    for (const a of [-1.1, -0.55, 0, 0.55, 1.1]) {
      const ang = toGoal + a;
      const pt = new THREE.Vector3(p.pos.x + Math.sin(ang) * 7, 0, p.pos.z + Math.cos(ang) * 7);
      if (Math.abs(pt.z) > PITCH.halfW - 1 || Math.abs(pt.x) > PITCH.halfL - 1) continue;
      const open = w.influence.openness(team.side, pt.x, pt.z);
      const progress = ((pt.x - p.pos.x) * this.dir) / 7;
      let blocked = 0;
      for (const o of w.opponentsOf(p)) {
        const { d } = pointSegmentDistXZ(o.pos.x, o.pos.z, p.pos.x, p.pos.z, pt.x, pt.z);
        if (d < 1.6) blocked += 1;
      }
      const u = (0.2 + progress * 0.3 + (p.pos.x * this.dir > 15 ? 0.1 : 0)) * open * (0.6 + p.stats.dribbling / 200) - blocked * 0.25 + (nearestOpp > 6 ? 0.2 : 0);
      opts.push({ kind: 'dribble', util: u, target: pt });
    }

    // skill moves when an opponent is in front
    if (nearestOpp < 2.8 && p.stats.skill >= 2 && w.rng.next() < this.diff.skillRate * 3) {
      const front = w.opponentsOf(p).find((o) => distXZ(o.pos, p.pos) < 2.8 && _v.subVectors(o.pos, p.pos).setY(0).normalize().dot(p.forward(_w)) > 0.6);
      if (front) {
        const choices: SkillId[] = ['stepOver', 'ballRoll'];
        if (p.stats.skill >= 3) choices.push('heelToHeel', 'doubleStepOver', 'fakeShot');
        if (p.stats.skill >= 4) choices.push('roulette', 'rainbow');
        if (p.stats.skill >= 5) choices.push('elastico');
        const skill = choices[Math.floor(w.rng.next() * choices.length)]!;
        opts.push({ kind: 'skill', util: 0.5 + p.stats.skill * 0.06, skill, side: w.rng.next() < 0.5 ? 1 : -1 });
      }
    }

    // own-box danger: clear it
    if (p.pos.x * this.dir < -PITCH.halfL + 20 && pressure > 1.1) {
      opts.push({ kind: 'clear', util: 0.55 + pressure * 0.15 });
    }
    opts.push({ kind: 'hold', util: 0.05 });
    return opts;
  }

  private execute(p: Player, o: Option): void {
    const w = this.world;
    const diff = this.diff;
    switch (o.kind) {
      case 'shoot': {
        const lateral = (w.rng.next() < 0.6 ? -Math.sign(p.pos.z || 1) : Math.sign(p.pos.z || 1)) * (0.55 + w.rng.next() * 0.35);
        const dist = Math.hypot(this.team.oppGoalX - p.pos.x, p.pos.z);
        const style = dist > 20 ? (w.rng.next() < 0.5 ? 'finesse' : 'power') : dist < 9 && w.rng.next() < 0.25 ? 'finesse' : 'power';
        const aim = this.kicks.aimPoint(p, lateral, w.rng.next() * 0.45);
        p.startKick(this.kicks.shot(p, { aim, power: 0.55 + w.rng.next() * 0.35, style, errorScale: diff.shotError }));
        break;
      }
      case 'pass':
        p.startKick(this.kicks.groundPass(p, o.target!, o.receiver ?? null, 0.4, diff.passError));
        break;
      case 'through':
        p.startKick(this.kicks.throughBall(p, o.target!, o.receiver ?? null, 0.5, diff.passError));
        break;
      case 'cross':
        p.startKick(this.kicks.lob(p, o.target!, o.receiver ?? null, 0.6, diff.passError, true));
        break;
      case 'clear':
        p.startKick(this.kicks.clearance(p, new THREE.Vector3(this.dir, 0, Math.sign(p.pos.z || 1) * 0.3)));
        break;
      case 'skill': {
        if (!w.trySkill(p, o.skill!, o.side ?? 1)) this.carrierTarget.set(p.id, p.forward().multiplyScalar(4).add(p.pos));
        break;
      }
      case 'dribble': {
        this.carrierTarget.set(p.id, o.target!.clone());
        this.moveTo(p, o.target!, 0.3, w.influence.openness(this.team.side, o.target!.x, o.target!.z) > 0.6);
        break;
      }
      case 'hold':
      default: {
        // shield: turn away from nearest opponent
        const opp = w.opponentsOf(p).sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
        const away = opp ? _v.subVectors(p.pos, opp.pos).setY(0).normalize().multiplyScalar(3).add(p.pos) : p.pos.clone();
        this.carrierTarget.set(p.id, away.clone());
        this.moveTo(p, away, 0.3, false);
        break;
      }
    }
  }

  // ---------------- in possession: support ----------------

  private support(p: Player, owner: Player | null): void {
    const w = this.world;
    const anchor = this.anchorFor(p, true);
    const offside = this.offsideLineX();
    const carrier = owner && owner.team === this.team.side ? owner : null;

    // ongoing run?
    const run = this.runs.get(p.id);
    if (run && w.time < run.until) {
      // hold the line until the carrier looks up, then burst
      const target = run.target.clone();
      if (carrier && carrier.forward(_v).x * this.dir < 0.2) target.x = Math.min(target.x * this.dir, offside * this.dir - 0.6) * this.dir;
      this.moveTo(p, target, 0.4, true);
      return;
    }

    if (w.time >= p.nextDecision) {
      p.nextDecision = w.time + 0.5 + w.rng.next() * 0.6;
      // runs in behind
      if (carrier && (p.runner || p.role === 'FWD') && carrier.pos.x * this.dir > -10 && w.rng.next() < 0.18 + this.diff.awareness * 0.2) {
        const tx = clamp(offside + this.dir * (6 + w.rng.next() * 8), -PITCH.halfL + 4, PITCH.halfL - 4);
        this.runs.set(p.id, { target: new THREE.Vector3(tx, 0, clamp(anchor.z + (w.rng.next() - 0.5) * 10, -PITCH.halfW + 3, PITCH.halfW - 3)), until: w.time + 2.2 });
        return;
      }
      // overlap: wide defender on ball side when a teammate holds it wide ahead of him
      if (carrier && p.wideRole && Math.sign(carrier.pos.z) === Math.sign(anchor.z) && Math.abs(carrier.pos.z) > 12 && (carrier.pos.x - p.pos.x) * this.dir > 0 && w.rng.next() < 0.5) {
        const tx = clamp(carrier.pos.x + this.dir * 12, -PITCH.halfL + 4, PITCH.halfL - 6);
        this.runs.set(p.id, { target: new THREE.Vector3(tx, 0, Math.sign(anchor.z) * (PITCH.halfW - 3)), until: w.time + 3 });
        return;
      }
      // pick the best support spot around the anchor
      const candidates: THREE.Vector3[] = [anchor.clone()];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        candidates.push(new THREE.Vector3(anchor.x + Math.cos(a) * 7, 0, anchor.z + Math.sin(a) * 7));
      }
      if (carrier && p.role === 'MID') {
        // check short to form a triangle
        const toMe = _v.subVectors(p.pos, carrier.pos).setY(0).normalize();
        candidates.push(carrier.pos.clone().addScaledVector(toMe, 10));
      }
      let best = anchor;
      let bestS = -Infinity;
      for (const c of candidates) {
        c.x = clamp(c.x, -PITCH.halfL + 2, PITCH.halfL - 2);
        c.z = clamp(c.z, -PITCH.halfW + 1.5, PITCH.halfW - 1.5);
        let s = w.influence.openness(this.team.side, c.x, c.z) * 1.3;
        if (carrier) s += this.laneSafety(carrier.pos, c, 15) * 0.9;
        s += ((c.x * this.dir) / PITCH.halfL) * 0.35;
        // half-space bonus (between centre and wide channels)
        const hz = Math.abs(c.z);
        if (hz > 8 && hz < 20 && c.x * this.dir > 10) s += 0.2;
        s -= distXZ(c, anchor) * 0.035;
        if (c.x * this.dir > offside * this.dir - 0.4 && c.x * this.dir > 0) s -= 1.2;
        for (const m of w.teammatesOf(p)) if (distXZ(m.pos, c) < 6) s -= 0.25;
        if (s > bestS) {
          bestS = s;
          best = c;
        }
      }
      p.aiTarget.copy(best);
    }
    this.moveTo(p, p.aiTarget, 0.8, distXZ(p.pos, p.aiTarget) > 12);
    p.faceTarget = null;
  }

  // ---------------- out of possession ----------------

  private press(p: Player, carrier: Player): void {
    const w = this.world;
    const ownGoal = new THREE.Vector3(this.team.ownGoalX, 0, 0);
    const goalSide = _v.subVectors(ownGoal, carrier.pos).setY(0).normalize();
    const d = distXZ(p.pos, carrier.pos);
    const contain = 1.6 + (1 - this.diff.pressIntensity) * 0.8;
    if (d > 3.2) {
      this.containSince.delete(p.id);
      const t = carrier.pos.clone().addScaledVector(carrier.vel, 0.35).addScaledVector(goalSide, contain);
      this.moveTo(p, t, 0.2, true);
      p.jockey = false;
      p.faceTarget = null;
      return;
    }
    // jockey / contain: stay goal-side, face the ball — but only for so long
    p.jockey = true;
    p.faceTarget = w.ball.p;
    const t0 = this.containSince.get(p.id) ?? w.time;
    this.containSince.set(p.id, t0);
    const gentle = carrier.human && w.assists.gentle;
    const patience = (2.4 - this.diff.pressIntensity * 1.2) * (carrier.speed < 1.5 ? 0.5 : 1) * (gentle ? 1.9 : 1);
    const commit = w.time - t0 > patience;
    const hold = commit ? w.ball.p.clone() : carrier.pos.clone().addScaledVector(goalSide, contain);
    this.moveTo(p, hold, 0.1, commit);
    if (w.time < p.nextDecision) return;
    p.nextDecision = w.time + this.diff.decisionInterval * 0.8;
    const ballOff = distXZ(w.ball.p, carrier.controlPoint(_w));
    const facingAway = carrier.forward(_w).dot(goalSide) > 0.3;
    const timing = this.diff.tackleTiming;
    const exposed = ballOff > 0.55 || carrier.offBalance > 0 || carrier.action === 'kick';
    const dBall = distXZ(p.pos, w.ball.p);
    if (dBall < 2.0 && (exposed || facingAway || commit || w.rng.next() < timing * (gentle ? 0.08 : 0.25))) {
      w.tryStandingTackle(p);
      this.containSince.set(p.id, w.time + 0.6);
      return;
    }
    // last-ditch slide when beaten and the ball is running loose
    const beaten = (carrier.pos.x - p.pos.x) * this.dir < -0.5;
    if (!gentle && beaten && ballOff > 0.7 && distXZ(p.pos, w.ball.p) < 3.2 && w.rng.next() < 0.12 + timing * 0.15) {
      const dir = _v.subVectors(w.ball.p, p.pos).setY(0).normalize();
      w.trySlide(p, dir.clone());
    }
  }

  private coverLane(p: Player, carrier: Player): void {
    const w = this.world;
    // find the most dangerous receiver and stand in the lane
    let danger: Player | null = null;
    let bestD = -Infinity;
    for (const o of w.teammatesOf(carrier)) {
      if (o.isGK) continue;
      const v = (o.pos.x * -this.dir) / PITCH.halfL - distXZ(o.pos, carrier.pos) * 0.01;
      if (v > bestD) {
        bestD = v;
        danger = o;
      }
    }
    if (!danger) return this.defendShape(p, carrier);
    const t = carrier.pos.clone().lerp(danger.pos, 0.45);
    this.moveTo(p, t, 0.5, distXZ(p.pos, t) > 6);
    p.faceTarget = w.ball.p;
  }

  private defendShape(p: Player, carrier: Player | null): void {
    const w = this.world;
    const anchor = this.anchorFor(p, false);
    // defensive line discipline: back line shares one x, steps up together
    if (p.role === 'DEF') {
      const ballRel = this.rel(w.ball.p.x);
      let line = clamp(ballRel - 0.36, -0.86, -0.1);
      if (this.team.tactics.pressing === 'high') line += 0.06;
      if (this.team.tactics.pressing === 'low') line -= 0.06;
      // drop if an attacker is running in behind
      const opp = w.teams[1 - this.team.side];
      if (opp) for (const a of opp.outfield) {
        if (this.rel(a.pos.x) < line && a.vel.x * -this.dir > 3) line = Math.max(-0.88, this.rel(a.pos.x) - 0.03);
      }
      anchor.x = this.worldX(line);
      // goal-side marking of a nearby attacker
      let mark: Player | null = null;
      let md = 9;
      for (const a of w.opponentsOf(p)) {
        if (a.isGK) continue;
        const d = distXZ(a.pos, anchor);
        if (d < md && this.rel(a.pos.x) < 0) {
          md = d;
          mark = a;
        }
      }
      if (mark) {
        const toGoal = _v.set(this.team.ownGoalX - mark.pos.x, 0, -mark.pos.z).normalize();
        anchor.z = mark.pos.z + toGoal.z * 1.5;
      }
    }
    if (carrier && distXZ(p.pos, carrier.pos) < 6) p.faceTarget = w.ball.p;
    else p.faceTarget = null;
    this.moveTo(p, anchor, 0.8, distXZ(p.pos, anchor) > 10);
    p.jockey = false;
  }
}
