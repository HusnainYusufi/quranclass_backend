import type { SessionStatus } from '../../../generated/prisma/enums.js';
import { REPLACEABLE_STATUSES } from './session-status.js';

export type RescheduleMode = 'move' | 'replacement';

/**
 * A confirmed future session can be moved; a session the Ustad missed or that
 * was interrupted can be made up with a replacement class (PRD §8, §12).
 */
export function rescheduleMode(status: SessionStatus): RescheduleMode | null {
  if (status === 'SCHEDULED') {
    return 'move';
  }
  return REPLACEABLE_STATUSES.includes(status) ? 'replacement' : null;
}

export interface ProposalCheck {
  readonly mode: RescheduleMode;
  readonly startsAt: Date;
  readonly proposedStartsAt: Date;
  readonly now: Date;
  /** cancellation.noticeHours: a move must be asked this long before the class. */
  readonly noticeHours: number;
  /** booking.minLeadHours: the new time must be this far ahead. */
  readonly minLeadHours: number;
}

export type ProposalProblem = 'reschedule-too-late' | 'proposal-too-soon' | 'same-time' | null;

export function proposalProblem(check: ProposalCheck): ProposalProblem {
  const hour = 3_600_000;
  if (check.proposedStartsAt.getTime() === check.startsAt.getTime()) {
    return 'same-time';
  }
  if (
    check.mode === 'move' &&
    check.now.getTime() > check.startsAt.getTime() - check.noticeHours * hour
  ) {
    return 'reschedule-too-late';
  }
  if (check.proposedStartsAt.getTime() < check.now.getTime() + check.minLeadHours * hour) {
    return 'proposal-too-soon';
  }
  return null;
}
