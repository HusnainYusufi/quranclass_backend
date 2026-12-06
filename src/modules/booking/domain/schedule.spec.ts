import { describe, expect, it } from 'vitest';
import { checkWeeklySlots, generateStarts, hasInternalOverlap, holdUntil } from './schedule.js';

const at = (iso: string) => new Date(iso);

describe('booking schedule', () => {
  it('checks weekly patterns', () => {
    const slots = [
      { weekday: 1, startMinute: 1080 },
      { weekday: 3, startMinute: 1080 },
    ];
    expect(checkWeeklySlots(slots, 2, 30)).toBeNull();
    expect(checkWeeklySlots(slots, 3, 30)).toBe('wrong-count');
    expect(checkWeeklySlots([...slots, { weekday: 1, startMinute: 600 }], 3, 30)).toBe(
      'duplicate-day',
    );
    expect(checkWeeklySlots([{ weekday: 1, startMinute: 1420 }], 1, 30)).toBe('crosses-midnight');
  });

  it('generates a period of classes in the zone and skips blocked days', () => {
    const starts = generateStarts({
      slots: [
        { weekday: 1, startMinute: 1080 }, // Monday 18:00 Karachi = 13:00 UTC
        { weekday: 3, startMinute: 1080 },
      ],
      timezone: 'Asia/Karachi',
      fromDate: '2026-12-07',
      count: 4,
      durationMinutes: 30,
      notBefore: at('2026-12-01T00:00:00Z'),
      // Ustad away on Wednesday 9 December.
      blocked: [{ start: at('2026-12-09T00:00:00Z'), end: at('2026-12-10T00:00:00Z') }],
      maxDays: 60,
    });
    expect(starts.map((start) => start.toISOString())).toEqual([
      '2026-12-07T13:00:00.000Z',
      '2026-12-14T13:00:00.000Z',
      '2026-12-16T13:00:00.000Z',
      '2026-12-21T13:00:00.000Z',
    ]);
  });

  it('skips classes before the lead time and stops at the window', () => {
    const starts = generateStarts({
      slots: [{ weekday: 1, startMinute: 1080 }],
      timezone: 'Asia/Karachi',
      fromDate: '2026-12-07',
      count: 10,
      durationMinutes: 30,
      notBefore: at('2026-12-07T14:00:00Z'),
      blocked: [],
      maxDays: 15,
    });
    expect(starts.map((start) => start.toISOString())).toEqual([
      '2026-12-14T13:00:00.000Z',
      '2026-12-21T13:00:00.000Z',
    ]);
  });

  it('finds overlapping single classes', () => {
    expect(hasInternalOverlap([at('2026-12-07T13:00:00Z'), at('2026-12-07T13:20:00Z')], 30)).toBe(
      true,
    );
    expect(hasInternalOverlap([at('2026-12-07T13:00:00Z'), at('2026-12-07T13:30:00Z')], 30)).toBe(
      false,
    );
  });

  it('ends the payment hold an hour before the first class', () => {
    const now = at('2026-12-07T10:00:00Z');
    expect(holdUntil(now, 48, at('2026-12-20T10:00:00Z'))?.toISOString()).toBe(
      '2026-12-09T10:00:00.000Z',
    );
    expect(holdUntil(now, 48, at('2026-12-07T20:00:00Z'))?.toISOString()).toBe(
      '2026-12-07T19:00:00.000Z',
    );
    expect(holdUntil(now, 48, at('2026-12-07T10:30:00Z'))).toBeNull();
  });
});
