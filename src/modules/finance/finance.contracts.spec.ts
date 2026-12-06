import { describe, expect, it } from 'vitest';
import {
  createCommissionRuleSchema,
  createCouponSchema,
  submitProofSchema,
} from './finance.contracts.js';

const uuid = '0193a5b2-7c4e-7000-8000-000000000001';

describe('finance contracts', () => {
  it('matches commission rule fields to the scope, like the database check', () => {
    expect(
      createCommissionRuleSchema.safeParse({ scope: 'TEACHER', teacherId: uuid, basisPoints: 1500 })
        .success,
    ).toBe(true);
    expect(
      createCommissionRuleSchema.safeParse({ scope: 'TEACHER', basisPoints: 1500 }).success,
    ).toBe(false);
    expect(
      createCommissionRuleSchema.safeParse({
        scope: 'RANK',
        rank: 'EXPERT',
        teacherId: uuid,
        basisPoints: 1500,
      }).success,
    ).toBe(false);
    expect(
      createCommissionRuleSchema.safeParse({ scope: 'RANK', rank: 'NOT_QUALIFIED', basisPoints: 1 })
        .success,
    ).toBe(false);
    expect(
      createCommissionRuleSchema.safeParse({
        scope: 'PACKAGE',
        packageId: uuid,
        basisPoints: 10_001,
      }).success,
    ).toBe(false);
  });

  it('upper-cases coupon codes and requires the value for the kind', () => {
    const parsed = createCouponSchema.parse({
      code: 'eid-25',
      kind: 'PERCENT',
      percentBasisPoints: 2500,
    });
    expect(parsed.code).toBe('EID-25');
    expect(parsed.bookingTypes).toEqual([]);
    expect(
      createCouponSchema.safeParse({ code: 'EID', kind: 'FIXED', percentBasisPoints: 100 }).success,
    ).toBe(false);
    expect(
      createCouponSchema.safeParse({
        code: 'WINDOW',
        kind: 'FIXED',
        amountMinor: 100,
        validFrom: '2026-12-10T00:00:00Z',
        validUntil: '2026-12-09T00:00:00Z',
      }).success,
    ).toBe(false);
  });

  it('accepts a proof with an offset timestamp and rejects odd transaction IDs', () => {
    const body = {
      invoiceId: uuid,
      method: 'JAZZCASH',
      transactionRef: 'TX-123456',
      amountMinor: 600_000,
      paidAt: '2026-12-07T15:30:00+05:00',
      proofFileId: uuid,
    };
    expect(submitProofSchema.parse(body).paidAt.toISOString()).toBe('2026-12-07T10:30:00.000Z');
    expect(
      submitProofSchema.safeParse({ ...body, transactionRef: 'no spaces allowed' }).success,
    ).toBe(false);
  });
});
