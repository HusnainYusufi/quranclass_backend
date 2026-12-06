import { describe, expect, it } from 'vitest';
import { InvalidInputError } from '../../../common/errors/domain-error.js';
import {
  addDays,
  firstOfMonth,
  localDate,
  monthsIn,
  rangeDays,
  rateBp,
  resolveRange,
} from './report-range.js';

const last30 = { defaultFrom: (to: string) => addDays(to, -29), maxDays: 366 };

describe('localDate', () => {
  it('reads the calendar date in the given zone', () => {
    const instant = new Date('2026-03-31T20:30:00Z');
    expect(localDate(instant, 'Asia/Karachi')).toBe('2026-04-01');
    expect(localDate(instant, 'UTC')).toBe('2026-03-31');
  });
});

describe('date arithmetic', () => {
  it('adds days across month and leap boundaries', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('counts inclusive days', () => {
    expect(rangeDays({ from: '2026-01-01', to: '2026-01-01' })).toBe(1);
    expect(rangeDays({ from: '2026-01-01', to: '2026-12-31' })).toBe(365);
  });

  it('finds the first of a month, counting back across years', () => {
    expect(firstOfMonth('2026-03-17')).toBe('2026-03-01');
    expect(firstOfMonth('2026-03-17', 11)).toBe('2025-04-01');
  });

  it('lists every month a range touches', () => {
    expect(monthsIn({ from: '2025-11-30', to: '2026-02-01' })).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
    expect(monthsIn({ from: '2026-01-31', to: '2026-01-31' })).toEqual(['2026-01']);
  });
});

describe('resolveRange', () => {
  it('defaults to the last 30 days ending today', () => {
    expect(resolveRange({}, '2026-12-06', last30)).toEqual({
      from: '2026-11-07',
      to: '2026-12-06',
    });
  });

  it('keeps explicit bounds', () => {
    expect(resolveRange({ from: '2026-01-01', to: '2026-01-31' }, '2026-12-06', last30)).toEqual({
      from: '2026-01-01',
      to: '2026-01-31',
    });
  });

  it('refuses a backwards range', () => {
    expect(() =>
      resolveRange({ from: '2026-02-01', to: '2026-01-01' }, '2026-12-06', last30),
    ).toThrow(InvalidInputError);
  });

  it('refuses a range longer than the maximum', () => {
    expect(() =>
      resolveRange({ from: '2024-01-01', to: '2026-01-01' }, '2026-12-06', last30),
    ).toThrow(/at most 366 days/);
  });
});

describe('rateBp', () => {
  it('returns basis points, rounded', () => {
    expect(rateBp(1, 3)).toBe(3333);
    expect(rateBp(5, 5)).toBe(10_000);
  });

  it('is null when there is nothing to divide by', () => {
    expect(rateBp(0, 0)).toBeNull();
  });
});
