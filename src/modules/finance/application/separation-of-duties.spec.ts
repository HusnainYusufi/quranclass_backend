import { describe, expect, it, vi } from 'vitest';
import type { Actor } from '../../../common/auth/principal.js';
import type { Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { PaymentsUseCases } from './payments.use-cases.js';
import { RefundsUseCases } from './refunds.use-cases.js';

/**
 * Finance staff never decide money that is their own: no verifying or
 * rejecting their own payment, no creating or paying a refund on an invoice
 * they paid. Only the collaborators these checks use are provided; each test
 * stops right after the check.
 */

const STAFF = 'u-finance';
const OTHER = 'u-payer';
const actor = { userId: STAFF, isStaff: true } as Actor;
const pastTheCheck = new Error('past the check');

function payments(payerId: string) {
  const useCases = Object.create(PaymentsUseCases.prototype) as PaymentsUseCases;
  const prisma = {
    payment: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'p1',
        payerId,
        invoiceId: 'i1',
        status: 'PENDING_VERIFICATION',
      }),
    },
    invoice: { findUniqueOrThrow: vi.fn().mockRejectedValue(pastTheCheck) },
  };
  Object.assign(useCases, { prisma });
  return useCases;
}

function refunds(payerId: string) {
  const useCases = Object.create(RefundsUseCases.prototype) as RefundsUseCases;
  const invoice = { id: 'i1', payerId, status: 'PAID', totalMinor: 1000 };
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    invoice: {
      findUnique: vi.fn().mockResolvedValue(invoice),
      findUniqueOrThrow: vi.fn().mockResolvedValue(invoice),
    },
    refund: {
      findUnique: vi.fn().mockResolvedValue({ id: 'r1', invoiceId: 'i1', status: 'PENDING' }),
      aggregate: vi.fn().mockRejectedValue(pastTheCheck),
    },
  };
  const deferred = { forInvoice: vi.fn().mockRejectedValue(pastTheCheck) };
  const prisma = { $transaction: (fn: (t: unknown) => Promise<unknown>) => fn(tx) };
  Object.assign(useCases, { prisma, deferred });
  return { useCases, tx: tx as unknown as Tx };
}

const body = { receivedAmountMinor: 1000, statementRef: 'ref' } as Parameters<
  PaymentsUseCases['verify']
>[2];
const newRefund = {
  invoiceId: 'i1',
  cancellationRequestId: null,
  amountMinor: 100,
  reason: 'test',
  createdById: STAFF,
};

describe('PaymentsUseCases separation of duties', () => {
  it('refuses to verify the staff member’s own payment', async () => {
    await expect(payments(STAFF).verify(actor, 'p1', body)).rejects.toMatchObject({
      kind: 'forbidden',
      code: 'own-payment',
    });
  });

  it('refuses to reject the staff member’s own payment', async () => {
    await expect(payments(STAFF).reject(actor, 'p1', 'no')).rejects.toMatchObject({
      code: 'own-payment',
    });
  });

  it('lets staff decide someone else’s payment', async () => {
    await expect(payments(OTHER).verify(actor, 'p1', body)).rejects.toBe(pastTheCheck);
    await expect(payments(OTHER).reject(actor, 'p1', 'no')).rejects.toBe(pastTheCheck);
  });
});

describe('RefundsUseCases separation of duties', () => {
  it('refuses a refund created by the invoice’s payer', async () => {
    const { useCases, tx } = refunds(STAFF);
    await expect(useCases.create(tx, newRefund)).rejects.toMatchObject({
      kind: 'forbidden',
      code: 'own-refund',
    });
  });

  it('refuses to mark paid a refund on the staff member’s own invoice', async () => {
    const { useCases } = refunds(STAFF);
    await expect(useCases.markPaid(actor, 'r1', { method: 'BANK' } as never)).rejects.toMatchObject(
      { code: 'own-refund' },
    );
  });

  it('lets staff refund someone else’s invoice', async () => {
    const { useCases, tx } = refunds(OTHER);
    await expect(useCases.create(tx, newRefund)).rejects.toBe(pastTheCheck);
    await expect(useCases.markPaid(actor, 'r1', { method: 'BANK' } as never)).rejects.toBe(
      pastTheCheck,
    );
  });
});
