import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  ForbiddenError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade } from '../../identity/index.js';
import {
  cashRefundableMinor,
  REFUNDABLE_STATUSES,
  statusAfterRefund,
} from '../domain/invoice-rules.js';
import { refundPaidJournal, splitRefund } from '../domain/journals.js';
import type { MarkRefundPaidBody, RefundListQuery, RefundView } from '../finance.contracts.js';
import { LedgerWriter } from '../infrastructure/ledger.writer.js';
import { DeferredRevenue } from './deferred-revenue.js';
import { toRefundView } from './views.js';

const withInvoice = {
  invoice: { select: { number: true, payerId: true } },
} satisfies Prisma.RefundInclude;

export interface NewRefund {
  readonly invoiceId: string;
  readonly cancellationRequestId: string | null;
  readonly amountMinor: number;
  readonly reason: string;
  readonly createdById: string;
}

/**
 * Separation of duties: staff never create or pay out a refund on an invoice
 * they paid themselves.
 */
function assertNotOwnRefund(staffUserId: string, payerId: string): void {
  if (staffUserId === payerId) {
    throw new ForbiddenError(
      'own-refund',
      'You cannot refund your own invoice. Ask another finance colleague.',
    );
  }
}

/** Money returned to payers (PRD §20). Created PENDING, then marked paid by finance. */
@Injectable()
export class RefundsUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerWriter,
    private readonly events: EventBus,
    private readonly audit: AuditFacade,
    private readonly deferred: DeferredRevenue,
    private readonly identity: IdentityFacade,
  ) {}

  /**
   * In the caller's transaction. The invoice row is locked so refunds never
   * exceed what was paid in cash (credit used on the invoice goes back as
   * credit, not cash).
   */
  async create(tx: Tx, input: NewRefund): Promise<string> {
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new InvalidInputError('refund-amount-invalid', 'The refund amount must be positive.');
    }
    await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${input.invoiceId}::uuid FOR UPDATE`;
    const invoice = await tx.invoice.findUnique({ where: { id: input.invoiceId } });
    if (!invoice) {
      throw new NotFoundError('invoice-not-found', 'The invoice does not exist.');
    }
    assertNotOwnRefund(input.createdById, invoice.payerId);
    if (!REFUNDABLE_STATUSES.includes(invoice.status)) {
      throw new InvalidStateError(
        'invoice-not-refundable',
        'Only a paid invoice can be refunded.',
        {
          status: invoice.status,
        },
      );
    }
    const pending = await tx.refund.aggregate({
      where: { invoiceId: invoice.id, status: 'PENDING' },
      _sum: { amountMinor: true },
    });
    const room = cashRefundableMinor(invoice, pending._sum.amountMinor ?? 0);
    if (input.amountMinor > room) {
      throw new InvalidInputError(
        'refund-exceeds-paid',
        'The refund is more than can be refunded.',
        {
          refundableMinor: room,
        },
      );
    }
    const refund = await tx.refund.create({
      data: {
        invoiceId: invoice.id,
        cancellationRequestId: input.cancellationRequestId,
        amountMinor: input.amountMinor,
        currency: invoice.currency,
        reason: input.reason,
        createdById: input.createdById,
      },
    });
    await this.record(input.createdById, 'refund.created', refund.id, tx, {
      invoiceId: invoice.id,
      amountMinor: input.amountMinor,
      cancellationRequestId: input.cancellationRequestId,
    });
    return refund.id;
  }

  /** A refund staff decide directly, for example after a dispute. */
  async createManual(
    actor: Actor,
    body: { invoiceId: string; amountMinor: number; reason: string },
  ): Promise<RefundView> {
    const id = await this.prisma.$transaction((tx) =>
      this.create(tx, { ...body, cancellationRequestId: null, createdById: actor.userId }),
    );
    return this.get(id);
  }

  async list(query: RefundListQuery): Promise<Page<RefundView>> {
    const rows = await this.prisma.refund.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.q
          ? {
              OR: [
                { reference: { contains: query.q, mode: 'insensitive' as const } },
                { invoice: { number: { contains: query.q, mode: 'insensitive' as const } } },
                {
                  invoice: { payerId: { in: await this.identity.findUserIdsMatching(query.q) } },
                },
              ],
            }
          : {}),
        ...(query.cursor ? { id: { gt: query.cursor } } : {}),
      },
      include: withInvoice,
      orderBy: { id: 'asc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    return { items: page.items.map(toRefundView), nextCursor: page.nextCursor };
  }

  async get(refundId: string): Promise<RefundView> {
    const refund = await this.prisma.refund.findUnique({
      where: { id: refundId },
      include: withInvoice,
    });
    if (!refund) {
      throw new NotFoundError('refund-not-found', 'The refund does not exist.');
    }
    return toRefundView(refund);
  }

  /**
   * Finance sent the money back: invoice refunded totals, ledger and an
   * event. The share for classes already delivered is charged to platform
   * revenue, so deferred revenue never goes negative (the Ustad keeps their
   * earning unless finance approves a clawback adjustment).
   */
  async markPaid(actor: Actor, refundId: string, body: MarkRefundPaidBody): Promise<RefundView> {
    if (body.paidFromAccountId) {
      await this.requireAccount(body.paidFromAccountId);
    }
    await this.prisma.$transaction(async (tx) => {
      const refund = await this.pending(tx, refundId);
      await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${refund.invoiceId}::uuid FOR UPDATE`;
      const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: refund.invoiceId } });
      assertNotOwnRefund(actor.userId, invoice.payerId);
      const refundedMinor = invoice.refundedMinor + refund.amountMinor;
      if (refundedMinor + invoice.creditReturnedMinor > invoice.totalMinor) {
        throw new InvalidStateError('refund-exceeds-paid', 'The refund is more than was paid.');
      }
      const split = splitRefund(refund.amountMinor, await this.deferred.forInvoice(tx, invoice.id));
      const { count } = await tx.refund.updateMany({
        where: { id: refundId, status: 'PENDING' },
        data: {
          status: 'PAID',
          method: body.method,
          reference: body.reference,
          paidById: actor.userId,
          paidAt: new Date(),
          paidFromAccountId: body.paidFromAccountId ?? null,
          deliveredMinor: split.deliveredMinor,
        },
      });
      if (count === 0) {
        throw new ConflictError('refund-changed', 'The refund changed meanwhile.');
      }
      await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          refundedMinor,
          status: statusAfterRefund(
            invoice.totalMinor,
            refundedMinor + invoice.creditReturnedMinor,
          ),
        },
      });
      await this.ledger.post(
        tx,
        refundPaidJournal({
          refundId,
          amountMinor: refund.amountMinor,
          currency: refund.currency,
          invoiceNumber: invoice.number,
          deliveredMinor: split.deliveredMinor,
        }),
        actor.userId,
      );
      await this.events.publish(tx, 'refund.paid', {
        refundId,
        invoiceId: invoice.id,
        payerId: invoice.payerId,
        amountMinor: refund.amountMinor,
      });
      await this.record(actor.userId, 'refund.paid', refundId, tx, {
        method: body.method,
        reference: body.reference,
        deliveredMinor: split.deliveredMinor,
        paidFromAccountId: body.paidFromAccountId ?? null,
      });
    });
    return this.get(refundId);
  }

  async cancel(actor: Actor, refundId: string, reason: string): Promise<RefundView> {
    await this.prisma.$transaction(async (tx) => {
      await this.pending(tx, refundId);
      const { count } = await tx.refund.updateMany({
        where: { id: refundId, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
      if (count === 0) {
        throw new ConflictError('refund-changed', 'The refund changed meanwhile.');
      }
      await this.record(actor.userId, 'refund.cancelled', refundId, tx, { reason });
    });
    return this.get(refundId);
  }

  private async requireAccount(accountId: string): Promise<void> {
    const account = await this.prisma.paymentAccount.findUnique({
      where: { id: accountId },
      select: { id: true },
    });
    if (!account) {
      throw new NotFoundError('payment-account-not-found', 'The payment account does not exist.');
    }
  }

  private async pending(tx: Tx, refundId: string) {
    const refund = await tx.refund.findUnique({ where: { id: refundId } });
    if (!refund) {
      throw new NotFoundError('refund-not-found', 'The refund does not exist.');
    }
    if (refund.status !== 'PENDING') {
      throw new InvalidStateError('refund-not-pending', 'This refund was already settled.', {
        status: refund.status,
      });
    }
    return refund;
  }

  private record(
    actorId: string,
    action: string,
    refundId: string,
    tx: Tx,
    metadata: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      { actorId, action, entityType: 'refund', entityId: refundId, metadata },
      tx,
    );
  }
}
