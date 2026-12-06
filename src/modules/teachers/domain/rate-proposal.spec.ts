import { describe, expect, it } from 'vitest';
import { InvalidInputError, InvalidStateError } from '../../../common/errors/domain-error.js';
import { assertCanPropose, assertRateChange, planProposalDecision } from './rate-proposal.js';

describe('assertRateChange', () => {
  const current = { hourlyRateMinor: 150_000, monthlyRateMinor: null };

  it('accepts a changed rate', () => {
    expect(() =>
      assertRateChange(current, { hourlyRateMinor: 180_000, monthlyRateMinor: null }),
    ).not.toThrow();
  });

  it('accepts starting to offer a package type', () => {
    expect(() =>
      assertRateChange(current, { hourlyRateMinor: 150_000, monthlyRateMinor: 1_200_000 }),
    ).not.toThrow();
  });

  it('refuses a proposal that offers nothing', () => {
    expect(() =>
      assertRateChange(current, { hourlyRateMinor: null, monthlyRateMinor: null }),
    ).toThrow(expect.objectContaining({ code: 'rate-required' }) as Error);
  });

  it('refuses the rates already in force', () => {
    expect(() => assertRateChange(current, { ...current })).toThrow(InvalidInputError);
  });
});

describe('planProposalDecision', () => {
  it('decides a pending proposal', () => {
    expect(planProposalDecision('PENDING', 'approve')).toBe('APPROVED');
    expect(planProposalDecision('PENDING', 'reject')).toBe('REJECTED');
    expect(planProposalDecision('PENDING', 'withdraw')).toBe('WITHDRAWN');
  });

  it('never decides a closed proposal twice', () => {
    for (const status of ['APPROVED', 'REJECTED', 'WITHDRAWN'] as const) {
      expect(() => planProposalDecision(status, 'approve')).toThrow(InvalidStateError);
    }
  });
});

describe('assertCanPropose', () => {
  it('lets only an active Ustad propose', () => {
    expect(() => assertCanPropose('ACTIVE')).not.toThrow();
    for (const status of ['APPLICANT', 'PENDING_AGREEMENT', 'SUSPENDED', 'DEACTIVATED'] as const) {
      expect(() => assertCanPropose(status)).toThrow(
        expect.objectContaining({ code: 'teacher-not-active' }) as Error,
      );
    }
  });
});
