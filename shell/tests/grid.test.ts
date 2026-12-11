import { describe, expect, it } from 'vitest';
import { Color, Grid, hasRtl, rowRuns } from '../src/term/grid';

describe('Grid', () => {
  it('is 80x25 and starts blank white-on-black', () => {
    const g = new Grid();
    expect(g.cols).toBe(80);
    expect(g.rows).toBe(25);
    expect(g.cellAt(0, 0)).toEqual({ ch: ' ', fg: Color.White, bg: Color.Black, seg: 0 });
  });

  it('writes one character per cell and clips at the right edge', () => {
    const g = new Grid(10, 2);
    expect(g.write(7, 0, 'Hello')).toBe(3);
    expect(g.rowText(0)).toBe('       Hel');
  });

  it('ignores writes outside the grid', () => {
    const g = new Grid(10, 2);
    expect(g.write(0, 5, 'x')).toBe(0);
    expect(g.write(-2, 0, 'abcd')).toBe(2);
    expect(g.rowText(0)).toBe('cd        ');
  });

  it('centres and right-aligns', () => {
    const g = new Grid(10, 2);
    g.writeCenter(0, 'abcd');
    g.writeRight(9, 1, 'xy');
    expect(g.rowText(0)).toBe('   abcd   ');
    expect(g.rowText(1)).toBe('        xy');
  });

  it('marks Arabic-script writes as one RTL segment', () => {
    const g = new Grid(20, 1);
    g.write(0, 0, 'OK ');
    g.write(3, 0, 'فرۆشتن');
    g.write(9, 0, 'بيع');
    expect(g.cellAt(0, 0).seg).toBe(0);
    const a = g.cellAt(3, 0).seg;
    const b = g.cellAt(9, 0).seg;
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(0);
    expect(a).not.toBe(b);
  });

  it('detects Arabic and Sorani letters', () => {
    expect(hasRtl('SELL')).toBe(false);
    expect(hasRtl('بيع')).toBe(true);
    expect(hasRtl('ڕێکخستن')).toBe(true);
  });
});

describe('rowRuns', () => {
  it('groups cells that share colours and segment', () => {
    const g = new Grid(12, 1);
    g.fill(2, 0, 6, 1, Color.Blue);
    g.write(3, 0, 'Cash', Color.White, Color.Blue);
    const runs = rowRuns(g, 0);
    expect(runs.map((r) => [r.x, r.len, r.bg])).toEqual([
      [0, 2, Color.Black],
      [2, 6, Color.Blue],
      [8, 4, Color.Black],
    ]);
    expect(runs[1].text).toBe(' Cash ');
    expect(runs.reduce((n, r) => n + r.len, 0)).toBe(12);
  });

  it('keeps an Arabic word as a single RTL run in logical order', () => {
    const g = new Grid(10, 1);
    g.write(2, 0, 'بيع');
    const rtl = rowRuns(g, 0).filter((r) => r.rtl);
    expect(rtl).toHaveLength(1);
    expect(rtl[0].text).toBe('بيع');
  });
});
