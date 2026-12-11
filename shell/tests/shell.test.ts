import { describe, expect, it } from 'vitest';
import { formatStop, STOPS } from '../src/shell/stop';
import { digitValue, keyFromEvent } from '../src/shell/app';
import { pickScale } from '../src/term/render';
import { logoLines } from '../src/shell/screens/boot';
import { STRINGS } from '../src/i18n/strings';

describe('STOP format', () => {
  it('matches the spec exactly', () => {
    expect(formatStop(STOPS.PRINTER_NOT_FOUND)).toBe(
      'STOP: CORE-0x0021 (PRINTER NOT FOUND) — Layer 1: HARDWARE',
    );
  });
  it('has a hint in every language for every code', () => {
    for (const s of Object.values(STOPS)) {
      for (const lang of ['en', 'ar', 'ku'] as const) expect(s.hint[lang].length).toBeGreaterThan(0);
      expect(formatStop(s).length).toBeLessThanOrEqual(76);
    }
  });
});

describe('keys', () => {
  it('reads Latin, Arabic-Indic and Persian digits', () => {
    expect(digitValue('3')).toBe(3);
    expect(digitValue('٣')).toBe(3);
    expect(digitValue('۳')).toBe(3);
    expect(digitValue('x')).toBe(-1);
  });
  it('maps keyboard events', () => {
    const ev = (key: string) => ({ key, ctrlKey: false, metaKey: false, altKey: false }) as KeyboardEvent;
    expect(keyFromEvent(ev('ArrowDown'))).toEqual({ kind: 'down' });
    expect(keyFromEvent(ev('Escape'))).toEqual({ kind: 'back' });
    expect(keyFromEvent(ev('5'))).toEqual({ kind: 'digit', n: 5 });
    expect(keyFromEvent(ev('0'))).toEqual({ kind: 'char', ch: '0' });
    expect(keyFromEvent(ev('F2'))).toEqual({ kind: 'fn', n: 2 });
    expect(keyFromEvent(ev('Shift'))).toBeNull();
  });
});

describe('integer scaling', () => {
  it('uses the largest whole multiple that fits', () => {
    expect(pickScale(1920, 1080, 80, 25)).toBe(2); // 1280x800 fits, 1920x1200 does not
    expect(pickScale(1366, 768, 80, 25)).toBe(1);
    expect(pickScale(2560, 1440, 80, 25)).toBe(3);
  });
  it('counts device pixels on high-DPI screens', () => {
    // 1280x800 CSS px at 2x DPR = 2560x1600 device px: 4 device px per font px.
    expect(pickScale(1280, 800, 80, 25, 2)).toBe(2);
    expect(pickScale(1000, 700, 80, 25, 2)).toBe(1.5);
  });
  it('falls back to a fractional fit on small phones', () => {
    expect(pickScale(320, 200, 80, 25)).toBe(0.5);
  });
});

describe('boot logo and strings', () => {
  it('logo rows are equal width and fit in 80 columns', () => {
    const rows = logoLines();
    expect(rows).toHaveLength(5);
    expect(new Set(rows.map((r) => r.length)).size).toBe(1);
    expect(rows[0].length).toBeLessThanOrEqual(80);
  });
  it('every language has the same menu shape', () => {
    for (const s of Object.values(STRINGS)) {
      expect(s.items).toHaveLength(6);
      expect(s.hints).toHaveLength(6);
      expect(s.bootLines).toHaveLength(4);
    }
  });
});
