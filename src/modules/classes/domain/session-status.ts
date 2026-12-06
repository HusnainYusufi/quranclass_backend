import type { SessionStatus } from '../../../generated/prisma/enums.js';

/** Held while the payer pays; part of the no-double-booking constraint. */
export const HELD_STATUSES: readonly SessionStatus[] = ['TENTATIVE'];

/** Confirmed and not yet finished: the room can open. */
export const LIVE_STATUSES: readonly SessionStatus[] = [
  'SCHEDULED',
  'WAITING_FOR_USTAD',
  'WAITING_FOR_STUDENT',
  'IN_PROGRESS',
];

/** Finished without a completed class (PRD §12). */
export const MISSED_STATUSES: readonly SessionStatus[] = [
  'STUDENT_NO_SHOW',
  'USTAD_NO_SHOW',
  'BOTH_ABSENT',
  'INTERRUPTED',
  'UNDER_REVIEW',
];

/** Statuses a staff member resolves by hand: disputed, both absent, interrupted. */
export const REVIEWABLE_STATUSES: readonly SessionStatus[] = [
  'UNDER_REVIEW',
  'BOTH_ABSENT',
  'INTERRUPTED',
];

/** Sessions that no longer occupy their time slot. */
export const FREED_STATUSES: readonly SessionStatus[] = ['CANCELLED', 'RESCHEDULED'];

/** Missed sessions that entitle the learner to a replacement class. */
export const REPLACEABLE_STATUSES: readonly SessionStatus[] = ['USTAD_NO_SHOW', 'INTERRUPTED'];

export function isLive(status: SessionStatus): boolean {
  return LIVE_STATUSES.includes(status);
}

export type PresenceRole = 'USTAD' | 'STUDENT';

/**
 * Status while the room is open, from who is connected now. Once both parties
 * have been in the room together the class stays IN_PROGRESS until it is
 * finalized, so a dropped connection does not flip it back to waiting.
 */
export function liveStatus(
  connected: ReadonlySet<PresenceRole>,
  alreadyStarted: boolean,
): SessionStatus {
  if (alreadyStarted || (connected.has('USTAD') && connected.has('STUDENT'))) {
    return 'IN_PROGRESS';
  }
  if (connected.has('USTAD')) {
    return 'WAITING_FOR_STUDENT';
  }
  if (connected.has('STUDENT')) {
    return 'WAITING_FOR_USTAD';
  }
  return 'SCHEDULED';
}
