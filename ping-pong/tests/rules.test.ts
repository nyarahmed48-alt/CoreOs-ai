import { describe, expect, it } from 'vitest';
import type { Side } from '../src/physics/constants';
import type { HitEvent, HitKind } from '../src/physics/world';
import { Referee } from '../src/rules/referee';
import { Score } from '../src/rules/score';

const ev = (kind: HitKind, side: Side = 1, z = side * 0.8, edge = false): HitEvent => ({ kind, side, pos: { x: 0, y: 0.78, z }, speed: 2, edge });
const T = (s: Side) => ev('table', s);
const P = (s: Side) => ev('paddle', s, s * 1.6);
const play = (server: Side, ...es: HitEvent[]) => { const r = new Referee(); r.startServe(server); for (const e of es) r.handle(e); return r; };
const score = (p: number, o: number, first: Side = 1) => { const s = new Score(first); s.player = p; s.opponent = o; return s; };

describe('scoring', () => {
  it('game to 11, win by 2', () => {
    expect(score(10, 9).winner).toBeNull(); expect(score(11, 9).winner).toBe(1);
    expect(score(11, 10).winner).toBeNull(); expect(score(12, 10).winner).toBe(1);
    expect(score(10, 12).winner).toBe(-1); expect(score(17, 16).winner).toBeNull(); expect(score(17, 19).winner).toBe(-1);
  });
  it('serve changes every 2 points', () => {
    const s = new Score(1); const seen: Side[] = [];
    for (let i = 0; i < 8; i++) { seen.push(s.server); s.add(i % 2 ? 1 : -1); }
    expect(seen).toEqual([1, 1, -1, -1, 1, 1, -1, -1]);
  });
  it('serve changes every point from 10-10', () => {
    expect([score(10, 10), score(11, 10), score(11, 11), score(11, 12), score(12, 12)].map((s) => s.server)).toEqual([1, -1, 1, -1, 1]);
    expect(score(10, 9).server).toBe(-1); expect(score(10, 10, -1).server).toBe(-1);
  });
  it('adds no points after the game is won, and knows game point', () => {
    const s = score(11, 3); s.add(-1); expect(s.opponent).toBe(3);
    expect(score(10, 5).gamePoint).toBe(1); expect(score(10, 10).gamePoint).toBeNull(); expect(score(11, 12).gamePoint).toBe(-1);
  });
});

for (const s of [1, -1] as Side[]) describe(`referee, server ${s}`, () => {
  const r = -s as Side;
  const won = (w: Side, reason: string) => ({ type: 'point', winner: w, reason });
  it('good serve then a rally', () => { const g = play(s, T(s), T(r), P(r), T(s), P(s)); expect(g.verdict).toBeNull(); expect(g.hits).toBe(3); });
  it('serve must bounce on own side first', () => expect(play(s, T(r)).verdict).toEqual(won(r, 'serviceFault')));
  it('serve bouncing twice on own side', () => expect(play(s, T(s), T(s)).verdict).toEqual(won(r, 'serviceFault')));
  it('serve off the table', () => expect(play(s, T(s), ev('floor', r)).verdict).toEqual(won(r, 'serviceFault')));
  it('serve into the net', () => expect(play(s, T(s), ev('net'), T(s)).verdict).toEqual(won(r, 'serviceFault')));
  it('net serve that is otherwise good is a let', () => expect(play(s, T(s), ev('net'), T(r)).verdict).toEqual({ type: 'let' }));
  it('net serve that goes off is a fault', () => expect(play(s, T(s), ev('net'), ev('floor', r)).verdict).toEqual(won(r, 'serviceFault')));
  it('ace', () => expect(play(s, T(s), T(r), ev('floor', r)).verdict).toEqual(won(s, 'missed')));
  it('double bounce', () => expect(play(s, T(s), T(r), T(r)).verdict).toEqual(won(s, 'doubleBounce')));
  it('net cord in a rally plays on', () => expect(play(s, T(s), T(r), P(r), ev('net'), T(s)).verdict).toBeNull());
  it('return into the net', () => expect(play(s, T(s), T(r), P(r), ev('net'), T(r)).verdict).toEqual(won(s, 'net')));
  it('return onto own side', () => expect(play(s, T(s), T(r), P(r), T(r)).verdict).toEqual(won(s, 'ownSide')));
  it('return long', () => expect(play(s, T(s), T(r), P(r), ev('floor', s)).verdict).toEqual(won(s, 'out')));
  it('edge ball counts as in', () => expect(play(s, T(s), T(r), P(r), ev('table', s, s * 1.38, true), ev('floor', s)).verdict).toEqual(won(r, 'missed')));
  it('side of the table is out', () => expect(play(s, T(s), T(r), P(r), ev('tableSide', s)).verdict).toEqual(won(s, 'out')));
  it('volley over the table loses the point', () => expect(play(s, T(s), T(r), P(r), ev('paddle', s, s * 1.0)).verdict).toEqual(won(r, 'volley')));
  it('ball caught behind the line without a bounce was out', () => expect(play(s, T(s), T(r), P(r), P(s)).verdict).toEqual(won(s, 'out')));
  it('double hit', () => expect(play(s, T(s), T(r), P(r), P(r)).verdict).toEqual(won(s, 'doubleHit')));
  it('ball that spins back over the net wins the point', () => expect(play(s, T(s), T(r), P(r), T(s), T(r)).verdict).toEqual(won(r, 'missed')));
  it('hitting the net post still plays on', () => expect(play(s, T(s), T(r), P(r), { ...ev('frame'), pos: { x: 0.92, y: 0.85, z: 0 } }, T(s)).verdict).toBeNull());
  it('only one verdict per rally', () => { const g = play(s, T(r)); expect(g.handle(ev('floor'))).toBeNull(); });
});
