import type { BookingType, CouponKind } from '../../../generated/prisma/enums.js';
import { applyBasisPoints } from './money.js';

export interface CouponTerms {
  readonly kind: CouponKind;
  readonly percentBasisPoints: number | null;
  readonly amountMinor: number | null;
  readonly currency: string;
  /** Empty means every booking type. */
  readonly bookingTypes: readonly BookingType[];
  readonly maxRedemptions: number | null;
  readonly perUserLimit: number;
  readonly redeemedCount: number;
  readonly validFrom: Date | null;
  readonly validUntil: Date | null;
  readonly active: boolean;
}

export interface CouponContext {
  readonly now: Date;
  readonly bookingType: BookingType;
  readonly subtotalMinor: number;
  readonly currency: string;
  /** Redemptions of this coupon by this user so far. */
  readonly userRedemptions: number;
}

export type CouponRejection =
  | 'inactive'
  | 'not-started'
  | 'expired'
  | 'booking-type'
  | 'currency'
  | 'exhausted'
  | 'user-limit'
  | 'nothing-to-discount';

export type CouponDecision =
  | { readonly ok: true; readonly discountMinor: number }
  | { readonly ok: false; readonly reason: CouponRejection };

/** Whether a coupon applies, and the discount it gives (never more than the subtotal). */
export function evaluateCoupon(coupon: CouponTerms, context: CouponContext): CouponDecision {
  const reject = (reason: CouponRejection): CouponDecision => ({ ok: false, reason });
  if (!coupon.active) {
    return reject('inactive');
  }
  if (coupon.validFrom && context.now < coupon.validFrom) {
    return reject('not-started');
  }
  if (coupon.validUntil && context.now >= coupon.validUntil) {
    return reject('expired');
  }
  if (coupon.bookingTypes.length > 0 && !coupon.bookingTypes.includes(context.bookingType)) {
    return reject('booking-type');
  }
  if (coupon.maxRedemptions !== null && coupon.redeemedCount >= coupon.maxRedemptions) {
    return reject('exhausted');
  }
  if (context.userRedemptions >= coupon.perUserLimit) {
    return reject('user-limit');
  }
  if (context.subtotalMinor <= 0) {
    return reject('nothing-to-discount');
  }
  if (coupon.kind === 'PERCENT') {
    const discount = applyBasisPoints(context.subtotalMinor, coupon.percentBasisPoints ?? 0);
    return discount > 0 ? { ok: true, discountMinor: discount } : reject('nothing-to-discount');
  }
  if (coupon.currency !== context.currency) {
    return reject('currency');
  }
  return {
    ok: true,
    discountMinor: Math.min(coupon.amountMinor ?? 0, context.subtotalMinor),
  };
}
