import { InvalidInputError, InvalidStateError } from '../../../common/errors/domain-error.js';
import type { CertificateKind, CertificateStatus } from '../../../generated/prisma/enums.js';

export type CertificateAction = 'approve' | 'reject' | 'revoke';

const FROM: Readonly<Record<CertificateAction, CertificateStatus>> = {
  approve: 'PENDING_APPROVAL',
  reject: 'PENDING_APPROVAL',
  revoke: 'ISSUED',
};

const TO: Readonly<Record<CertificateAction, CertificateStatus>> = {
  approve: 'ISSUED',
  reject: 'REJECTED',
  revoke: 'REVOKED',
};

export function planCertificateTransition(
  from: CertificateStatus,
  action: CertificateAction,
): CertificateStatus {
  if (FROM[action] !== from) {
    throw new InvalidStateError(
      'certificate-invalid-transition',
      'This certificate cannot be changed that way.',
      { status: from, action },
    );
  }
  return TO[action];
}

/** Hifz certificates need an academic assessment and are never issued automatically (AC-38). */
export function isHifz(kind: CertificateKind): boolean {
  return kind === 'HIFZ_JUZ' || kind === 'HIFZ_COMPLETE';
}

/**
 * Approval rules: four eyes, and for Hifz a passed completion exam of the
 * learner (HifzExam); the academic note then defaults to the exam result.
 */
export function assertApprovable(input: {
  kind: CertificateKind;
  requestedById: string;
  approverId: string;
  academicAssessment: string | undefined;
  /** True when a PASSED Hifz exam of the same learner and kind is linked. */
  hasPassedExam?: boolean;
}): void {
  if (input.requestedById === input.approverId) {
    throw new InvalidStateError(
      'certificate-self-approval',
      'Someone other than the requester must approve this certificate.',
    );
  }
  if (isHifz(input.kind) && !input.hasPassedExam) {
    throw new InvalidInputError(
      'hifz-exam-required',
      'A Hifz certificate needs a passed Hifz completion exam of this learner.',
    );
  }
  if (isHifz(input.kind) && !input.academicAssessment) {
    throw new InvalidInputError(
      'academic-assessment-required',
      'Record the academic assessment before approving a Hifz certificate.',
    );
  }
}
