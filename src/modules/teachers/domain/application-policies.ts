import {
  ApplicationStatus,
  DocumentType,
  TeacherRank,
  VerificationResult,
  VerificationType,
} from '../../../generated/prisma/enums.js';

export interface SubmissionFacts {
  readonly displayName: string;
  readonly dateOfBirth: Date | null;
  readonly city: string | null;
  readonly country: string | null;
  readonly hasCnic: boolean;
  readonly specializations: readonly unknown[];
  readonly languages: readonly unknown[];
  readonly ageGroups: readonly unknown[];
  readonly bio: string | null;
  readonly expectedHourlyFeeMinor: number | null;
  readonly expectedMonthlyFeeMinor: number | null;
  readonly referenceCount: number;
  readonly documentTypes: ReadonlySet<DocumentType>;
  readonly qualificationCount: number;
  readonly hasPayoutAccount: boolean;
  readonly phoneVerified: boolean;
}

const REQUIRED_DOCUMENTS = [
  DocumentType.PHOTO,
  DocumentType.CNIC_FRONT,
  DocumentType.CNIC_BACK,
] as const;

/** What is still missing before an application can be submitted (PRD §6 field list). */
export function missingForSubmission(facts: SubmissionFacts): string[] {
  const missing: string[] = [];
  const need = (ok: boolean, field: string) => {
    if (!ok) {
      missing.push(field);
    }
  };
  need(facts.displayName.trim().length > 0, 'displayName');
  need(facts.dateOfBirth !== null, 'dateOfBirth');
  need(Boolean(facts.city), 'city');
  need(Boolean(facts.country), 'country');
  need(facts.hasCnic, 'cnic');
  need(facts.specializations.length > 0, 'specializations');
  need(facts.languages.length > 0, 'languages');
  need(facts.ageGroups.length > 0, 'ageGroups');
  need(Boolean(facts.bio), 'bio');
  need(
    facts.expectedHourlyFeeMinor !== null || facts.expectedMonthlyFeeMinor !== null,
    'expectedFee',
  );
  need(facts.referenceCount > 0, 'references');
  for (const type of REQUIRED_DOCUMENTS) {
    need(facts.documentTypes.has(type), `documents.${type}`);
  }
  need(facts.qualificationCount > 0, 'qualifications');
  need(facts.hasPayoutAccount, 'payoutAccount');
  need(facts.phoneVerified, 'phoneVerified');
  return missing;
}

export interface ApprovalFacts {
  readonly status: ApplicationStatus;
  readonly assessment: {
    readonly rank: TeacherRank;
    readonly safeguardingPassed: boolean;
    readonly criticalFailure: boolean;
  } | null;
  readonly checks: ReadonlyMap<VerificationType, VerificationResult>;
}

const REQUIRED_CHECKS = Object.values(VerificationType);

/**
 * Reasons approval is blocked. A critical failure or a failed safeguarding
 * check blocks approval regardless of score (PRD §6).
 */
export function approvalBlockers(facts: ApprovalFacts): string[] {
  const blockers: string[] = [];
  if (facts.status !== ApplicationStatus.INTERVIEW_COMPLETED) {
    blockers.push('interview-not-completed');
  }
  if (!facts.assessment) {
    blockers.push('assessment-missing');
  } else {
    if (facts.assessment.rank === TeacherRank.NOT_QUALIFIED) {
      blockers.push('not-qualified');
    }
    if (facts.assessment.criticalFailure) {
      blockers.push('critical-failure');
    }
    if (!facts.assessment.safeguardingPassed) {
      blockers.push('safeguarding-failed');
    }
  }
  for (const type of REQUIRED_CHECKS) {
    const result = facts.checks.get(type);
    if (result !== VerificationResult.PASSED) {
      blockers.push(
        type === VerificationType.SAFEGUARDING && result === VerificationResult.FAILED
          ? 'safeguarding-check-failed'
          : `check-${type.toLowerCase()}-not-passed`,
      );
    }
  }
  return blockers;
}

const DAY_MS = 24 * 60 * 60_000;

/**
 * When a rejected applicant may apply again (PRD §6, setting
 * `teachers.reapplicationDays`). Null when the application is not rejected.
 */
export function reapplyAvailableFrom(
  application: { status: string; decidedAt: Date | null },
  reapplicationDays: number,
): Date | null {
  if (application.status !== 'REJECTED' || !application.decidedAt) {
    return null;
  }
  return new Date(application.decidedAt.getTime() + reapplicationDays * DAY_MS);
}
