import { InvalidStateError } from '../../../common/errors/domain-error.js';
import type { CurriculumStatus } from '../../../generated/prisma/enums.js';

export type CurriculumAction = 'submit' | 'approve' | 'requestChanges' | 'archive' | 'restore';

const TRANSITIONS: Readonly<
  Record<CurriculumAction, readonly [CurriculumStatus, CurriculumStatus]>
> = {
  submit: ['DRAFT', 'IN_REVIEW'],
  approve: ['IN_REVIEW', 'PUBLISHED'],
  requestChanges: ['IN_REVIEW', 'DRAFT'],
  archive: ['PUBLISHED', 'ARCHIVED'],
  restore: ['ARCHIVED', 'DRAFT'],
};

/**
 * Curricula are published only after academic review (PRD §13):
 * DRAFT → IN_REVIEW → PUBLISHED → ARCHIVED, with changes requested back to DRAFT.
 */
export function planCurriculumTransition(
  from: CurriculumStatus,
  action: CurriculumAction,
): CurriculumStatus {
  const [required, to] = TRANSITIONS[action];
  if (from !== required) {
    throw new InvalidStateError(
      'curriculum-invalid-transition',
      `A ${from.toLowerCase().replace('_', ' ')} curriculum cannot be changed that way.`,
      { status: from, action },
    );
  }
  return to;
}

/** Content can be edited only while the curriculum is a draft. */
export function assertEditable(status: CurriculumStatus): void {
  if (status !== 'DRAFT') {
    throw new InvalidStateError(
      'curriculum-not-editable',
      'Only a draft curriculum can be edited. Request changes or restore it first.',
      { status },
    );
  }
}
