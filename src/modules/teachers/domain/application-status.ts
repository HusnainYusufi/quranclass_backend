import { InvalidStateError } from '../../../common/errors/domain-error.js';
import { ApplicationStatus } from '../../../generated/prisma/enums.js';

export type ApplicationAction =
  | 'submit'
  | 'startReview'
  | 'requestDocuments'
  | 'scheduleInterview'
  | 'cancelInterview'
  | 'completeInterview'
  | 'approve'
  | 'reject';

const S = ApplicationStatus;

/** PRD §6 application workflow. See docs/ARCHITECTURE.md, section 5.2. */
const TRANSITIONS: Readonly<
  Record<ApplicationAction, { from: readonly ApplicationStatus[]; to: ApplicationStatus }>
> = {
  submit: { from: [S.DRAFT, S.DOCUMENTS_REQUIRED], to: S.SUBMITTED },
  startReview: { from: [S.SUBMITTED], to: S.UNDER_REVIEW },
  requestDocuments: { from: [S.UNDER_REVIEW], to: S.DOCUMENTS_REQUIRED },
  // INTERVIEW_COMPLETED allows a second interview after a "reassess" recommendation.
  scheduleInterview: { from: [S.UNDER_REVIEW, S.INTERVIEW_COMPLETED], to: S.INTERVIEW_SCHEDULED },
  cancelInterview: { from: [S.INTERVIEW_SCHEDULED], to: S.UNDER_REVIEW },
  completeInterview: { from: [S.INTERVIEW_SCHEDULED], to: S.INTERVIEW_COMPLETED },
  approve: { from: [S.INTERVIEW_COMPLETED], to: S.APPROVED },
  reject: {
    from: [
      S.SUBMITTED,
      S.UNDER_REVIEW,
      S.DOCUMENTS_REQUIRED,
      S.INTERVIEW_SCHEDULED,
      S.INTERVIEW_COMPLETED,
    ],
    to: S.REJECTED,
  },
};

/** Statuses in which the applicant may change their application. */
export const EDITABLE_STATUSES: readonly ApplicationStatus[] = [S.DRAFT, S.DOCUMENTS_REQUIRED];

/** Statuses in which staff may record checks and review documents. */
export const REVIEWABLE_STATUSES: readonly ApplicationStatus[] = [
  S.UNDER_REVIEW,
  S.DOCUMENTS_REQUIRED,
  S.INTERVIEW_SCHEDULED,
  S.INTERVIEW_COMPLETED,
];

/** Statuses that count as an open application (one per teacher). */
export const OPEN_STATUSES: readonly ApplicationStatus[] = Object.values(S).filter(
  (status) => status !== S.APPROVED && status !== S.REJECTED,
);

/** @throws InvalidStateError when the action is not allowed from `current`. */
export function planApplicationTransition(
  current: ApplicationStatus,
  action: ApplicationAction,
): ApplicationStatus {
  const transition = TRANSITIONS[action];
  if (!transition.from.includes(current)) {
    throw new InvalidStateError(
      'application-transition-not-allowed',
      `An application that is ${current} cannot ${action}.`,
      { from: current, action },
    );
  }
  return transition.to;
}
