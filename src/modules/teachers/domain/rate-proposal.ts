import { InvalidInputError, InvalidStateError } from '../../../common/errors/domain-error.js';
import { ProposalStatus, TeacherStatus } from '../../../generated/prisma/enums.js';

/** Rates in minor units; `null` means the package type is not offered. */
export interface Rates {
  readonly hourlyRateMinor: number | null;
  readonly monthlyRateMinor: number | null;
}

export type ProposalAction = 'approve' | 'reject' | 'withdraw';

/** Only a published Ustad proposes new rates; applicants agree theirs at approval. */
export function assertCanPropose(status: TeacherStatus): void {
  if (status !== TeacherStatus.ACTIVE) {
    throw new InvalidStateError(
      'teacher-not-active',
      'Only an active Ustad can propose new rates.',
      { status },
    );
  }
}

/**
 * Checks a proposal against the rates in force (PRD §17: the Ustad proposes,
 * staff approve). A proposal must offer something and change something.
 * @throws InvalidInputError otherwise.
 */
export function assertRateChange(current: Rates, proposed: Rates): void {
  if (proposed.hourlyRateMinor === null && proposed.monthlyRateMinor === null) {
    throw new InvalidInputError('rate-required', 'Propose at least one rate.');
  }
  if (
    proposed.hourlyRateMinor === current.hourlyRateMinor &&
    proposed.monthlyRateMinor === current.monthlyRateMinor
  ) {
    throw new InvalidInputError('rate-unchanged', 'These are already your rates.');
  }
}

/**
 * A proposal is decided once: approved or rejected by staff, or withdrawn by
 * the Ustad, and only while PENDING.
 * @throws InvalidStateError when it is already closed.
 */
export function planProposalDecision(
  current: ProposalStatus,
  action: ProposalAction,
): ProposalStatus {
  if (current !== ProposalStatus.PENDING) {
    throw new InvalidStateError('rate-proposal-closed', 'This proposal was already decided.', {
      status: current,
    });
  }
  switch (action) {
    case 'approve':
      return ProposalStatus.APPROVED;
    case 'reject':
      return ProposalStatus.REJECTED;
    case 'withdraw':
      return ProposalStatus.WITHDRAWN;
  }
}
