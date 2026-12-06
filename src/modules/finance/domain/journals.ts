import type { JournalKind, LedgerAccount } from '../../../generated/prisma/enums.js';
import { assertMinor } from './money.js';

/** One ledger line. Debit is positive, credit is negative. */
export interface JournalLine {
  readonly account: LedgerAccount;
  readonly amountMinor: number;
  readonly teacherId?: string | null;
}

export interface JournalDraft {
  readonly kind: JournalKind;
  readonly referenceType: string;
  readonly referenceId: string;
  readonly memo: string;
  readonly currency: string;
  readonly lines: readonly JournalLine[];
}

/** Drops zero lines and checks the journal balances. Returns null when nothing is left to post. */
export function finalizeJournal(draft: JournalDraft): JournalDraft | null {
  const lines = draft.lines.filter((line) => line.amountMinor !== 0);
  for (const line of lines) {
    if (!Number.isSafeInteger(line.amountMinor)) {
      throw new RangeError(`Invalid ledger amount: ${line.amountMinor}`);
    }
    if ((line.account === 'TEACHER_PAYABLE') !== Boolean(line.teacherId)) {
      throw new Error('Teacher payable lines, and only they, carry a teacher ID.');
    }
  }
  const sum = lines.reduce((total, line) => total + line.amountMinor, 0);
  if (sum !== 0) {
    throw new Error(`Journal ${draft.kind}/${draft.referenceId} does not balance (${sum}).`);
  }
  return lines.length === 0 ? null : { ...draft, lines };
}

/** Payment verified: cash in, owed to the payer as classes until delivered. */
export function paymentReceivedJournal(input: {
  paymentId: string;
  amountMinor: number;
  currency: string;
  invoiceNumber: string;
}): JournalDraft | null {
  assertMinor(input.amountMinor);
  return finalizeJournal({
    kind: 'PAYMENT_RECEIVED',
    referenceType: 'payment',
    referenceId: input.paymentId,
    memo: `Payment for ${input.invoiceNumber}`,
    currency: input.currency,
    lines: [
      { account: 'PLATFORM_CASH', amountMinor: input.amountMinor },
      { account: 'DEFERRED_REVENUE', amountMinor: -input.amountMinor },
    ],
  });
}

/**
 * Eligible session delivered: the paid share leaves deferred revenue, the
 * Ustad is owed the net, the platform keeps the rest. When a discount made
 * the paid share smaller than the list share, platform revenue absorbs the
 * difference and may be debited.
 */
export function sessionEarnedJournal(input: {
  sessionId: string;
  teacherId: string;
  paidMinor: number;
  netMinor: number;
  currency: string;
}): JournalDraft | null {
  assertMinor(input.paidMinor);
  assertMinor(input.netMinor);
  return finalizeJournal({
    kind: 'SESSION_EARNED',
    referenceType: 'session',
    referenceId: input.sessionId,
    memo: 'Session delivered',
    currency: input.currency,
    lines: [
      { account: 'DEFERRED_REVENUE', amountMinor: input.paidMinor },
      { account: 'TEACHER_PAYABLE', amountMinor: -input.netMinor, teacherId: input.teacherId },
      { account: 'PLATFORM_REVENUE', amountMinor: -(input.paidMinor - input.netMinor) },
    ],
  });
}

/** Mirror image of an earlier journal's lines. */
export function reversalJournal(input: {
  kind: JournalKind;
  referenceType: string;
  referenceId: string;
  memo: string;
  currency: string;
  original: readonly JournalLine[];
}): JournalDraft | null {
  return finalizeJournal({
    kind: input.kind,
    referenceType: input.referenceType,
    referenceId: input.referenceId,
    memo: input.memo,
    currency: input.currency,
    lines: input.original.map((line) => ({
      account: line.account,
      amountMinor: -line.amountMinor,
      teacherId: line.teacherId ?? null,
    })),
  });
}

/** Withdrawal paid to the Ustad. */
export function payoutPaidJournal(input: {
  payoutId: string;
  teacherId: string;
  amountMinor: number;
  currency: string;
}): JournalDraft | null {
  assertMinor(input.amountMinor);
  return finalizeJournal({
    kind: 'PAYOUT_PAID',
    referenceType: 'payout',
    referenceId: input.payoutId,
    memo: 'Ustad payout',
    currency: input.currency,
    lines: [
      { account: 'TEACHER_PAYABLE', amountMinor: input.amountMinor, teacherId: input.teacherId },
      { account: 'PLATFORM_CASH', amountMinor: -input.amountMinor },
    ],
  });
}

/** Money returned to a payer for classes not delivered. */
export function refundPaidJournal(input: {
  refundId: string;
  amountMinor: number;
  currency: string;
  invoiceNumber: string;
}): JournalDraft | null {
  assertMinor(input.amountMinor);
  return finalizeJournal({
    kind: 'REFUND_PAID',
    referenceType: 'refund',
    referenceId: input.refundId,
    memo: `Refund on ${input.invoiceNumber}`,
    currency: input.currency,
    lines: [
      { account: 'DEFERRED_REVENUE', amountMinor: input.amountMinor },
      { account: 'PLATFORM_CASH', amountMinor: -input.amountMinor },
    ],
  });
}
