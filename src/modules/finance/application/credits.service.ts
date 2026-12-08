import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { toPage } from '../../../common/http/pagination.js';
import type { CreditEntryKind } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import {
  PAYABLE_STATUSES,
  REFUNDABLE_STATUSES,
  returnableMinor,
  statusAfterRefund,
} from '../domain/invoice-rules.js';
import { creditAppliedJournal, creditIssuedJournal } from '../domain/journals.js';
import type { CreditAccountView, CreditEntryView, CreditListQuery } from '../finance.contracts.js';
import { LedgerWriter } from '../infrastructure/ledger.writer.js';

/** A grant of class credit to a payer. */
export interface NewCredit {
  readonly payerId: string;
  readonly amountMinor: number;
  readonly kind: Exclude<CreditEntryKind, 'APPLIED'>;
  /** Idempotency: a second grant with the same key does nothing. */
  readonly referenceKey: string;
  /**
   * The paid invoice the value comes back from. Its returnable balance is
   * checked and reduced, and the value leaves deferred revenue. Omitted only
   * for GOODWILL, which an approved adjustment journal already posted.
   */
  readonly invoiceId: string | null;
  readonly sessionId?: string | null;
  readonly cancellationRequestId?: string | null;
  readonly adjustmentId?: string | null;
  readonly note: string;
  readonly createdById: string | null;
}

const CURRENCY = 'PKR';

/**
 * Class credit (PRD §20 "refund or credit"). Credit is append-only: grants
 * add, uses subtract, the balance is the sum. Credit comes back from a paid
 * invoice (cancellation, a class the Ustad missed, classes lapsed before late
 * verification, money paid after a booking was released) or from an
 * approved goodwill adjustment, and pays later invoices.
 */
@Injectable()
export class CreditsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerWriter,
    private readonly events: EventBus,
    private readonly audit: AuditFacade,
  ) {}

  async balance(payerId: string, tx?: Tx): Promise<number> {
    const result = await (tx ?? this.prisma).creditEntry.aggregate({
      where: { payerId, currency: CURRENCY },
      _sum: { amountMinor: true },
    });
    return result._sum.amountMinor ?? 0;
  }

  /** In the caller's transaction. Returns the entry ID, or null when the key was already used. */
  async issue(tx: Tx, input: NewCredit): Promise<string | null> {
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new InvalidInputError('credit-amount-invalid', 'The credit amount must be positive.');
    }
    const existing = await tx.creditEntry.findUnique({
      where: { referenceKey: input.referenceKey },
      select: { id: true },
    });
    if (existing) {
      return null;
    }
    let invoiceNumber: string | null = null;
    if (input.invoiceId) {
      await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${input.invoiceId}::uuid FOR UPDATE`;
      const invoice = await tx.invoice.findUnique({ where: { id: input.invoiceId } });
      if (!invoice || invoice.payerId !== input.payerId) {
        throw new NotFoundError('invoice-not-found', 'The invoice does not exist.');
      }
      if (!REFUNDABLE_STATUSES.includes(invoice.status)) {
        throw new InvalidStateError(
          'invoice-not-refundable',
          'Only a paid invoice can be credited back.',
          { status: invoice.status },
        );
      }
      const pending = await tx.refund.aggregate({
        where: { invoiceId: invoice.id, status: 'PENDING' },
        _sum: { amountMinor: true },
      });
      const room = returnableMinor(invoice, pending._sum.amountMinor ?? 0);
      if (input.amountMinor > room) {
        throw new InvalidInputError(
          'credit-exceeds-paid',
          'The credit is more than can still be returned from this invoice.',
          { returnableMinor: room },
        );
      }
      const creditReturnedMinor = invoice.creditReturnedMinor + input.amountMinor;
      await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          creditReturnedMinor,
          status: statusAfterRefund(
            invoice.totalMinor,
            invoice.refundedMinor + creditReturnedMinor,
          ),
        },
      });
      invoiceNumber = invoice.number;
    } else if (input.kind !== 'GOODWILL') {
      throw new InvalidInputError('credit-source-missing', 'Credit must come from an invoice.');
    }
    const entry = await tx.creditEntry.create({
      data: {
        payerId: input.payerId,
        amountMinor: input.amountMinor,
        currency: CURRENCY,
        kind: input.kind,
        referenceKey: input.referenceKey,
        invoiceId: input.invoiceId,
        sessionId: input.sessionId ?? null,
        cancellationRequestId: input.cancellationRequestId ?? null,
        adjustmentId: input.adjustmentId ?? null,
        note: input.note.slice(0, 1000),
        createdById: input.createdById,
      },
    });
    if (input.invoiceId) {
      await this.ledger.post(
        tx,
        creditIssuedJournal({
          creditEntryId: entry.id,
          amountMinor: input.amountMinor,
          currency: CURRENCY,
          memo: `Class credit (${input.kind.toLowerCase().replaceAll('_', ' ')}) from ${invoiceNumber ?? 'invoice'}`,
        }),
        input.createdById,
      );
    }
    await this.events.publish(tx, 'credit.issued', {
      creditEntryId: entry.id,
      payerId: input.payerId,
      amountMinor: input.amountMinor,
      kind: input.kind,
      invoiceId: input.invoiceId,
    });
    await this.audit.record(
      {
        actorId: input.createdById,
        action: 'credit.issued',
        entityType: 'credit_entry',
        entityId: entry.id,
        metadata: {
          payerId: input.payerId,
          amountMinor: input.amountMinor,
          kind: input.kind,
          invoiceId: input.invoiceId,
          referenceKey: input.referenceKey,
        },
      },
      tx,
    );
    return entry.id;
  }

  /**
   * `POST /invoices/:id/apply-credit`: the payer uses class credit on an
   * unpaid invoice. Uses as much as covers what is due; a fully covered
   * invoice is paid at once and the booking moves on as after a payment.
   */
  async apply(actor: Actor, invoiceId: string): Promise<{ appliedMinor: number }> {
    return this.prisma.$transaction(async (tx) => {
      // One credit use per payer at a time, so concurrent uses cannot overspend.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`credit:${actor.userId}`}))`;
      await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId}::uuid FOR UPDATE`;
      const invoice = await tx.invoice.findUnique({ where: { id: invoiceId } });
      if (!invoice || invoice.payerId !== actor.userId) {
        throw new NotFoundError('invoice-not-found', 'The invoice does not exist.');
      }
      if (!PAYABLE_STATUSES.includes(invoice.status)) {
        throw new InvalidStateError('invoice-not-payable', 'This invoice cannot be paid.', {
          status: invoice.status,
        });
      }
      const due = invoice.totalMinor - invoice.creditAppliedMinor;
      const balance = await this.balance(actor.userId, tx);
      const amount = Math.min(balance, due);
      if (amount <= 0) {
        throw new InvalidStateError('no-credit-available', 'You have no class credit to use.', {
          balanceMinor: balance,
        });
      }
      const entry = await tx.creditEntry.create({
        data: {
          payerId: actor.userId,
          amountMinor: -amount,
          currency: CURRENCY,
          kind: 'APPLIED',
          referenceKey: `apply/${invoice.id}/${invoice.creditAppliedMinor}`,
          invoiceId: invoice.id,
          note: `Used on ${invoice.number}`,
          createdById: actor.userId,
        },
      });
      const creditAppliedMinor = invoice.creditAppliedMinor + amount;
      const paid = creditAppliedMinor >= invoice.totalMinor;
      const now = new Date();
      const { count } = await tx.invoice.updateMany({
        where: { id: invoice.id, status: { in: [...PAYABLE_STATUSES] } },
        data: { creditAppliedMinor, ...(paid ? { status: 'PAID', paidAt: now } : {}) },
      });
      if (count === 0) {
        throw new ConflictError('invoice-changed', 'The invoice changed meanwhile. Reload it.');
      }
      await this.ledger.post(
        tx,
        creditAppliedJournal({
          creditEntryId: entry.id,
          amountMinor: amount,
          currency: invoice.currency,
          invoiceNumber: invoice.number,
        }),
        actor.userId,
      );
      if (paid) {
        await this.events.publish(tx, 'invoice.paid', {
          invoiceId: invoice.id,
          payerId: invoice.payerId,
          bookingId: invoice.bookingId,
          periodId: invoice.periodId,
          paymentId: null,
        });
      }
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'credit.applied',
          entityType: 'invoice',
          entityId: invoice.id,
          metadata: { amountMinor: amount, creditEntryId: entry.id, paid },
        },
        tx,
      );
      return { appliedMinor: amount };
    });
  }

  listMine(actor: Actor, query: CreditListQuery): Promise<CreditAccountView> {
    return this.account(actor.userId, query);
  }

  async account(payerId: string, query: CreditListQuery): Promise<CreditAccountView> {
    const [balanceMinor, rows] = await Promise.all([
      this.balance(payerId),
      this.prisma.creditEntry.findMany({
        where: { payerId, ...(query.cursor ? { id: { lt: query.cursor } } : {}) },
        orderBy: { id: 'desc' },
        take: query.limit + 1,
      }),
    ]);
    const page = toPage(rows, query.limit);
    const invoiceIds = [
      ...new Set(page.items.map((row) => row.invoiceId).filter((id): id is string => !!id)),
    ];
    const invoices = invoiceIds.length
      ? await this.prisma.invoice.findMany({
          where: { id: { in: invoiceIds } },
          select: { id: true, number: true },
        })
      : [];
    const numbers = new Map(invoices.map((invoice) => [invoice.id, invoice.number]));
    return {
      payerId,
      currency: CURRENCY,
      balanceMinor,
      items: page.items.map((row): CreditEntryView => ({
        id: row.id,
        amountMinor: row.amountMinor,
        currency: row.currency,
        kind: row.kind,
        invoiceId: row.invoiceId,
        invoiceNumber: row.invoiceId ? (numbers.get(row.invoiceId) ?? null) : null,
        sessionId: row.sessionId,
        note: row.note,
        createdAt: row.createdAt.toISOString(),
      })),
      nextCursor: page.nextCursor,
    };
  }
}
