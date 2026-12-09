import { describe, expect, it } from 'vitest';
import {
  allocateReturns,
  cancellationFee,
  cashRefundableBalance,
  type PaidPeriod,
  refundableBalance,
} from './money.js';

const periods: PaidPeriod[] = [
  // Paid in cash.
  { invoiceId: 'a', totalMinor: 800_000, refundedMinor: 0, sessionCount: 20, sequence: 1 },
  // Half paid with class credit: only 400,000 can go back as cash.
  {
    invoiceId: 'b',
    totalMinor: 800_000,
    refundedMinor: 0,
    sessionCount: 20,
    sequence: 2,
    cashRoomMinor: 400_000,
  },
];

describe('cancellation returns', () => {
  it('caps cash by what was paid in cash', () => {
    expect(refundableBalance(periods)).toBe(1_600_000);
    expect(cashRefundableBalance(periods)).toBe(1_200_000);
  });

  it('allocates cash newest first within each cash room, then credit', () => {
    const { refunds, credits } = allocateReturns(500_000, 500_000, periods);
    expect(refunds).toEqual([
      { invoiceId: 'b', amountMinor: 400_000 },
      { invoiceId: 'a', amountMinor: 100_000 },
    ]);
    expect(credits).toEqual([
      { invoiceId: 'b', amountMinor: 400_000 },
      { invoiceId: 'a', amountMinor: 100_000 },
    ]);
    const returned = [...refunds, ...credits].reduce((sum, a) => sum + a.amountMinor, 0);
    expect(returned).toBe(1_000_000);
  });

  it('refuses returns beyond the balances', () => {
    expect(() => allocateReturns(1_300_000, 0, periods)).toThrow(/cash/);
    expect(() => allocateReturns(0, 1_700_000, periods)).toThrow(/more than was paid/);
    expect(allocateReturns(0, 0, periods)).toEqual({ refunds: [], credits: [] });
  });

  it('keeps a fee only when the learner side cancels for its own reasons', () => {
    expect(cancellationFee(100_000, 2_000, 'SCHEDULE_CONFLICT', false)).toBe(20_000);
    expect(cancellationFee(100_000, 2_000, 'TEACHER_ISSUE', false)).toBe(0);
    expect(cancellationFee(100_000, 2_000, 'SCHEDULE_CONFLICT', true)).toBe(0);
    expect(cancellationFee(100_000, 0, 'SCHEDULE_CONFLICT', false)).toBe(0);
    expect(cancellationFee(0, 2_000, 'SCHEDULE_CONFLICT', false)).toBe(0);
    expect(cancellationFee(33_333, 1_000, 'OTHER', false)).toBe(3_333);
  });
});
