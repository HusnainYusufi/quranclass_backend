import type { CancellationReason } from '../../../generated/prisma/enums.js';

/**
 * One session's share of a period price. Integer division: the remainder
 * (less than one minor unit per session) stays with the platform.
 */
export function sessionShare(totalMinor: number, sessionCount: number): number {
  if (sessionCount <= 0) {
    return 0;
  }
  return Math.floor(totalMinor / sessionCount);
}

/** A paid invoice of the booking, with the classes its period covers. */
export interface PaidPeriod {
  readonly invoiceId: string;
  readonly totalMinor: number;
  readonly refundedMinor: number;
  readonly sessionCount: number;
  /** Newer periods are refunded first. */
  readonly sequence: number;
}

/** Money still refundable across the booking's paid invoices. */
export function refundableBalance(periods: readonly PaidPeriod[]): number {
  return periods.reduce(
    (sum, period) => sum + Math.max(0, period.totalMinor - period.refundedMinor),
    0,
  );
}

/**
 * Refund for paid classes that will not happen (PRD §20): the average paid
 * price per class × classes cancelled, never more than what is refundable.
 */
export function refundForCancelledSessions(
  cancelledSessions: number,
  periods: readonly PaidPeriod[],
): number {
  const sessions = periods.reduce((sum, period) => sum + period.sessionCount, 0);
  const paid = periods.reduce((sum, period) => sum + period.totalMinor, 0);
  if (cancelledSessions <= 0 || sessions === 0) {
    return 0;
  }
  const perSession = Math.floor(paid / sessions);
  return Math.min(perSession * cancelledSessions, refundableBalance(periods));
}

export interface RefundAllocation {
  readonly invoiceId: string;
  readonly amountMinor: number;
}

/** Splits a refund over invoices, newest period first, within each one's balance. */
export function allocateRefund(
  amountMinor: number,
  periods: readonly PaidPeriod[],
): RefundAllocation[] {
  const allocations: RefundAllocation[] = [];
  let left = amountMinor;
  for (const period of [...periods].sort((a, b) => b.sequence - a.sequence)) {
    if (left <= 0) {
      break;
    }
    const amount = Math.min(left, Math.max(0, period.totalMinor - period.refundedMinor));
    if (amount > 0) {
      allocations.push({ invoiceId: period.invoiceId, amountMinor: amount });
      left -= amount;
    }
  }
  return allocations;
}

/** Reasons where the learner is not at fault: no notice period applies. */
const NO_NOTICE_REASONS: ReadonlySet<CancellationReason> = new Set([
  'TEACHER_ISSUE',
  'QUALITY',
  'SAFEGUARDING',
]);

/**
 * From when classes are cancelled. Classes inside the notice period are
 * still due (PRD §20, `cancellation.noticeHours`), unless the Ustad asked for
 * the cancellation or the reason is on the Ustad's or the platform's side.
 */
export function cancellationCutoff(
  reason: CancellationReason,
  requestedByUstad: boolean,
  now: Date,
  noticeHours: number,
): Date {
  if (requestedByUstad || NO_NOTICE_REASONS.has(reason)) {
    return now;
  }
  return new Date(now.getTime() + noticeHours * 3_600_000);
}
