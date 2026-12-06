import { describe, expect, it } from 'vitest';
import { interviewScoringSchema, SETTINGS } from './setting-definitions.js';

describe('setting definitions (PRD §40 defaults)', () => {
  it('match the PRD proposed defaults', () => {
    expect(SETTINGS['finance.commissionBasisPoints'].defaultValue).toBe(2000);
    expect(SETTINGS['attendance.graceMinutes'].defaultValue).toBe(10);
    expect(SETTINGS['booking.allowedDurations'].defaultValue).toEqual([30, 60]);
    expect(SETTINGS['notifications.reminderOffsetsMinutes'].defaultValue).toEqual([1440, 30, 5]);
  });

  it('rejects weights that do not add up to 100 and falling thresholds', () => {
    const base = SETTINGS['teachers.interviewScoring'].defaultValue;
    expect(
      interviewScoringSchema.safeParse({ ...base, weights: { ...base.weights, technical: 6 } })
        .success,
    ).toBe(false);
    expect(
      interviewScoringSchema.safeParse({
        ...base,
        thresholds: { certified: 80, advanced: 75, expert: 90 },
      }).success,
    ).toBe(false);
  });
});
