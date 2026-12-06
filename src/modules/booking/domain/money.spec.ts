import { describe, expect, it } from 'vitest';
import {
  allocateRefund,
  cancellationCutoff,
  type PaidPeriod,
  refundableBalance,
  refundForCancelledSessions,
  sessionShare,
} from './money.js';

const periods: PaidPeriod[] = [
  { invoiceId: 'a', totalMinor: 800_000, refundedMinor: 0, sessionCount: 20, sequence: 1 },
  { invoiceId: 'b', totalMinor: 800_000, refundedMinor: 100_000, sessionCount: 20, sequence: 2 },
];

describe('booking money rules', () => {
  it('splits a period price per session, rounding down', () => {
    expect(sessionShare(800_000, 20)).toBe(40_000);
    expect(sessionShare(100_000, 3)).toBe(33_333);
    expect(sessionShare(0, 1)).toBe(0);
    expect(sessionShare(100, 0)).toBe(0);
  });

  it('refunds unused paid classes, capped by the refundable balance', () => {
    expect(refundableBalance(periods)).toBe(1_500_000);
    expect(refundForCancelledSessions(5, periods)).toBe(200_000);
    expect(refundForCancelledSessions(0, periods)).toBe(0);
    expect(refundForCancelledSessions(100, periods)).toBe(1_500_000);
  });

  it('allocates refunds to the newest period first', () => {
    expect(allocateRefund(900_000, periods)).toEqual([
      { invoiceId: 'b', amountMinor: 700_000 },
      { invoiceId: 'a', amountMinor: 200_000 },
    ]);
    expect(allocateRefund(0, periods)).toEqual([]);
  });

  it('keeps the notice period only for learner-side cancellations', () => {
    const now = new Date('2026-12-07T10:00:00Z');
    expect(cancellationCutoff('SCHEDULE_CONFLICT', false, now, 24).toISOString()).toBe(
      '2026-12-08T10:00:00.000Z',
    );
    expect(cancellationCutoff('TEACHER_ISSUE', false, now, 24)).toEqual(now);
    expect(cancellationCutoff('FINANCIAL', true, now, 24)).toEqual(now);
  });
});
