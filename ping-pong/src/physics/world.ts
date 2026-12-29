import {
  BALL_R, BARRIER_H, COURT_HALF_L, COURT_HALF_W, HALF_L, HALF_W, NET_H, NET_HALF_W, NET_TOP,
  PADDLE_HALF_T, PADDLE_R, TABLE_H, TABLE_THICK, type Side,
} from './constants';
import { integrateVelocity, type Ball } from './ball';
import { BARRIER, FLOOR, NET, NET_CORD, RUBBER, STEEL, TABLE, resolveContact, type Surface } from './contact';
import { clone, copy, v3, type V3 } from './vec';

export type HitKind = 'table' | 'tableSide' | 'net' | 'floor' | 'frame' | 'barrier' | 'paddle';

export interface HitEvent {
  kind: HitKind;
  /** Which end of the table (table hits) or whose paddle (paddle hits). */
  side: Side;
  pos: V3;
  /** Normal impact speed in m/s. */
  speed: number;
  /** Table hit within a ball radius of the edge, or ball clipping the net cord. */
  edge: boolean;
}

/** A paddle is a thin disc that moves at constant velocity during a step. */
export interface Paddle {
  side: Side;
  pos: V3;
  vel: V3;
  /** Unit normal of the hitting face. */
  normal: V3;
  radius: number;
  /** Seconds left before this paddle can touch the ball again. */
  cooldown: number;
}

export const makePaddle = (side: Side): Paddle => ({
  side, pos: v3(0, 1, side * 1.6), vel: v3(), normal: v3(0, 0, -side), radius: PADDLE_R, cooldown: 0,
});

interface Box { cx: number; cy: number; cz: number; hx: number; hy: number; hz: number; kind: HitKind; surf: Surface }

const box = (kind: HitKind, surf: Surface, cx: number, cy: number, cz: number, hx: number, hy: number, hz: number): Box =>
  ({ kind, surf, cx, cy, cz, hx, hy, hz });

export const LEG_X = 0.58;
export const LEG_Z = 0.92;
const legH = TABLE_H - TABLE_THICK;

const TABLE_BOX = box('table', TABLE, 0, TABLE_H - TABLE_THICK / 2, 0, HALF_W, TABLE_THICK / 2, HALF_L);
const NET_BOX = box('net', NET, 0, TABLE_H + NET_H / 2, 0, NET_HALF_W, NET_H / 2, 0.0015);
const NEAR_BOXES: Box[] = [
  TABLE_BOX,
  NET_BOX,
  box('frame', STEEL, NET_HALF_W, TABLE_H + NET_H / 2 - 0.02, 0, 0.009, NET_H / 2 + 0.02, 0.009),
  box('frame', STEEL, -NET_HALF_W, TABLE_H + NET_H / 2 - 0.02, 0, 0.009, NET_H / 2 + 0.02, 0.009),
  ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) =>
    box('frame', STEEL, sx * LEG_X, legH / 2, sz * LEG_Z, 0.025, legH / 2, 0.025))),
];
const FAR_BOXES: Box[] = [
  ...[-1, 1].map((s) => box('barrier', BARRIER, s * COURT_HALF_W, BARRIER_H / 2, 0, 0.02, BARRIER_H / 2, COURT_HALF_L)),
  ...[-1, 1].map((s) => box('barrier', BARRIER, 0, BARRIER_H / 2, s * COURT_HALF_L, COURT_HALF_W, BARRIER_H / 2, 0.02)),
];

const EPS = 1e-4;

/** Scratch result of a distance query: distance from the ball surface, and contact normal. */
const q = { d: 0, nx: 0, ny: 0, nz: 0 };

function distBox(b: Box, x: number, y: number, z: number): void {
  const lx = x - b.cx, ly = y - b.cy, lz = z - b.cz;
  const qx = lx < -b.hx ? -b.hx : lx > b.hx ? b.hx : lx;
  const qy = ly < -b.hy ? -b.hy : ly > b.hy ? b.hy : ly;
  const qz = lz < -b.hz ? -b.hz : lz > b.hz ? b.hz : lz;
  const dx = lx - qx, dy = ly - qy, dz = lz - qz;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (d > 1e-9) {
    q.d = d - BALL_R; q.nx = dx / d; q.ny = dy / d; q.nz = dz / d;
    return;
  }
  // Centre inside the box (should never happen with sweeping): leave through the nearest face.
  const ex = b.hx - Math.abs(lx), ey = b.hy - Math.abs(ly), ez = b.hz - Math.abs(lz);
  q.nx = q.ny = q.nz = 0;
  if (ey <= ex && ey <= ez) { q.ny = ly >= 0 ? 1 : -1; q.d = -ey - BALL_R; }
  else if (ex <= ez) { q.nx = lx >= 0 ? 1 : -1; q.d = -ex - BALL_R; }
  else { q.nz = lz >= 0 ? 1 : -1; q.d = -ez - BALL_R; }
}

function distPaddle(p: Paddle, x: number, y: number, z: number): void {
  const lx = x - p.pos.x, ly = y - p.pos.y, lz = z - p.pos.z;
  const n = p.normal;
  const h = lx * n.x + ly * n.y + lz * n.z;
  let tx = lx - h * n.x, ty = ly - h * n.y, tz = lz - h * n.z;
  const r = Math.sqrt(tx * tx + ty * ty + tz * tz);
  if (r <= p.radius) {
    const s = h >= 0 ? 1 : -1;
    q.nx = n.x * s; q.ny = n.y * s; q.nz = n.z * s;
    q.d = Math.abs(h) - BALL_R - PADDLE_HALF_T;
    return;
  }
  const f = (r - p.radius) / r;
  tx = tx * f + h * n.x; ty = ty * f + h * n.y; tz = tz * f + h * n.z;
  const d = Math.sqrt(tx * tx + ty * ty + tz * tz);
  q.nx = tx / d; q.ny = ty / d; q.nz = tz / d;
  q.d = d - BALL_R - PADDLE_HALF_T;
}

/**
 * Custom continuous collision. The ball is advanced along its path by the distance to the
 * nearest surface (conservative advancement), so no speed can carry it through anything.
 */
export class World {
  paddles: Paddle[] = [];
  /** Lets the game replace the bare rubber bounce with a full stroke (swing + aim assist). */
  onPaddle: ((p: Paddle, b: Ball, n: V3) => void) | null = null;

  private avg = v3();
  private n = v3();
  private zero = v3();

  /** Advance the ball by dt, appending contacts to `events`. */
  step(b: Ball, dt: number, events: HitEvent[]): void {
    integrateVelocity(b, dt, this.avg);
    let vx = this.avg.x, vy = this.avg.y, vz = this.avg.z;
    for (const p of this.paddles) if (p.cooldown > 0) p.cooldown -= dt;

    let left = dt;
    for (let iter = 0; iter < 200 && left > 1e-9; iter++) {
      // Largest safe time step before anything could be touched.
      let tSafe = left;
      let hitBox: Box | null = null;
      let hitPaddle: Paddle | null = null;
      let floor = false;
      let hx = 0, hy = 0, hz = 0, hd = 0;
      const pos = b.pos;
      const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
      const reach = speed * left + EPS;

      const df = pos.y - BALL_R;
      if (df < reach) {
        if (df <= EPS) { if (vy < 0) { floor = true; hx = 0; hy = 1; hz = 0; hd = df; tSafe = 0; } }
        else if (vy < 0) tSafe = Math.min(tSafe, df / -vy + 1e-7);
      }
      const boxes = Math.abs(pos.x) > 1.4 || Math.abs(pos.z) > 1.9 ? FAR_BOXES : NEAR_BOXES;
      if (tSafe > 0) for (const bx of boxes) {
        distBox(bx, pos.x, pos.y, pos.z);
        if (q.d >= reach) continue;
        if (q.d <= EPS) {
          if (vx * q.nx + vy * q.ny + vz * q.nz < -1e-9) {
            hitBox = bx; hx = q.nx; hy = q.ny; hz = q.nz; hd = q.d; tSafe = 0; break;
          }
          if (q.d < -EPS) { pos.x -= q.nx * q.d; pos.y -= q.ny * q.d; pos.z -= q.nz * q.d; }
          tSafe = Math.min(tSafe, 0.0005 / Math.max(speed, 0.05));
        } else tSafe = Math.min(tSafe, q.d / Math.max(speed, 1e-6) + 1e-9);
      }
      if (tSafe > 0) for (const p of this.paddles) {
        if (p.cooldown > 0) continue;
        distPaddle(p, pos.x, pos.y, pos.z);
        const rx = vx - p.vel.x, ry = vy - p.vel.y, rz = vz - p.vel.z;
        const rs = Math.sqrt(rx * rx + ry * ry + rz * rz);
        if (q.d >= rs * left + EPS) continue;
        if (q.d <= EPS) {
          if (rx * q.nx + ry * q.ny + rz * q.nz < -1e-9) {
            hitPaddle = p; hx = q.nx; hy = q.ny; hz = q.nz; hd = q.d; tSafe = 0; break;
          }
          if (q.d < -EPS) { pos.x -= q.nx * q.d; pos.y -= q.ny * q.d; pos.z -= q.nz * q.d; }
          tSafe = Math.min(tSafe, 0.0005 / Math.max(rs, 0.05));
        } else tSafe = Math.min(tSafe, q.d / Math.max(rs, 1e-6) + 1e-9);
      }

      if (tSafe > 0) {
        tSafe = Math.min(tSafe, left);
        pos.x += vx * tSafe; pos.y += vy * tSafe; pos.z += vz * tSafe;
        for (const p of this.paddles) {
          p.pos.x += p.vel.x * tSafe; p.pos.y += p.vel.y * tSafe; p.pos.z += p.vel.z * tSafe;
        }
        left -= tSafe;
        continue;
      }

      // Contact.
      if (hd < 0) { pos.x -= hx * hd; pos.y -= hy * hd; pos.z -= hz * hd; }
      const n = this.n; n.x = hx; n.y = hy; n.z = hz;
      const side: Side = pos.z >= 0 ? 1 : -1;
      let ev: HitEvent;
      if (hitPaddle) {
        const p = hitPaddle;
        const sp = -((b.vel.x - p.vel.x) * hx + (b.vel.y - p.vel.y) * hy + (b.vel.z - p.vel.z) * hz);
        if (this.onPaddle) this.onPaddle(p, b, clone(n));
        else resolveContact(b, n, p.vel, RUBBER);
        p.cooldown = 0.25;
        ev = { kind: 'paddle', side: p.side, pos: clone(pos), speed: Math.max(sp, 0), edge: false };
      } else if (floor) {
        // Gravity already acted this step, so a resting ball needs its tiny bounce cut off.
        const s = resolveContact(b, n, this.zero, FLOOR);
        if (s < 0.12) b.vel.y = 0;
        ev = { kind: 'floor', side, pos: clone(pos), speed: s, edge: false };
      } else {
        const bx = hitBox!;
        const cord = bx === NET_BOX && hy > 0.25;
        const s = resolveContact(b, n, this.zero, cord ? NET_CORD : bx.surf);
        if (bx === NET_BOX && !cord) { b.vel.x *= 0.55; b.vel.y *= 0.6; }
        let kind = bx.kind;
        let edge = cord;
        if (bx === TABLE_BOX) {
          if (hy < 0.35) kind = 'tableSide';
          edge = hy < 0.999;
          if (kind === 'table' && s < 0.1) b.vel.y = Math.max(0, b.vel.y);
        }
        ev = { kind, side, pos: clone(pos), speed: s, edge };
      }
      if (ev.speed > 0.05 || ev.kind === 'paddle') events.push(ev);
      vx = b.vel.x; vy = b.vel.y; vz = b.vel.z;
    }
    // Paddles always complete their step, even if the ball ran out of iterations.
    if (left > 1e-9) for (const p of this.paddles) {
      p.pos.x += p.vel.x * left; p.pos.y += p.vel.y * left; p.pos.z += p.vel.z * left;
    }
  }
}

export const overTable = (x: number, z: number): boolean => Math.abs(x) <= HALF_W && Math.abs(z) <= HALF_L;
export { NET_TOP, copy };
