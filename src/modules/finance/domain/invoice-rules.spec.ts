import { describe, expect, it } from 'vitest';
import { refundableMinor, statusAfterRefund } from './invoice-rules.js';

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
