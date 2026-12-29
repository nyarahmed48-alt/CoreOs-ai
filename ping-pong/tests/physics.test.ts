import { describe, expect, it } from 'vitest';
import { BALL_R, DT, HALF_L, HALF_W, NET_TOP, TABLE_H, type Side } from '../src/physics/constants';
import { cloneBall, flightStep, makeBall, type Ball } from '../src/physics/ball';
import { RUBBER, resolveContact } from '../src/physics/contact';
import { World, makePaddle, type HitEvent } from '../src/physics/world';
import { solveLaunch, solveServe, checkServe } from '../src/physics/aim';
import { spinVector, stroke, topspinOf } from '../src/physics/stroke';
import { v3, isFiniteV, norm, len } from '../src/physics/vec';

const run = (b: Ball, t: number, w = new World()) => {
  const ev: HitEvent[] = [];
  for (let i = 0; i < t / DT; i++) w.step(b, DT, ev);
  return ev;
};

describe('table bounce', () => {
  it('rebounds 24-26 cm from a 30 cm drop', () => {
    const b = makeBall(v3(0.3, TABLE_H + BALL_R + 0.3, 0.7));
    const w = new World(); const ev: HitEvent[] = [];
    let peak = 0;
    for (let i = 0; i < 480 && ev.length < 2; i++) { w.step(b, DT, ev); if (ev.length === 1) peak = Math.max(peak, b.pos.y); }
    const h = peak - TABLE_H - BALL_R;
    console.log('30 cm drop rebounds to', (h * 100).toFixed(1), 'cm');
    expect(h).toBeGreaterThan(0.24); expect(h).toBeLessThan(0.26);
  });
  const bounce = (top: number) => {
    const b = makeBall(v3(0, TABLE_H + BALL_R + 0.001, -0.5), v3(0, -2.5, -5), spinVector(1, top, 0));
    run(b, 0.01); return b;
  };
  it('topspin kicks forward and backspin slows', () => {
    const t = -bounce(400).vel.z, f = -bounce(0).vel.z, k = -bounce(-300).vel.z;
    expect(t).toBeGreaterThan(5); expect(t).toBeGreaterThan(f + 0.8); expect(k).toBeLessThan(f);
  });
});

describe('spin in flight (Magnus)', () => {
  const fly = (top: number, side: number) => {
    const b = makeBall(v3(0, 1, 1.4), v3(0, 1.5, -9), spinVector(1, top, side));
    for (let i = 0; i < 0.25 / DT; i++) flightStep(b, DT);
    return b.pos;
  };
  it('topspin dips, backspin floats', () => {
    expect(fly(400, 0).y).toBeLessThan(fly(0, 0).y - 0.08);
    expect(fly(-400, 0).y).toBeGreaterThan(fly(0, 0).y + 0.08);
  });
  it('sidespin curves, opposite ways for opposite spin', () => {
    expect(fly(0, 350).x).toBeLessThan(-0.07); expect(fly(0, -350).x).toBeGreaterThan(0.07);
  });
});

describe('paddle contact', () => {
  const hit = (vx: number, vy: number) => {
    const b = makeBall(v3(), v3(0, 0, 6)); resolveContact(b, v3(0, 0, -1), v3(vx, vy, -4), RUBBER); return b;
  };
  it('brushing up makes topspin, down makes backspin, sideways makes sidespin', () => {
    expect(topspinOf(hit(0, 5))).toBeGreaterThan(100);
    expect(topspinOf(hit(0, -5))).toBeLessThan(-100);
    expect(hit(5, 0).spin.y).toBeGreaterThan(100); expect(hit(-5, 0).spin.y).toBeLessThan(-100);
  });
  it('faster paddle gives faster ball', () => {
    const at = (s: number) => { const b = makeBall(v3(), v3(0, 0, 6)); resolveContact(b, v3(0, 0, -1), v3(0, 0, -s), RUBBER); return -b.vel.z; };
    expect(at(8)).toBeGreaterThan(at(2) + 8);
  });
});

describe('fast-ball collisions (no tunnelling)', () => {
  it('table stops balls at up to 150 m/s', () => {
    for (let s = 5; s <= 150; s += 5) for (let k = 0; k < 7; k++) {
      const b = makeBall(v3(0.2, TABLE_H + 0.4 + k * 0.013, 0.6), v3(0, -s, 0.3));
      const ev = run(b, Math.min(0.1, 0.6 / s + 0.01));
      expect(ev[0]?.kind).toBe('table'); expect(b.pos.y).toBeGreaterThan(TABLE_H + BALL_R - 0.001);
    }
  });
  it('net stops balls at up to 150 m/s from both sides', () => {
    for (const d of [1, -1]) for (let s = 5; s <= 150; s += 5) for (let k = 0; k < 7; k++) {
      const b = makeBall(v3(0.1 * k, 0.84, d * (0.3 + k * 0.017)), v3(0, 0, -d * s));
      const ev = run(b, 0.5 / s + 0.01);
      expect(ev[0]?.kind).toBe('net'); expect(b.pos.z * d).toBeGreaterThan(0);
    }
  });
  it('a swinging paddle never lets the ball through', () => {
    for (let s = 5; s <= 60; s += 5) for (let ps = -10; ps <= 20; ps += 5) for (let k = 0; k < 6; k++) {
      if (s + ps <= 0) continue;
      const w = new World(); const p = makePaddle(1);
      p.pos = v3(0.02 * k - 0.05, 1.1, 1.9); p.vel = v3(0, 1, -ps); p.normal = norm(v3(0.1 * k, 0.3, -1)); w.paddles.push(p);
      const b = makeBall(v3(0, 1.13, 1.5 + k * 0.011), v3(0, 0, s)); const ev: HitEvent[] = [];
      for (let i = 0; i < 60 && !ev.length; i++) w.step(b, DT, ev);
      if (s + ps > 5) expect(ev[0]?.kind, `s=${s} ps=${ps} k=${k}`).toBe('paddle');
    }
  });
  it('random fuzz: the ball never ends inside anything and stays finite', () => {
    let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let n = 0; n < 1500; n++) {
      const b = makeBall(v3((r() - 0.5) * 2, 0.95 + r(), (r() - 0.5) * 3), v3((r() - 0.5) * 30, (r() - 0.7) * 30, (r() - 0.5) * 60), v3((r() - 0.5) * 900, (r() - 0.5) * 900, (r() - 0.5) * 900));
      const w = new World(); const ev: HitEvent[] = [];
      for (let i = 0; i < 500; i++) {
        const above = b.pos.y > TABLE_H; const x0 = b.pos.x, z0 = b.pos.z;
        w.step(b, DT, ev);
        if (!isFiniteV(b.pos) || !isFiniteV(b.spin)) throw new Error('NaN');
        if (b.pos.y < BALL_R - 0.002) throw new Error('through floor');
        const inX = Math.abs(b.pos.x) < HALF_W, inZ = Math.abs(b.pos.z) < HALF_L;
        if (inX && inZ && b.pos.y > TABLE_H - 0.02 && b.pos.y < TABLE_H + BALL_R - 0.002) throw new Error('inside table');
        if (above && b.pos.y < TABLE_H - 0.02 && inX && inZ && Math.abs(x0) < HALF_W && Math.abs(z0) < HALF_L) throw new Error('through table');
      }
    }
  });
  it('a ball rolled at an edge can clip it, and side hits are told apart', () => {
    const edge = run(makeBall(v3(0, TABLE_H + 0.2, -HALF_L - 0.008), v3(0, -3, 0)), 0.1);
    expect(edge[0]).toMatchObject({ kind: 'table', edge: true, side: -1 });
    const side = run(makeBall(v3(0, TABLE_H - 0.012, -HALF_L - 0.2), v3(0, 0.5, 4)), 0.1);
    expect(side[0].kind).toBe('tableSide');
  });
  it('net cord can roll a ball over', () => {
    const ev = run(makeBall(v3(0, NET_TOP + 0.012, 0.3), v3(0, 0.35, -6)), 1);
    expect(ev[0]).toMatchObject({ kind: 'net', edge: true });
    expect(ev.some((e) => e.kind === 'table' && e.side === -1)).toBe(true);
  });
});

describe('aim solver', () => {
  it('lands where asked from anywhere, for both ends and every spin', () => {
    let worst = 0;
    for (const side of [1, -1] as Side[]) for (const top of [-300, 0, 420]) for (const ss of [-250, 0, 250])
      for (const h of [0.8, 1.0, 1.3]) for (const sp of [5, 9, 16]) for (const x of [-0.7, 0.5]) {
        const from = v3(x, h, side * 1.6); const spin = spinVector(side, top, ss);
        const { v } = solveLaunch({ from, spin, tx: -x * 0.6, tz: -side * 0.95, speed: sp, side });
        const ev: HitEvent[] = []; const b = makeBall(from, v, spin); const w = new World();
        for (let i = 0; i < 800 && !ev.length; i++) w.step(b, DT, ev);
        expect(ev[0]).toMatchObject({ kind: 'table', side: -side });
        worst = Math.max(worst, Math.hypot(ev[0].pos.x + x * 0.6, ev[0].pos.z + side * 0.95));
      }
    console.log('worst aim error', (worst * 100).toFixed(1), 'cm'); expect(worst).toBeLessThan(0.08);
  });
  it('serves are legal for every spin and end', () => {
    for (const side of [1, -1] as Side[]) for (const top of [-250, 0, 250]) for (const ss of [-250, 0, 250]) for (const x of [-0.6, 0, 0.6]) for (const y of [0.9, 1.0, 1.15]) {
      const p = v3(x, y, side * 1.55), w = spinVector(side, top, ss);
      expect(checkServe(p, solveServe(p, w, -x * 0.5, -side * 0.9, 6, side), w, side).good, `${side} ${top} ${ss} ${x} ${y}`).toBe(true);
    }
  });
  it('assist removes the effect of a wild swing', () => {
    const land = (assist: number) => {
      const ball = makeBall(v3(0, 1, 1.6), v3(0, 0.5, 5), v3(150, 0, 0));
      const r = stroke(ball, 1, { tx: 0, tz: -0.9, speed: 7, top: 200, sideSpin: 0, clearance: 0.05, swing: v3(1, 5, 0), assist, serve: false });
      return len(v3(r.vel.x - r.ideal.x, r.vel.y - r.ideal.y, r.vel.z - r.ideal.z));
    };
    expect(land(1)).toBeLessThan(1e-9); expect(land(0.6)).toBeGreaterThan(0.3); expect(land(0.2)).toBeGreaterThan(land(0.6));
  });
  it('cloneBall is deep', () => { const a = makeBall(); const b = cloneBall(a); b.pos.x = 1; expect(a.pos.x).toBe(0); });
});
