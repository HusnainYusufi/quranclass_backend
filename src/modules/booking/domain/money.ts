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
  /** Already returned to the payer: cash refunds plus value returned as credit. */
  readonly refundedMinor: number;
  readonly sessionCount: number;
  /** Newer periods are refunded first. */
  readonly sequence: number;
  /**
   * Cash that can still go back for this invoice: the part paid in cash
   * (not with class credit) minus cash refunds and pending refunds. Defaults
   * to the whole remaining balance.
   */
  readonly cashRoomMinor?: number;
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

export interface ReturnAllocation {
  readonly refunds: RefundAllocation[];
  readonly credits: RefundAllocation[];
}

/**
 * Splits a cash refund and a class-credit return over invoices, newest
 * period first. Cash never exceeds an invoice's cash room; credit uses what
 * is left of each invoice's balance after the cash.
 */
export function allocateReturns(
  refundMinor: number,
  creditMinor: number,
  periods: readonly PaidPeriod[],
): ReturnAllocation {
  const ordered = [...periods].sort((a, b) => b.sequence - a.sequence);
  const left = new Map(
    ordered.map((period) => [
      period.invoiceId,
      Math.max(0, period.totalMinor - period.refundedMinor),
    ]),
  );
  const refunds: RefundAllocation[] = [];
  let cash = refundMinor;
  for (const period of ordered) {
    if (cash <= 0) {
      break;
    }
    const balance = left.get(period.invoiceId) ?? 0;
    const room = Math.min(balance, Math.max(0, period.cashRoomMinor ?? balance));
    const amount = Math.min(cash, room);
    if (amount > 0) {
      refunds.push({ invoiceId: period.invoiceId, amountMinor: amount });
      left.set(period.invoiceId, balance - amount);
      cash -= amount;
    }
  }
  if (cash > 0) {
    throw new RangeError('The cash refund is more than was paid in cash.');
  }
  const credits: RefundAllocation[] = [];
  let credit = creditMinor;
  for (const period of ordered) {
    if (credit <= 0) {
      break;
    }
    const balance = left.get(period.invoiceId) ?? 0;
    const amount = Math.min(credit, balance);
    if (amount > 0) {
      credits.push({ invoiceId: period.invoiceId, amountMinor: amount });
      left.set(period.invoiceId, balance - amount);
      credit -= amount;
    }
  }
  if (credit > 0) {
    throw new RangeError('The return is more than was paid.');
  }
  return { refunds, credits };
}

/** Cash that can still be refunded across the booking's paid invoices. */
export function cashRefundableBalance(periods: readonly PaidPeriod[]): number {
  return periods.reduce((sum, period) => {
    const balance = Math.max(0, period.totalMinor - period.refundedMinor);
    return sum + Math.min(balance, Math.max(0, period.cashRoomMinor ?? balance));
  }, 0);
}

/**
 * The cancellation fee (`cancellation.feeBasisPoints`, PRD §20): a share of
 * the refund kept when the learner side cancels for a reason on their side.
 * Never when the Ustad asked or the reason is the Ustad's or the platform's.
 */
export function cancellationFee(
  refundMinor: number,
  feeBasisPoints: number,
  reason: CancellationReason,
  requestedByUstad: boolean,
): number {
  if (
    refundMinor <= 0 ||
    feeBasisPoints <= 0 ||
    requestedByUstad ||
    NO_NOTICE_REASONS.has(reason)
  ) {
    return 0;
  }
  const bp = Math.min(10_000, Math.max(0, Math.floor(feeBasisPoints)));
  return Math.floor((refundMinor * bp + 5_000) / 10_000);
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
