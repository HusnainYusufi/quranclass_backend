import { describe, expect, it } from 'vitest';
import {
  cashRefundableMinor,
  refundableMinor,
  returnableMinor,
  statusAfterRefund,
} from './invoice-rules.js';

describe('invoice refund rules', () => {
  it('derives the status from refunded totals', () => {
    expect(statusAfterRefund(1000, 0)).toBe('PAID');
    expect(statusAfterRefund(1000, 400)).toBe('PARTIALLY_REFUNDED');
    expect(statusAfterRefund(1000, 1000)).toBe('REFUNDED');
  });

  it('subtracts paid and pending refunds', () => {
    expect(refundableMinor(1000, 300, 200)).toBe(500);
    expect(refundableMinor(1000, 900, 200)).toBe(0);
  });
});

describe('returnable money', () => {
  const invoice = {
    totalMinor: 10_000,
    refundedMinor: 1_000,
    creditAppliedMinor: 4_000,
    creditReturnedMinor: 2_000,
  };

  it('counts cash refunds, returned credit and pending refunds', () => {
    expect(returnableMinor(invoice, 0)).toBe(7_000);
    expect(returnableMinor(invoice, 500)).toBe(6_500);
    expect(returnableMinor({ ...invoice, refundedMinor: 9_000 }, 0)).toBe(0);
  });

  it('refunds as cash only what was paid in cash', () => {
    // Cash paid 6,000, of which 1,000 refunded: 5,000 cash left.
    expect(cashRefundableMinor(invoice, 0)).toBe(5_000);
    expect(cashRefundableMinor(invoice, 4_500)).toBe(500);
    expect(cashRefundableMinor({ ...invoice, creditReturnedMinor: 8_000 }, 0)).toBe(1_000);
    expect(cashRefundableMinor({ ...invoice, creditAppliedMinor: 10_000 }, 0)).toBe(0);
  });
});
