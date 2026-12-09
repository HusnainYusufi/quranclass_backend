import { describe, expect, it } from 'vitest';
import { policyFromTerms, resolvePolicy } from './agreement-policy.js';

const defaults = {
  cancellationNoticeHours: 48,
  rescheduleNoticeHours: 48,
  graceMinutes: 15,
  studentNoShowPaysTeacher: false,
};

describe('agreement policy snapshot', () => {
  it('reads the structured policy block first', () => {
    const snapshot = policyFromTerms({
      policy: {
        cancellationNoticeHours: 24,
        rescheduleNoticeHours: 12,
        graceMinutes: 10,
        studentNoShowPaysTeacher: true,
        cancellationFeeBasisPoints: 500,
      },
      cancellation: { noticeHours: 99 },
    });
    expect(snapshot).toEqual({
      cancellationNoticeHours: 24,
      rescheduleNoticeHours: 12,
      graceMinutes: 10,
      studentNoShowPaysTeacher: true,
      cancellationFeeBasisPoints: 500,
    });
  });

  it('understands older snapshots without a policy block', () => {
    const snapshot = policyFromTerms({
      cancellation: { noticeHours: 24 },
      missedClasses: { graceMinutes: 10, studentNoShow: 'Counts as a taught class.' },
    });
    expect(snapshot).toEqual({
      cancellationNoticeHours: 24,
      rescheduleNoticeHours: 24,
      graceMinutes: 10,
      studentNoShowPaysTeacher: true,
    });
    expect(
      policyFromTerms({
        missedClasses: { studentNoShow: 'Is reviewed; the class may be replaced.' },
      }).studentNoShowPaysTeacher,
    ).toBe(false);
  });

  it('keeps accepted terms when settings change later', () => {
    const accepted = policyFromTerms({ policy: { cancellationNoticeHours: 24 } });
    expect(resolvePolicy(accepted, defaults).cancellationNoticeHours).toBe(24);
    expect(resolvePolicy(accepted, defaults).graceMinutes).toBe(15);
  });

  it('falls back to settings when there is no agreement', () => {
    expect(resolvePolicy(policyFromTerms(null), defaults)).toEqual(defaults);
    expect(policyFromTerms([1, 2])).toEqual({});
    expect(policyFromTerms({ policy: { graceMinutes: -1 } })).toEqual({});
  });
});
