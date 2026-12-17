import * as THREE from 'three';
import { clamp } from '../core/math';
import type { Player } from '../entities/Player';
import type { BallBody } from './BallPhysics';
import { rollingSpin } from './KickSolver';

const _t = new THREE.Vector3();
const _f = new THREE.Vector3();
const _err = new THREE.Vector3();

/**
 * Player–ball dribble tether.
 *
 * - Close control (jogging / turning / jockeying near opponents): a stiff,
 *   stat-scaled spring steers the rolling ball to the control point every tick.
 * - Sprinting: discrete physical touches push the ball ahead; touch distance
 *   grows with speed and shrinks with Dribbling. Between touches the ball is a
 *   free rolling body, so opponents can genuinely nick it.
 * - Low stamina adds noise to every touch (first-touch accuracy degradation).
 */
export function dribbleBall(player: Player, ball: BallBody, dt: number, rand: () => number): void {
  const sp = player.speed;
  const sprintV = player.sprintSpeed();
  const sf = clamp(sp / sprintV, 0, 1.2);
  const drib = player.stats.dribbling / 100;
  const ctrl = player.stats.ballControl / 100;
  const tired = 1.15 - player.stamina;
  player.forward(_f);

  const kicking = player.action === 'kick';
  // human dribble assist: 1 = close control even at full sprint, 2 = ball glued to the feet
  const assist = player.human ? player.dribbleAssist : 0;
  const ahead = kicking ? 0.42 : assist ? 0.4 + 0.3 * sf : 0.36 + 0.22 * sf + (player.sprint ? sf * sf * (1.55 - drib) * 1.3 : 0);
  _t.copy(_f).multiplyScalar(ahead).add(player.pos).addScaledVector(player.vel, 0.06);
  _err.set(_t.x - ball.p.x, 0, _t.z - ball.p.z);
  player.touchTimer -= dt;

  const closeControl = assist > 0 || kicking || !player.sprint || sp < sprintV * 0.62;
  if (closeControl) {
    const k = 8 + 12 * drib + assist * 10;
    const dvx = player.vel.x + _err.x * k;
    const dvz = player.vel.z + _err.z * k;
    const a = Math.min(1, dt * (9 + 14 * ctrl + assist * 12));
    if (assist === 2) {
      // locked: pull the ball onto the control point so sharp turns can't lose it
      const pull = Math.min(1, dt * 22);
      ball.p.x += _err.x * pull;
      ball.p.z += _err.z * pull;
    }
    ball.v.x += (dvx - ball.v.x) * a;
    ball.v.z += (dvz - ball.v.z) * a;
    if (ball.p.y < 0.2) ball.v.y = Math.min(ball.v.y, 0);
    const hs = Math.hypot(ball.v.x, ball.v.z);
    const lim = sp + 4;
    if (hs > lim) {
      ball.v.x *= lim / hs;
      ball.v.z *= lim / hs;
    }
    rollingSpin(ball.v, ball.w);
    // small touches for the animation cadence
    if (player.touchTimer <= 0 && sp > 1) {
      player.touchTimer = 0.42 - 0.12 * sf;
      player.side = player.side > 0 ? -1 : 1;
    }
  } else {
    const dist = Math.hypot(ball.p.x - player.pos.x, ball.p.z - player.pos.z);
    const along = (ball.p.x - player.pos.x) * _f.x + (ball.p.z - player.pos.z) * _f.z;
    if (player.touchTimer <= 0 && dist < 1.05 && along < ahead * 0.85) {
      const noise = (1 - ctrl) * 0.22 * tired + 0.02;
      const ang = (rand() - 0.5) * noise * 2;
      const c = Math.cos(ang), s = Math.sin(ang);
      const dx = _f.x * c - _f.z * s, dz = _f.x * s + _f.z * c;
      const touchSpeed = sp * (1.22 + (1 - drib) * 0.35 + tired * 0.1);
      ball.v.set(dx * touchSpeed, 0.35, dz * touchSpeed);
      rollingSpin(ball.v, ball.w);
      player.touchTimer = 0.3 + 0.22 * sf * (1.4 - drib);
      player.side = player.side > 0 ? -1 : 1;
      player.footTarget.copy(ball.p);
      player.footWeight = 0.6;
    }
  }
}
