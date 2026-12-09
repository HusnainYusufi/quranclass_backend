import type { UserStatus } from '../../../generated/prisma/enums.js';

/**
 * Account closure and staff status rules (PRD §5, §20, §28). Pure, so the
 * policy is testable without a database.
 */

export interface ClosureFacts {
  /** Staff accounts are managed under Staff, never closed from Settings. */
  readonly isStaff: boolean;
  /** Ustads leave through the Ustad lifecycle, which reassigns their students. */
  readonly isUstad: boolean;
  /** Bookings and requests still running or awaiting payment. */
  readonly openBookings: number;
}

export type ClosureBlocker =
  | { readonly code: 'staff'; readonly count: null }
  | { readonly code: 'ustad'; readonly count: null }
  | { readonly code: 'open-bookings'; readonly count: number };

export function closureBlockers(facts: ClosureFacts): ClosureBlocker[] {
  const blockers: ClosureBlocker[] = [];
  if (facts.isStaff) {
    blockers.push({ code: 'staff', count: null });
  }
  if (facts.isUstad) {
    blockers.push({ code: 'ustad', count: null });
  }
  if (facts.openBookings > 0) {
    blockers.push({ code: 'open-bookings', count: facts.openBookings });
  }
  return blockers;
}

export type StaffAccountAction = 'suspend' | 'reactivate' | 'deactivate';

/** The states an account may be in for each staff action, and where it ends up. */
export const ACCOUNT_TRANSITIONS: Record<
  StaffAccountAction,
  { readonly from: readonly UserStatus[]; readonly to: UserStatus }
> = {
  suspend: { from: ['ACTIVE'], to: 'SUSPENDED' },
  reactivate: { from: ['SUSPENDED', 'DEACTIVATED'], to: 'ACTIVE' },
  deactivate: { from: ['ACTIVE', 'SUSPENDED'], to: 'DEACTIVATED' },
};

export function canTransition(action: StaffAccountAction, status: UserStatus): boolean {
  return ACCOUNT_TRANSITIONS[action].from.includes(status);
}
