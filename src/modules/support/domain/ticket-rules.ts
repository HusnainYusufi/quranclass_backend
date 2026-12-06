import type {
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../../../generated/prisma/enums.js';

/**
 * Support ticket rules (PRD §22). Plain functions so they can be unit tested
 * without the database.
 */

/** Child-safety reports always start as urgent; everything else starts normal. */
export function defaultPriority(category: TicketCategory): TicketPriority {
  return category === 'CHILD_SAFETY' ? 'URGENT' : 'NORMAL';
}

/** Child-safety tickets are restricted to staff with support.safeguarding. */
export function isSafeguarding(category: TicketCategory): boolean {
  return category === 'CHILD_SAFETY';
}

/** A closed ticket is final for the requester; they open a new one instead. */
export function requesterCanReply(status: TicketStatus): boolean {
  return status !== 'CLOSED';
}

/**
 * Status after the requester writes: a resolved ticket reopens, a ticket that
 * was waiting on them goes back to the team.
 */
export function statusAfterRequesterReply(status: TicketStatus): TicketStatus {
  switch (status) {
    case 'RESOLVED':
      return 'OPEN';
    case 'WAITING_ON_REQUESTER':
      return 'IN_PROGRESS';
    default:
      return status;
  }
}

/**
 * Status after staff write. A reply to the requester waits on them; an
 * internal note only marks an untouched ticket as being worked on.
 */
export function statusAfterStaffMessage(status: TicketStatus, internal: boolean): TicketStatus {
  if (status === 'CLOSED' || status === 'RESOLVED') {
    return status;
  }
  if (internal) {
    return status === 'OPEN' ? 'IN_PROGRESS' : status;
  }
  return 'WAITING_ON_REQUESTER';
}

/** `resolvedAt` follows the status: set when it becomes RESOLVED or CLOSED, cleared on reopen. */
export function resolvedAtFor(status: TicketStatus, current: Date | null, now: Date): Date | null {
  if (status === 'RESOLVED' || status === 'CLOSED') {
    return current ?? now;
  }
  return null;
}
