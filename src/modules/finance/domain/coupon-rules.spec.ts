import { describe, expect, it } from 'vitest';
import { type CouponContext, type CouponTerms, evaluateCoupon } from './coupon-rules.js';

const now = new Date('2026-12-07T10:00:00Z');
const percent: CouponTerms = {
  kind: 'PERCENT',
  percentBasisPoints: 1500,
  amountMinor: null,
  currency: 'PKR',
  bookingTypes: [],
  maxRedemptions: null,
  perUserLimit: 1,
  redeemedCount: 0,
  validFrom: null,
  validUntil: null,
  active: true,
};
const context: CouponContext = {
  now,
  bookingType: 'MONTHLY',
  subtotalMinor: 600_000,
  currency: 'PKR',
  userRedemptions: 0,
};

describe('evaluateCoupon', () => {
  it('applies a percentage', () => {
    expect(evaluateCoupon(percent, context)).toEqual({ ok: true, discountMinor: 90_000 });
  });

  it('never discounts more than the subtotal', () => {
    const fixed: CouponTerms = {
      ...percent,
      kind: 'FIXED',
      percentBasisPoints: null,
      amountMinor: 900_000,
    };
    expect(evaluateCoupon(fixed, context)).toEqual({ ok: true, discountMinor: 600_000 });
  });

  it.each([
    [{ active: false }, {}, 'inactive'],
    [{ validFrom: new Date('2026-12-08T00:00:00Z') }, {}, 'not-started'],
    [{ validUntil: now }, {}, 'expired'],
    [{ bookingTypes: ['TRIAL'] as const }, {}, 'booking-type'],
    [{ maxRedemptions: 5, redeemedCount: 5 }, {}, 'exhausted'],
    [{}, { userRedemptions: 1 }, 'user-limit'],
    [{}, { subtotalMinor: 0 }, 'nothing-to-discount'],
  ] as const)('rejects %o / %o as %s', (terms, ctx, reason) => {
    expect(evaluateCoupon({ ...percent, ...terms }, { ...context, ...ctx })).toEqual({
      ok: false,
      reason,
    });
  });

  it('rejects a fixed amount in another currency', () => {
    const fixed: CouponTerms = {
      ...percent,
      kind: 'FIXED',
      percentBasisPoints: null,
      amountMinor: 100,
      currency: 'USD',
    };
    expect(evaluateCoupon(fixed, context)).toEqual({ ok: false, reason: 'currency' });
  });
});
