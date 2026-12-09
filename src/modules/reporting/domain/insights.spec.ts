import { describe, expect, it } from 'vitest';
import {
  availableMinutes,
  retentionMonth,
  utilizationBp,
  weekdayCounts,
  withinTarget,
} from './insights.js';

describe('weekdayCounts', () => {
  it('counts ISO weekdays in an inclusive range', () => {
    // 2026-12-07 is a Monday; two full weeks.
    const counts = weekdayCounts({ from: '2026-12-07', to: '2026-12-20' });
    expect(Object.values(counts).every((n) => n === 2)).toBe(true);
    expect(weekdayCounts({ from: '2026-12-13', to: '2026-12-13' })[7]).toBe(1);
  });
});

describe('availableMinutes and utilizationBp', () => {
  it('multiplies each weekly window by its weekday count', () => {
    const minutes = availableMinutes(
      [
        { weekday: 1, startMinute: 600, endMinute: 720 },
        { weekday: 3, startMinute: 600, endMinute: 660 },
      ],
      { from: '2026-12-07', to: '2026-12-20' },
    );
    expect(minutes).toBe(2 * 120 + 2 * 60);
    expect(utilizationBp(180, minutes)).toBe(5000);
    expect(utilizationBp(10, 0)).toBeNull();
    expect(utilizationBp(500, 100)).toBe(10_000);
  });
});

describe('retentionMonth', () => {
  it('derives churn and the retention rate', () => {
    expect(retentionMonth(4, 3)).toEqual({
      renewalsDue: 4,
      renewed: 3,
      churned: 1,
      retentionBp: 7500,
    });
    expect(retentionMonth(0, 0).retentionBp).toBeNull();
  });
});

describe('withinTarget', () => {
  it('compares a first response with its priority target', () => {
    expect(withinTarget('URGENT', 60)).toBe(true);
    expect(withinTarget('URGENT', 61)).toBe(false);
    expect(withinTarget('LOW', 3 * 24 * 60)).toBe(true);
  });
});
