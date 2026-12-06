import { describe, expect, it } from 'vitest';
import { divideRounded, type PackageShape, type PricingPolicy, quotePackage } from './pricing.js';

const policy: PricingPolicy = {
  trialPriceMinor: 0,
  trialDurationMinutes: 20,
  monthlyBaseSessionsPerWeek: 5,
  monthlyBaseDurationMinutes: 30,
  periodWeeks: 4,
};
const rates = { hourlyRateMinor: 150_000, monthlyRateMinor: 800_000 };
const shape = (overrides: Partial<PackageShape>): PackageShape => ({
  type: 'HOURLY',
  sessionsPerWeek: 0,
  durationMinutes: 30,
  sessionCount: 1,
  fixedPriceMinor: null,
  ...overrides,
});

describe('quotePackage', () => {
  it('prices hourly classes by length and count', () => {
    expect(quotePackage(shape({ durationMinutes: 30, sessionCount: 4 }), rates, policy)).toEqual({
      ok: true,
      quote: expect.objectContaining({
        subtotalMinor: 300_000,
        sessionCount: 4,
        durationMinutes: 30,
      }),
    });
  });

  it('scales the monthly rate against the base plan', () => {
    const base = quotePackage(shape({ type: 'MONTHLY', sessionsPerWeek: 5 }), rates, policy);
    expect(base).toMatchObject({ ok: true, quote: { subtotalMinor: 800_000, sessionCount: 20 } });
    const three = quotePackage(shape({ type: 'MONTHLY', sessionsPerWeek: 3 }), rates, policy);
    expect(three).toMatchObject({ ok: true, quote: { subtotalMinor: 480_000, sessionCount: 12 } });
    const long = quotePackage(
      shape({ type: 'MONTHLY', sessionsPerWeek: 5, durationMinutes: 60 }),
      rates,
      policy,
    );
    expect(long).toMatchObject({ ok: true, quote: { subtotalMinor: 1_600_000 } });
  });

  it('rounds half up in minor units', () => {
    const odd = quotePackage(
      shape({ type: 'MONTHLY', sessionsPerWeek: 2 }),
      { hourlyRateMinor: null, monthlyRateMinor: 100_001 },
      { ...policy, monthlyBaseSessionsPerWeek: 3, monthlyBaseDurationMinutes: 30 },
    );
    // 100001 × 2 / 3 = 66667.33 → 66667
    expect(odd).toMatchObject({ ok: true, quote: { subtotalMinor: 66_667 } });
    expect(divideRounded(5, 2)).toBe(3);
    expect(divideRounded(4, 3)).toBe(1);
  });

  it('uses trial settings, not the package length', () => {
    expect(
      quotePackage(shape({ type: 'TRIAL', durationMinutes: 45 }), rates, policy),
    ).toMatchObject({
      ok: true,
      quote: { subtotalMinor: 0, durationMinutes: 20, sessionCount: 1 },
    });
  });

  it('refuses a package the Ustad has no rate for', () => {
    expect(
      quotePackage(
        shape({ type: 'MONTHLY', sessionsPerWeek: 3 }),
        { ...rates, monthlyRateMinor: null },
        policy,
      ),
    ).toEqual({ ok: false, reason: 'rate-not-offered' });
    expect(quotePackage(shape({}), { ...rates, hourlyRateMinor: null }, policy)).toEqual({
      ok: false,
      reason: 'rate-not-offered',
    });
  });

  it('uses the fixed price for custom packages', () => {
    expect(
      quotePackage(
        shape({ type: 'CUSTOM', fixedPriceMinor: 250_000, sessionCount: 8 }),
        rates,
        policy,
      ),
    ).toMatchObject({ ok: true, quote: { subtotalMinor: 250_000, sessionCount: 8 } });
    expect(quotePackage(shape({ type: 'CUSTOM' }), rates, policy)).toEqual({
      ok: false,
      reason: 'price-not-set',
    });
  });
});
