import { describe, expect, it } from 'vitest';
import { holidayInterval } from './availability.js';
import { timeOffProblem } from './time-off.js';

describe('timeOffProblem', () => {
  const today = '2026-12-07';

  it('accepts time off that ends today or later', () => {
    expect(timeOffProblem({ startsOn: '2026-12-01', endsOn: today, today })).toBeNull();
    expect(timeOffProblem({ startsOn: '2026-12-20', endsOn: '2027-01-03', today })).toBeNull();
  });

  it('rejects time off that is already over', () => {
    expect(timeOffProblem({ startsOn: '2026-12-01', endsOn: '2026-12-06', today })).toBe(
      'time-off-in-past',
    );
  });

  it('rejects time off more than a year ahead', () => {
    expect(timeOffProblem({ startsOn: '2027-12-07', endsOn: '2027-12-08', today })).toBeNull();
    expect(timeOffProblem({ startsOn: '2027-12-08', endsOn: '2027-12-09', today })).toBe(
      'time-off-too-far',
    );
  });

  it('caps one entry at 120 days, both dates included', () => {
    expect(timeOffProblem({ startsOn: '2027-01-01', endsOn: '2027-04-30', today })).toBeNull();
    expect(timeOffProblem({ startsOn: '2027-01-01', endsOn: '2027-05-01', today })).toBe(
      'time-off-too-long',
    );
  });
});

describe('learner time off as an interval', () => {
  it('covers whole local days in Asia/Karachi (UTC+5, no DST)', () => {
    const range = holidayInterval('2026-12-24', '2026-12-26', 'Asia/Karachi');
    expect(range.start.toISOString()).toBe('2026-12-23T19:00:00.000Z');
    expect(range.end.toISOString()).toBe('2026-12-26T19:00:00.000Z');
  });

  it('follows the clock change in Europe/London', () => {
    // Clocks go forward on 28 March 2027: the last day ends at 23:00 UTC.
    const range = holidayInterval('2027-03-27', '2027-03-28', 'Europe/London');
    expect(range.start.toISOString()).toBe('2027-03-27T00:00:00.000Z');
    expect(range.end.toISOString()).toBe('2027-03-28T23:00:00.000Z');
    expect(range.end.getTime() - range.start.getTime()).toBe(47 * 3_600_000);
  });
});
