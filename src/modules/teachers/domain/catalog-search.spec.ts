import { describe, expect, it } from 'vitest';
import {
  type CatalogCandidate,
  matchesSchedule,
  meetsMinRating,
  pageAfter,
  sortCandidates,
  type WeeklyWindow,
} from './catalog-search.js';

const KARACHI = 'Asia/Karachi';
const LONDON = 'Europe/London';
/** Monday 7 December 2026, 09:00 in Karachi. */
const NOW = new Date('2026-12-07T04:00:00Z');

const window = (weekday: number, from: string, to: string, timezone = KARACHI): WeeklyWindow => {
  const minute = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number) as [number, number];
    return h * 60 + m;
  };
  return { weekday, startMinute: minute(from), endMinute: minute(to), timezone };
};

function candidate(overrides: Partial<CatalogCandidate> & { id: string }): CatalogCandidate {
  return {
    rank: 'CERTIFIED',
    ratingSum: 0,
    ratingCount: 0,
    completedClasses: 0,
    yearsExperience: 0,
    hourlyRateMinor: null,
    monthlyRateMinor: null,
    publishedAt: null,
    approvedAt: null,
    ...overrides,
  };
}

describe('meetsMinRating', () => {
  it('needs at least one rating', () => {
    expect(meetsMinRating({ ratingSum: 0, ratingCount: 0 }, 1)).toBe(false);
  });

  it('compares the average without rounding up', () => {
    expect(meetsMinRating({ ratingSum: 9, ratingCount: 2 }, 4.5)).toBe(true);
    expect(meetsMinRating({ ratingSum: 13, ratingCount: 3 }, 4.5)).toBe(false);
  });
});

describe('matchesSchedule', () => {
  const any = { weekdays: [], parts: [], timeZone: KARACHI };

  it('matches everyone when no day or time is asked for', () => {
    expect(matchesSchedule([], any, NOW)).toBe(true);
  });

  it('matches a day with a window long enough for a class', () => {
    const windows = [window(3, '16:00', '18:00')];
    expect(matchesSchedule(windows, { ...any, weekdays: [3] }, NOW)).toBe(true);
    expect(matchesSchedule(windows, { ...any, weekdays: [4] }, NOW)).toBe(false);
  });

  it('reads the part of the day in the searcher zone', () => {
    // 18:00–20:00 in Karachi is 13:00–15:00 in London: evening there, afternoon here.
    const windows = [window(2, '18:00', '20:00')];
    expect(matchesSchedule(windows, { ...any, parts: ['EVENING'] }, NOW)).toBe(true);
    expect(
      matchesSchedule(windows, { weekdays: [], parts: ['EVENING'], timeZone: LONDON }, NOW),
    ).toBe(false);
    expect(
      matchesSchedule(windows, { weekdays: [], parts: ['AFTERNOON'], timeZone: LONDON }, NOW),
    ).toBe(true);
  });

  it('needs at least 30 minutes inside the wanted part', () => {
    // Window ends 20 minutes into the evening.
    const windows = [window(1, '15:00', '17:20')];
    expect(matchesSchedule(windows, { ...any, parts: ['EVENING'] }, NOW)).toBe(false);
    expect(matchesSchedule(windows, { ...any, parts: ['AFTERNOON'] }, NOW)).toBe(true);
  });

  it('counts a night window past midnight to the day it starts', () => {
    const windows = [window(5, '23:00', '23:59')];
    expect(matchesSchedule(windows, { ...any, weekdays: [5], parts: ['NIGHT'] }, NOW)).toBe(true);
    expect(matchesSchedule(windows, { ...any, weekdays: [6], parts: ['NIGHT'] }, NOW)).toBe(false);
  });

  it('turns weekdays across zones', () => {
    // Monday 02:00 in Karachi is Sunday 21:00 in London.
    const windows = [window(1, '02:00', '03:00')];
    expect(matchesSchedule(windows, { weekdays: [7], parts: [], timeZone: LONDON }, NOW)).toBe(
      true,
    );
    expect(matchesSchedule(windows, { weekdays: [1], parts: [], timeZone: LONDON }, NOW)).toBe(
      false,
    );
  });

  it('does not match an Ustad without windows', () => {
    expect(matchesSchedule([], { ...any, weekdays: [1] }, NOW)).toBe(false);
  });
});

describe('sortCandidates', () => {
  const a = candidate({ id: 'a', ratingSum: 25, ratingCount: 5, hourlyRateMinor: 80_000 });
  const b = candidate({ id: 'b', rank: 'EXPERT', hourlyRateMinor: 50_000, yearsExperience: 12 });
  const c = candidate({ id: 'c', ratingSum: 3, ratingCount: 1, hourlyRateMinor: null });

  it('ranks proven ratings above the prior, and the prior above a single low rating', () => {
    expect(sortCandidates([c, b, a], 'recommended').map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('puts missing prices last in both directions', () => {
    expect(sortCandidates([c, a, b], 'price-asc').map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(sortCandidates([c, b, a], 'price-desc').map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('puts unrated Ustads last when sorting by rating', () => {
    expect(sortCandidates([b, c, a], 'rating').map((x) => x.id)).toEqual(['a', 'c', 'b']);
  });

  it('breaks ties by id', () => {
    const x = candidate({ id: 'x' });
    const y = candidate({ id: 'y' });
    expect(sortCandidates([y, x], 'experience').map((v) => v.id)).toEqual(['x', 'y']);
  });
});

describe('pageAfter', () => {
  const list = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }));

  it('pages after the cursor', () => {
    expect(pageAfter(list, undefined, 2)).toEqual({
      items: [{ id: 'a' }, { id: 'b' }],
      nextCursor: 'b',
    });
    expect(pageAfter(list, 'b', 2)).toEqual({ items: [{ id: 'c' }, { id: 'd' }], nextCursor: 'd' });
    expect(pageAfter(list, 'd', 2)).toEqual({ items: [{ id: 'e' }], nextCursor: null });
  });

  it('restarts when the cursor left the results', () => {
    expect(pageAfter(list, 'zz', 2).items[0]).toEqual({ id: 'a' });
  });
});
