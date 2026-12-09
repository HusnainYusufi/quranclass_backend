import { describe, expect, it } from 'vitest';
import {
  adjustmentJournal,
  creditAppliedJournal,
  creditIssuedJournal,
  debitTotal,
  type JournalLine,
  paymentReceivedJournal,
  refundPaidJournal,
  sessionEarnedJournal,
  splitRefund,
} from './journals.js';

const sum = (lines: readonly JournalLine[]) => lines.reduce((t, l) => t + l.amountMinor, 0);
const balanceOf = (lines: readonly JournalLine[], account: JournalLine['account']) =>
  lines.filter((line) => line.account === account).reduce((t, l) => t + l.amountMinor, 0);

describe('refunds after delivery', () => {
  it('splits a refund between undelivered and delivered classes', () => {
    expect(splitRefund(10_000, 4_000)).toEqual({ deferredMinor: 4_000, deliveredMinor: 6_000 });
    expect(splitRefund(3_000, 4_000)).toEqual({ deferredMinor: 3_000, deliveredMinor: 0 });
    expect(splitRefund(3_000, -500)).toEqual({ deferredMinor: 0, deliveredMinor: 3_000 });
  });

  it('never drives deferred revenue negative across payment, delivery and refund', () => {
    // Paid 10,000 for 4 classes; 3 delivered (7,500 released); then a full refund.
    const journals = [
      paymentReceivedJournal({
        paymentId: 'p',
        amountMinor: 10_000,
        currency: 'PKR',
        invoiceNumber: 'INV',
      }),
      ...[1, 2, 3].map((n) =>
        sessionEarnedJournal({
          sessionId: `s${n}`,
          teacherId: 't',
          paidMinor: 2_500,
          netMinor: 2_000,
          currency: 'PKR',
        }),
      ),
    ];
    const before = journals.flatMap((journal) => journal?.lines ?? []);
    const deferredAvailable = -balanceOf(before, 'DEFERRED_REVENUE');
    expect(deferredAvailable).toBe(2_500);
    const split = splitRefund(10_000, deferredAvailable);
    const refund = refundPaidJournal({
      refundId: 'r',
      amountMinor: 10_000,
      currency: 'PKR',
      invoiceNumber: 'INV',
      deliveredMinor: split.deliveredMinor,
    });
    const lines = [...before, ...(refund?.lines ?? [])];
    expect(sum(refund?.lines ?? [])).toBe(0);
    expect(balanceOf(lines, 'DEFERRED_REVENUE')).toBe(0);
    expect(balanceOf(lines, 'PLATFORM_CASH')).toBe(0);
    // The Ustad keeps 6,000 owed; platform revenue absorbed the delivered share.
    expect(balanceOf(lines, 'TEACHER_PAYABLE')).toBe(-6_000);
    expect(balanceOf(lines, 'PLATFORM_REVENUE')).toBe(6_000);
  });

  it('refuses a delivered share larger than the refund', () => {
    expect(() =>
      refundPaidJournal({
        refundId: 'r',
        amountMinor: 1,
        currency: 'PKR',
        invoiceNumber: 'INV',
        deliveredMinor: 2,
      }),
    ).toThrow(RangeError);
  });
});

describe('class credit', () => {
  it('moves value from deferred revenue to credit and back when used', () => {
    const issued = creditIssuedJournal({
      creditEntryId: 'c1',
      amountMinor: 2_500,
      currency: 'PKR',
      memo: 'Class not delivered',
    });
    const applied = creditAppliedJournal({
      creditEntryId: 'c2',
      amountMinor: 2_500,
      currency: 'PKR',
      invoiceNumber: 'INV-2',
    });
    const lines = [...(issued?.lines ?? []), ...(applied?.lines ?? [])];
    expect(sum(issued?.lines ?? [])).toBe(0);
    expect(sum(applied?.lines ?? [])).toBe(0);
    expect(balanceOf(lines, 'CUSTOMER_CREDIT')).toBe(0);
    expect(balanceOf(lines, 'DEFERRED_REVENUE')).toBe(0);
    expect(issued?.kind).toBe('CREDIT_ISSUED');
    expect(applied?.kind).toBe('CREDIT_APPLIED');
  });
});

describe('adjustments', () => {
  it('posts a clawback against the Ustad payable and platform revenue', () => {
    const journal = adjustmentJournal({
      adjustmentId: 'a',
      currency: 'PKR',
      memo: 'Overpaid class',
      draft: { kind: 'TEACHER_CLAWBACK', teacherId: 't', amountMinor: 1_500 },
    });
    expect(journal.kind).toBe('ADJUSTMENT');
    expect(sum(journal.lines)).toBe(0);
    expect(balanceOf(journal.lines, 'TEACHER_PAYABLE')).toBe(1_500);
    expect(journal.lines.find((l) => l.account === 'TEACHER_PAYABLE')?.teacherId).toBe('t');
  });

  it('posts Ustad and payer credits from platform revenue', () => {
    const ustad = adjustmentJournal({
      adjustmentId: 'a',
      currency: 'PKR',
      memo: 'Missed earning',
      draft: { kind: 'TEACHER_CREDIT', teacherId: 't', amountMinor: 900 },
    });
    expect(balanceOf(ustad.lines, 'TEACHER_PAYABLE')).toBe(-900);
    const payer = adjustmentJournal({
      adjustmentId: 'b',
      currency: 'PKR',
      memo: 'Goodwill',
      draft: { kind: 'PAYER_CREDIT', amountMinor: 700 },
    });
    expect(balanceOf(payer.lines, 'CUSTOMER_CREDIT')).toBe(-700);
    expect(balanceOf(payer.lines, 'PLATFORM_REVENUE')).toBe(700);
  });

  it('accepts balanced corrections between platform accounts only', () => {
    const lines: JournalLine[] = [
      { account: 'PLATFORM_REVENUE', amountMinor: 400 },
      { account: 'DEFERRED_REVENUE', amountMinor: -400 },
    ];
    const journal = adjustmentJournal({
      adjustmentId: 'c',
      currency: 'PKR',
      memo: 'Reclass',
      draft: { kind: 'CORRECTION', lines },
    });
    expect(debitTotal(journal.lines)).toBe(400);
    expect(() =>
      adjustmentJournal({
        adjustmentId: 'c',
        currency: 'PKR',
        memo: 'x',
        draft: {
          kind: 'CORRECTION',
          lines: [
            { account: 'CUSTOMER_CREDIT', amountMinor: 1 },
            { account: 'PLATFORM_CASH', amountMinor: -1 },
          ],
        },
      }),
    ).toThrow(/cannot post/);
    expect(() =>
      adjustmentJournal({
        adjustmentId: 'c',
        currency: 'PKR',
        memo: 'x',
        draft: { kind: 'CORRECTION', lines: [{ account: 'PLATFORM_CASH', amountMinor: 5 }] },
      }),
    ).toThrow(/does not balance/);
    expect(() =>
      adjustmentJournal({
        adjustmentId: 'c',
        currency: 'PKR',
        memo: 'x',
        draft: { kind: 'TEACHER_CREDIT', teacherId: 't', amountMinor: 0 },
      }),
    ).toThrow(RangeError);
  });
});
