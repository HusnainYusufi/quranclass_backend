import { describe, expect, it } from 'vitest';
import {
  finalizeJournal,
  paymentReceivedJournal,
  payoutPaidJournal,
  refundPaidJournal,
  reversalJournal,
  sessionEarnedJournal,
} from './journals.js';

const sum = (lines: readonly { amountMinor: number }[]) =>
  lines.reduce((total, line) => total + line.amountMinor, 0);

describe('ledger journals (ARCHITECTURE §5.6)', () => {
  it('posts a verified payment as cash against deferred revenue', () => {
    const journal = paymentReceivedJournal({
      paymentId: 'p',
      amountMinor: 600_000,
      currency: 'PKR',
      invoiceNumber: 'INV-2026-000001',
    });
    expect(journal?.lines).toEqual([
      { account: 'PLATFORM_CASH', amountMinor: 600_000 },
      { account: 'DEFERRED_REVENUE', amountMinor: -600_000 },
    ]);
  });

  it('splits a delivered session between the Ustad and the platform', () => {
    const journal = sessionEarnedJournal({
      sessionId: 's',
      teacherId: 't',
      paidMinor: 30_000,
      netMinor: 24_000,
      currency: 'PKR',
    });
    expect(journal?.lines).toEqual([
      { account: 'DEFERRED_REVENUE', amountMinor: 30_000 },
      { account: 'TEACHER_PAYABLE', amountMinor: -24_000, teacherId: 't' },
      { account: 'PLATFORM_REVENUE', amountMinor: -6000 },
    ]);
  });

  it('debits platform revenue when a discount paid for the Ustad share', () => {
    // List share 30,000 (net 24,000) but the payer paid only 15,000 after a coupon.
    const journal = sessionEarnedJournal({
      sessionId: 's',
      teacherId: 't',
      paidMinor: 15_000,
      netMinor: 24_000,
      currency: 'PKR',
    });
    expect(sum(journal?.lines ?? [])).toBe(0);
    expect(journal?.lines.find((line) => line.account === 'PLATFORM_REVENUE')?.amountMinor).toBe(
      9000,
    );
  });

  it('posts nothing for a free trial', () => {
    expect(
      sessionEarnedJournal({
        sessionId: 's',
        teacherId: 't',
        paidMinor: 0,
        netMinor: 0,
        currency: 'PKR',
      }),
    ).toBeNull();
  });

  it('reverses exactly', () => {
    const original = sessionEarnedJournal({
      sessionId: 's',
      teacherId: 't',
      paidMinor: 30_000,
      netMinor: 24_000,
      currency: 'PKR',
    });
    const reversal = reversalJournal({
      kind: 'EARNING_REVERSED',
      referenceType: 'earning',
      referenceId: 'e',
      memo: 'Dispute',
      currency: 'PKR',
      original: original?.lines ?? [],
    });
    expect(reversal?.lines.map((line) => line.amountMinor)).toEqual([-30_000, 24_000, 6000]);
  });

  it('balances payouts and refunds', () => {
    for (const journal of [
      payoutPaidJournal({ payoutId: 'p', teacherId: 't', amountMinor: 50_000, currency: 'PKR' }),
      refundPaidJournal({ refundId: 'r', amountMinor: 1, currency: 'PKR', invoiceNumber: 'INV' }),
    ]) {
      expect(sum(journal?.lines ?? [])).toBe(0);
    }
  });

  it('refuses unbalanced or malformed journals', () => {
    const base = {
      kind: 'ADJUSTMENT' as const,
      referenceType: 'x',
      referenceId: 'y',
      memo: '',
      currency: 'PKR',
    };
    expect(() =>
      finalizeJournal({ ...base, lines: [{ account: 'PLATFORM_CASH', amountMinor: 1 }] }),
    ).toThrow(/does not balance/);
    expect(() =>
      finalizeJournal({
        ...base,
        lines: [
          { account: 'TEACHER_PAYABLE', amountMinor: 1 },
          { account: 'PLATFORM_CASH', amountMinor: -1 },
        ],
      }),
    ).toThrow(/teacher ID/);
  });
});
