import { describe, expect, it } from 'vitest';
import { buildAgreementTerms } from './agreement-terms.js';

describe('buildAgreementTerms', () => {
  it('snapshots every PRD §8 term', () => {
    const terms = buildAgreementTerms({
      version: '2026-12-01',
      ustad: { teacherId: 't', displayName: 'Ustad Ahmad' },
      learner: { studentId: 's', fullName: 'Ali' },
      payer: { userId: 'p', fullName: 'Parent' },
      course: {
        specialization: 'HIFZ',
        level: 'BEGINNER',
        packageKey: 'monthly-5x30',
        packageName: 'Monthly',
        type: 'MONTHLY',
      },
      schedule: {
        timezone: 'Asia/Karachi',
        durationMinutes: 30,
        weeklySlots: [{ weekday: 1, startMinute: 1080 }],
        sessionStarts: [new Date('2026-12-07T13:00:00Z')],
        sessionsPerPeriod: 20,
      },
      fees: {
        currency: 'PKR',
        subtotalMinor: 800_000,
        discountMinor: 0,
        totalMinor: 800_000,
        couponCode: null,
      },
      validity: { firstSessionOn: '2026-12-07', periodEndsOn: '2027-01-01', autoRenew: true },
      payment: { dueBy: new Date('2026-12-06T13:00:00Z') },
      policy: {
        cancellationNoticeHours: 24,
        rescheduleNoticeHours: 24,
        graceMinutes: 10,
        studentNoShowPaysTeacher: true,
      },
      document: { slug: 'booking-agreement', version: '2026-12-01', en: null, ur: null },
    });
    expect(Object.keys(terms)).toEqual([
      'version',
      'parties',
      'course',
      'schedule',
      'fees',
      'validity',
      'payment',
      'cancellation',
      'missedClasses',
      'monitoring',
      'policy',
      'document',
    ]);
    expect(terms.schedule.sessionStarts).toEqual(['2026-12-07T13:00:00.000Z']);
    expect(terms.fees.renewal).toMatch(/same fee/);
    expect(terms.cancellation.terms).toMatch(/24-hour/);
    expect(terms.policy.rescheduleNoticeHours).toBe(24);
    expect(terms.document.en).toBeNull();
  });

  it('leaves the payment due time open in a preview', () => {
    const terms = buildAgreementTerms({
      version: 'v',
      ustad: { teacherId: 't', displayName: 'U' },
      learner: { studentId: 's', fullName: 'L' },
      payer: { userId: 'p', fullName: 'P' },
      course: {
        specialization: 'NAZRA',
        level: 'BEGINNER',
        packageKey: 'single-30',
        packageName: 'Single',
        type: 'HOURLY',
      },
      schedule: {
        timezone: 'Asia/Karachi',
        durationMinutes: 30,
        weeklySlots: [],
        sessionStarts: [],
        sessionsPerPeriod: 1,
      },
      fees: {
        currency: 'PKR',
        subtotalMinor: 1,
        discountMinor: 0,
        totalMinor: 1,
        couponCode: null,
      },
      validity: { firstSessionOn: '2026-12-07', periodEndsOn: '2026-12-07', autoRenew: false },
      payment: { dueBy: null },
      policy: {
        cancellationNoticeHours: 12,
        rescheduleNoticeHours: 12,
        graceMinutes: 5,
        studentNoShowPaysTeacher: false,
      },
      document: { slug: 'booking-agreement', version: 'v', en: null, ur: null },
    });
    expect(terms.payment.dueBy).toBeNull();
    expect(terms.fees.renewal).toBeNull();
  });
});
