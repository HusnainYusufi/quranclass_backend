import { describe, expect, it } from 'vitest';
import { isoWeek, nextSettlementCycleStart, settlementCycleKey } from './settlement-cycle.js';

describe('settlement cycles', () => {
  it('names ISO weeks, including year boundaries', () => {
    expect(isoWeek(2026, 12, 7)).toEqual({ year: 2026, week: 50 });
    expect(isoWeek(2027, 1, 1)).toEqual({ year: 2026, week: 53 });
    expect(isoWeek(2024, 12, 30)).toEqual({ year: 2025, week: 1 });
  });

  it('keys an instant by the platform-local date', () => {
    // 2026-12-06 20:00 UTC is Monday 2026-12-07 01:00 in Karachi (UTC+5).
    const instant = new Date('2026-12-06T20:00:00Z');
    expect(settlementCycleKey(instant, 'WEEKLY')).toBe('2026-W50');
    expect(settlementCycleKey(new Date('2026-12-06T18:00:00Z'), 'WEEKLY')).toBe('2026-W49');
    expect(settlementCycleKey(new Date('2026-11-30T19:30:00Z'), 'MONTHLY')).toBe('2026-12');
    expect(settlementCycleKey(new Date('2026-11-30T18:30:00Z'), 'MONTHLY')).toBe('2026-11');
  });

  it('finds the next local midnight that starts a cycle', () => {
    // Wednesday 2026-12-09 10:00 Karachi → Monday 2026-12-14 00:00 Karachi = 2026-12-13 19:00 UTC.
    const wednesday = new Date('2026-12-09T05:00:00Z');
    expect(nextSettlementCycleStart(wednesday, 'WEEKLY').toISOString()).toBe(
      '2026-12-13T19:00:00.000Z',
    );
    // A Monday morning still waits for the following Monday.
    const monday = new Date('2026-12-07T04:00:00Z');
    expect(nextSettlementCycleStart(monday, 'WEEKLY').toISOString()).toBe(
      '2026-12-13T19:00:00.000Z',
    );
    expect(nextSettlementCycleStart(wednesday, 'MONTHLY').toISOString()).toBe(
      '2026-12-31T19:00:00.000Z',
    );
  });
});
