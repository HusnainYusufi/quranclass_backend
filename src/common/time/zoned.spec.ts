import { describe, expect, it } from 'vitest';
import { addDays, isoWeekday, utcToZoned, zonedToUtc } from './zoned.js';

describe('zoned time', () => {
  it('converts Karachi wall time to UTC (+05:00, no DST)', () => {
    expect(zonedToUtc('2026-12-07', 18 * 60, 'Asia/Karachi').toISOString()).toBe(
      '2026-12-07T13:00:00.000Z',
    );
  });

  it('keeps the wall-clock time across a DST change', () => {
    // London: GMT in March before the 29th, BST after.
    expect(zonedToUtc('2027-03-27', 17 * 60, 'Europe/London').toISOString()).toBe(
      '2027-03-27T17:00:00.000Z',
    );
    expect(zonedToUtc('2027-03-29', 17 * 60, 'Europe/London').toISOString()).toBe(
      '2027-03-29T16:00:00.000Z',
    );
  });

  it('reads local parts back', () => {
    expect(utcToZoned(new Date('2026-12-07T19:30:00Z'), 'Asia/Karachi')).toEqual({
      date: '2026-12-08',
      weekday: 2,
      minuteOfDay: 30,
    });
  });

  it('computes ISO weekdays and date arithmetic', () => {
    expect(isoWeekday('2026-12-06')).toBe(7);
    expect(isoWeekday('2026-12-07')).toBe(1);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});
