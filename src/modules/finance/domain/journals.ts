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

/**
 * How a refund splits between money still held for undelivered classes
 * (deferred revenue) and money for classes already delivered, which the
 * platform's revenue absorbs. The Ustad keeps their earning unless finance
 * approves a clawback adjustment.
 */
export function splitRefund(
  amountMinor: number,
  deferredAvailableMinor: number,
): { deferredMinor: number; deliveredMinor: number } {
  assertMinor(amountMinor);
  const deferredMinor = Math.min(amountMinor, Math.max(0, deferredAvailableMinor));
  return { deferredMinor, deliveredMinor: amountMinor - deferredMinor };
}

/**
 * Money returned to a payer. The undelivered share leaves deferred revenue;
 * a share for classes already delivered (`deliveredMinor`) is charged to
 * platform revenue so deferred revenue never goes negative.
 */
export function refundPaidJournal(input: {
  refundId: string;
  amountMinor: number;
  currency: string;
  invoiceNumber: string;
  deliveredMinor?: number;
}): JournalDraft | null {
  assertMinor(input.amountMinor);
  const delivered = input.deliveredMinor ?? 0;
  assertMinor(delivered);
  if (delivered > input.amountMinor) {
    throw new RangeError('The delivered share cannot exceed the refund.');
  }
  return finalizeJournal({
    kind: 'REFUND_PAID',
    referenceType: 'refund',
    referenceId: input.refundId,
    memo: `Refund on ${input.invoiceNumber}`,
    currency: input.currency,
    lines: [
      { account: 'DEFERRED_REVENUE', amountMinor: input.amountMinor - delivered },
      { account: 'PLATFORM_REVENUE', amountMinor: delivered },
      { account: 'PLATFORM_CASH', amountMinor: -input.amountMinor },
    ],
  });
}

/**
 * Paid value returned to the payer as class credit: it leaves deferred
 * revenue (classes that will not happen) and becomes credit the platform owes.
 */
export function creditIssuedJournal(input: {
  creditEntryId: string;
  amountMinor: number;
  currency: string;
  memo: string;
}): JournalDraft | null {
  assertMinor(input.amountMinor);
  return finalizeJournal({
    kind: 'CREDIT_ISSUED',
    referenceType: 'credit_entry',
    referenceId: input.creditEntryId,
    memo: input.memo.slice(0, 500),
    currency: input.currency,
    lines: [
      { account: 'DEFERRED_REVENUE', amountMinor: input.amountMinor },
      { account: 'CUSTOMER_CREDIT', amountMinor: -input.amountMinor },
    ],
  });
}

/** Class credit used towards an invoice: it becomes deferred revenue like a payment. */
export function creditAppliedJournal(input: {
  creditEntryId: string;
  amountMinor: number;
  currency: string;
  invoiceNumber: string;
}): JournalDraft | null {
  assertMinor(input.amountMinor);
  return finalizeJournal({
    kind: 'CREDIT_APPLIED',
    referenceType: 'credit_entry',
    referenceId: input.creditEntryId,
    memo: `Credit used on ${input.invoiceNumber}`,
    currency: input.currency,
    lines: [
      { account: 'CUSTOMER_CREDIT', amountMinor: input.amountMinor },
      { account: 'DEFERRED_REVENUE', amountMinor: -input.amountMinor },
    ],
  });
}

/** Accounts a CORRECTION may touch: never a sub-ledger (Ustad payable, payer credit). */
export const CORRECTION_ACCOUNTS: readonly LedgerAccount[] = [
  'PLATFORM_CASH',
  'DEFERRED_REVENUE',
  'PLATFORM_REVENUE',
  'REFUNDS_PAYABLE',
];

export type AdjustmentDraft =
  | {
      readonly kind: 'TEACHER_CLAWBACK' | 'TEACHER_CREDIT';
      readonly teacherId: string;
      readonly amountMinor: number;
    }
  | { readonly kind: 'PAYER_CREDIT'; readonly amountMinor: number }
  | { readonly kind: 'CORRECTION'; readonly lines: readonly JournalLine[] };

/**
 * An approved adjustment (PRD §9, AC-26). A clawback lowers what the platform
 * owes the Ustad (debit payable, credit revenue); a credit raises it; a payer
 * credit is goodwill paid from revenue; a correction posts its own balanced
 * lines between platform accounts.
 */
export function adjustmentJournal(input: {
  adjustmentId: string;
  currency: string;
  memo: string;
  draft: AdjustmentDraft;
}): JournalDraft {
  const { draft } = input;
  let lines: JournalLine[];
  switch (draft.kind) {
    case 'TEACHER_CLAWBACK':
      assertPositive(draft.amountMinor);
      lines = [
        { account: 'TEACHER_PAYABLE', amountMinor: draft.amountMinor, teacherId: draft.teacherId },
        { account: 'PLATFORM_REVENUE', amountMinor: -draft.amountMinor },
      ];
      break;
    case 'TEACHER_CREDIT':
      assertPositive(draft.amountMinor);
      lines = [
        { account: 'PLATFORM_REVENUE', amountMinor: draft.amountMinor },
        { account: 'TEACHER_PAYABLE', amountMinor: -draft.amountMinor, teacherId: draft.teacherId },
      ];
      break;
    case 'PAYER_CREDIT':
      assertPositive(draft.amountMinor);
      lines = [
        { account: 'PLATFORM_REVENUE', amountMinor: draft.amountMinor },
        { account: 'CUSTOMER_CREDIT', amountMinor: -draft.amountMinor },
      ];
      break;
    case 'CORRECTION':
      for (const line of draft.lines) {
        if (!CORRECTION_ACCOUNTS.includes(line.account) || line.teacherId) {
          throw new RangeError(`A correction cannot post to ${line.account}.`);
        }
      }
      lines = draft.lines.map((line) => ({ account: line.account, amountMinor: line.amountMinor }));
      break;
  }
  const journal = finalizeJournal({
    kind: 'ADJUSTMENT',
    referenceType: 'adjustment',
    referenceId: input.adjustmentId,
    memo: input.memo.slice(0, 500),
    currency: input.currency,
    lines,
  });
  if (!journal) {
    throw new RangeError('An adjustment must move money.');
  }
  return journal;
}

/** Total of the debit side of balanced lines: the size of a correction. */
export function debitTotal(lines: readonly JournalLine[]): number {
  return lines.reduce((sum, line) => sum + Math.max(0, line.amountMinor), 0);
}

function assertPositive(amountMinor: number): void {
  assertMinor(amountMinor);
  if (amountMinor <= 0) {
    throw new RangeError('An adjustment amount must be positive.');
  }
}
