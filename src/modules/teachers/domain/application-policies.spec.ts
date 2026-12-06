import { describe, expect, it } from 'vitest';
import type { VerificationResult, VerificationType } from '../../../generated/prisma/client.js';
import {
  approvalBlockers,
  missingForSubmission,
  reapplyAvailableFrom,
  type SubmissionFacts,
} from './application-policies.js';

const complete: SubmissionFacts = {
  displayName: 'Ustad Ahmad',
  dateOfBirth: new Date('1988-01-01'),
  city: 'Lahore',
  country: 'PK',
  hasCnic: true,
  specializations: ['HIFZ'],
  languages: ['ur'],
  ageGroups: ['ADULTS'],
  bio: 'Bio',
  expectedHourlyFeeMinor: null,
  expectedMonthlyFeeMinor: 600_000,
  referenceCount: 1,
  documentTypes: new Set(['PHOTO', 'CNIC_FRONT', 'CNIC_BACK']),
  qualificationCount: 1,
  hasPayoutAccount: true,
  phoneVerified: true,
};

const passedChecks = new Map<VerificationType, VerificationResult>(
  (['IDENTITY', 'DOCUMENTS', 'QUALIFICATIONS', 'REFERENCES', 'SAFEGUARDING'] as const).map(
    (type) => [type, 'PASSED' as const],
  ),
);

describe('missingForSubmission', () => {
  it('accepts a complete application', () => {
    expect(missingForSubmission(complete)).toEqual([]);
  });

  it('lists every missing part', () => {
    const missing = missingForSubmission({
      ...complete,
      hasCnic: false,
      expectedMonthlyFeeMinor: null,
      documentTypes: new Set(['PHOTO']),
      phoneVerified: false,
    });
    expect(missing).toEqual([
      'cnic',
      'expectedFee',
      'documents.CNIC_FRONT',
      'documents.CNIC_BACK',
      'phoneVerified',
    ]);
  });
});

describe('approvalBlockers (PRD §6)', () => {
  const assessment = {
    rank: 'ADVANCED' as const,
    safeguardingPassed: true,
    criticalFailure: false,
  };

  it('allows approval when everything passed', () => {
    expect(
      approvalBlockers({ status: 'INTERVIEW_COMPLETED', assessment, checks: passedChecks }),
    ).toEqual([]);
  });

  it('blocks a critical failure regardless of score', () => {
    const blockers = approvalBlockers({
      status: 'INTERVIEW_COMPLETED',
      assessment: { rank: 'EXPERT', safeguardingPassed: true, criticalFailure: true },
      checks: passedChecks,
    });
    expect(blockers).toEqual(['critical-failure']);
  });

  it('blocks a failed safeguarding check regardless of score', () => {
    const checks = new Map(passedChecks).set('SAFEGUARDING', 'FAILED');
    expect(
      approvalBlockers({
        status: 'INTERVIEW_COMPLETED',
        assessment: { ...assessment, rank: 'EXPERT' },
        checks,
      }),
    ).toEqual(['safeguarding-check-failed']);
  });

  it('blocks a not-qualified score and pending checks', () => {
    const checks = new Map(passedChecks).set('REFERENCES', 'PENDING');
    expect(
      approvalBlockers({
        status: 'INTERVIEW_COMPLETED',
        assessment: { ...assessment, rank: 'NOT_QUALIFIED' },
        checks,
      }),
    ).toEqual(['not-qualified', 'check-references-not-passed']);
  });

  it('blocks without an assessment', () => {
    expect(
      approvalBlockers({ status: 'UNDER_REVIEW', assessment: null, checks: passedChecks }),
    ).toEqual(['interview-not-completed', 'assessment-missing']);
  });
});

describe('reapplyAvailableFrom', () => {
  const decidedAt = new Date('2026-12-01T10:00:00.000Z');

  it('adds the waiting days to a rejection', () => {
    expect(reapplyAvailableFrom({ status: 'REJECTED', decidedAt }, 90)?.toISOString()).toBe(
      '2027-03-01T10:00:00.000Z',
    );
  });

  it('allows reapplying at once when the setting is zero', () => {
    expect(reapplyAvailableFrom({ status: 'REJECTED', decidedAt }, 0)).toEqual(decidedAt);
  });

  it('is null for anything but a decided rejection', () => {
    expect(reapplyAvailableFrom({ status: 'APPROVED', decidedAt }, 90)).toBeNull();
    expect(reapplyAvailableFrom({ status: 'REJECTED', decidedAt: null }, 90)).toBeNull();
  });
});
