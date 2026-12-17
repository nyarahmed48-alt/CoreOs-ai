import * as THREE from 'three';
import { PITCH } from '../config/constants';
import { clamp, dirToYaw, distXZ } from '../core/math';
import type { Player } from '../entities/Player';
import type { Team } from '../game/Team';

/** Line a defensive wall 9.15 m from the ball, covering the near post. */
export function placeWall(defenders: Player[], ball: THREE.Vector3, goalX: number, count: number): Player[] {
  const nearPost = Math.abs(ball.z) > 4 ? Math.sign(ball.z) * 1.6 : 0;
  const target = new THREE.Vector3(goalX, 0, nearPost);
  const dir = target.clone().sub(ball).setY(0).normalize();
  const center = ball.clone().addScaledVector(dir, 9.15);
  const perp = new THREE.Vector3(-dir.z, 0, dir.x);
  const wall = defenders.slice(0, count);
  const yaw = dirToYaw(-dir.x, -dir.z);
  wall.forEach((p, i) => {
    const off = (i - (count - 1) / 2) * 0.58;
    const pos = center.clone().addScaledVector(perp, off);
    p.teleport(pos.x, pos.z, yaw);
    p.aiTarget.set(pos.x, 0, pos.z);
  });
  return wall;
}

export function jumpWall(wall: Player[], rand: () => number): void {
  for (const p of wall) {
    if (!p.active || p.sentOff) continue;
    p.setAction('wallJump', 0.95);
    p.doJump(0.38 + rand() * 0.18);
  }
}

/** Number of wall players for a free kick distance. */
export function wallSize(distance: number): number {
  if (distance > 31) return 0;
  if (distance > 27) return 3;
  if (distance > 22) return 4;
  return 5;
}

/** Attacking + defending box positions for corners / wide free kicks. */
export function boxPositions(attack: Team, defend: Team, ball: THREE.Vector3, goalX: number, excluded: Set<Player>): void {
  const dir = Math.sign(goalX);
  const zs = Math.sign(ball.z || 1);
  const spots = [
    new THREE.Vector3(goalX - dir * 5.5, 0, zs * 2.4), new THREE.Vector3(goalX - dir * 6.5, 0, -zs * 2.5),
    new THREE.Vector3(goalX - dir * 10.5, 0, 0.5), new THREE.Vector3(goalX - dir * 8, 0, -zs * 5.5),
    new THREE.Vector3(goalX - dir * 17, 0, zs * 3), new THREE.Vector3(goalX - dir * 20, 0, -zs * 8),
  ];
  const att = attack.active.filter((p) => !p.isGK && !excluded.has(p)).sort((a, b) => b.stats.physical - a.stats.physical);
  att.forEach((p, i) => {
    const s = spots[i];
    const pos = s ? s.clone() : new THREE.Vector3(-dir * 2 + (i - 6) * 4 * dir * 0, 0, (i - 7) * 6);
    if (!s) pos.set(goalX - dir * (35 + i * 2), 0, (i % 2 ? 1 : -1) * 10);
    p.teleport(pos.x, pos.z, dirToYaw(ball.x - pos.x, ball.z - pos.z));
    p.aiTarget.copy(pos);
  });
  // defenders: zonal 6-yard line + man-mark the most dangerous
  const def = defend.active.filter((p) => !p.isGK && !excluded.has(p));
  const zonal = [
    new THREE.Vector3(goalX - dir * 1.2, 0, zs * 3.2), new THREE.Vector3(goalX - dir * 5, 0, zs * 1.5), new THREE.Vector3(goalX - dir * 5, 0, -zs * 1.5),
    new THREE.Vector3(goalX - dir * 5.5, 0, 0),
  ];
  def.forEach((p, i) => {
    let pos: THREE.Vector3;
    if (i < zonal.length) pos = zonal[i]!.clone();
    else {
      const mark = att[(i - zonal.length) % Math.max(1, att.length)];
      pos = mark ? mark.pos.clone().add(new THREE.Vector3(dir * 0.9, 0, 0.3)) : new THREE.Vector3(goalX - dir * 12, 0, 0);
    }
    pos.x = clamp(pos.x, -PITCH.halfL + 0.5, PITCH.halfL - 0.5);
    p.teleport(pos.x, pos.z, dirToYaw(ball.x - pos.x, ball.z - pos.z));
    p.aiTarget.copy(pos);
  });
}

/** Push every player at least `radius` metres from the ball (except the taker). */
export function clearRadius(players: Player[], ball: THREE.Vector3, radius: number, taker: Player | null): void {
  for (const p of players) {
    if (p === taker || p.isGK) continue;
    const d = distXZ(p.pos, ball);
    if (d < radius) {
      const dx = (p.pos.x - ball.x) / (d || 1), dz = (p.pos.z - ball.z) / (d || 1);
      // keep everyone on the pitch (pushing radially from a touchline ball can exit it)
      const nx = clamp(ball.x + dx * radius, -PITCH.halfL + 1, PITCH.halfL - 1);
      const nz = clamp(ball.z + dz * radius, -PITCH.halfW + 1.5, PITCH.halfW - 1.5);
      p.teleport(nx, nz, p.yaw);
      p.aiTarget.copy(p.pos);
    }
  }
}
