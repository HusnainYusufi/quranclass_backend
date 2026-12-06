import type { BookingType } from '../../../generated/prisma/enums.js';

/** The parts of a package that set its price. */
export interface PackageShape {
  readonly type: BookingType;
  readonly sessionsPerWeek: number;
  readonly durationMinutes: number;
  readonly sessionCount: number;
  readonly fixedPriceMinor: number | null;
}

export interface TeacherRates {
  readonly hourlyRateMinor: number | null;
  readonly monthlyRateMinor: number | null;
}

export interface PricingPolicy {
  readonly trialPriceMinor: number;
  readonly trialDurationMinutes: number;
  /** The monthly rate covers this many classes a week of this length. */
  readonly monthlyBaseSessionsPerWeek: number;
  readonly monthlyBaseDurationMinutes: number;
  /** Weeks in one monthly period. */
  readonly periodWeeks: number;
}

export interface PriceQuote {
  /** Price before discounts, minor units. */
  readonly subtotalMinor: number;
  readonly durationMinutes: number;
  /** Classes covered by the price (one period for monthly packages). */
  readonly sessionCount: number;
  /** How the price was computed, for the price snapshot. */
  readonly basis: string;
}

export type PricingFailure = 'rate-not-offered' | 'price-not-set';

export type PricingResult =
  | { readonly ok: true; readonly quote: PriceQuote }
  | { readonly ok: false; readonly reason: PricingFailure };

/** Integer division rounded half up, for non-negative values. */
export function divideRounded(numerator: number, denominator: number): number {
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

/**
 * Price of a package with an Ustad's approved rates (ARCHITECTURE §5.4).
 * Integer arithmetic only.
 *
 * - HOURLY, REVISION: hourly rate × minutes / 60 per class, × classes.
 * - MONTHLY: the monthly rate scaled by classes per week × minutes against the
 *   base plan the rate covers; one period of `periodWeeks` weeks.
 * - TRIAL: the trial setting price and length.
 * - CUSTOM: the package's fixed price.
 */
export function quotePackage(
  pkg: PackageShape,
  rates: TeacherRates,
  policy: PricingPolicy,
): PricingResult {
  switch (pkg.type) {
    case 'TRIAL':
      return {
        ok: true,
        quote: {
          subtotalMinor: policy.trialPriceMinor,
          durationMinutes: policy.trialDurationMinutes,
          sessionCount: 1,
          basis: 'trial',
        },
      };
    case 'HOURLY':
    case 'REVISION': {
      if (rates.hourlyRateMinor === null) {
        return { ok: false, reason: 'rate-not-offered' };
      }
      const perSession = divideRounded(rates.hourlyRateMinor * pkg.durationMinutes, 60);
      return {
        ok: true,
        quote: {
          subtotalMinor: perSession * pkg.sessionCount,
          durationMinutes: pkg.durationMinutes,
          sessionCount: pkg.sessionCount,
          basis: `hourly ${rates.hourlyRateMinor} × ${pkg.durationMinutes}/60 × ${pkg.sessionCount}`,
        },
      };
    }
    case 'MONTHLY': {
      if (rates.monthlyRateMinor === null) {
        return { ok: false, reason: 'rate-not-offered' };
      }
      const base = policy.monthlyBaseSessionsPerWeek * policy.monthlyBaseDurationMinutes;
      const subtotal = divideRounded(
        rates.monthlyRateMinor * pkg.sessionsPerWeek * pkg.durationMinutes,
        base,
      );
      return {
        ok: true,
        quote: {
          subtotalMinor: subtotal,
          durationMinutes: pkg.durationMinutes,
          sessionCount: pkg.sessionsPerWeek * policy.periodWeeks,
          basis: `monthly ${rates.monthlyRateMinor} × ${pkg.sessionsPerWeek}×${pkg.durationMinutes} / ${policy.monthlyBaseSessionsPerWeek}×${policy.monthlyBaseDurationMinutes}`,
        },
      };
    }
    case 'CUSTOM':
      if (pkg.fixedPriceMinor === null) {
        return { ok: false, reason: 'price-not-set' };
      }
      return {
        ok: true,
        quote: {
          subtotalMinor: pkg.fixedPriceMinor,
          durationMinutes: pkg.durationMinutes,
          sessionCount: pkg.sessionCount,
          basis: 'fixed',
        },
      };
  }
}
