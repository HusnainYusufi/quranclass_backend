import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { PaymentDispute, Prisma } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { isUniqueViolation, postgresCode } from '../../../infrastructure/prisma/prisma-errors.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade } from '../../identity/index.js';
import { REFUNDABLE_STATUSES, statusAfterRefund } from '../domain/invoice-rules.js';
import type {
  DisputeListQuery,
  DisputeView,
  OpenDisputeBody,
  ResolveDisputeBody,
} from '../finance.contracts.js';
import { CreditsService } from './credits.service.js';
import { RefundsUseCases } from './refunds.use-cases.js';

const withInvoice = {
  invoice: { select: { number: true, payerId: true, totalMinor: true, currency: true } },
} satisfies Prisma.PaymentDisputeInclude;
type DisputeRow = Prisma.PaymentDisputeGetPayload<{ include: typeof withInvoice }>;

/**
 * Payment disputes (PRD §9 "Disputed"): the invoice is DISPUTED and the
 * booking's earnings not yet paid out are ON_HOLD, so nothing is withdrawn
 * against money that may go back. Resolving restores the invoice, releases
 * the earnings and, if decided, returns money as a refund or credit.
 */
@Injectable()
export class DisputesUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly refunds: RefundsUseCases,
    private readonly credits: CreditsService,
    private readonly identity: IdentityFacade,
    private readonly events: EventBus,
    private readonly audit: AuditFacade,
  ) {}

  async open(actor: Actor, body: OpenDisputeBody): Promise<DisputeView> {
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${body.invoiceId}::uuid FOR UPDATE`;
        const invoice = await tx.invoice.findUnique({ where: { id: body.invoiceId } });
        if (!invoice) {
          throw new NotFoundError('invoice-not-found', 'The invoice does not exist.');
        }
        if (!REFUNDABLE_STATUSES.includes(invoice.status)) {
          throw new InvalidStateError(
            'invoice-not-disputable',
            'Only a paid invoice can be disputed.',
            { status: invoice.status },
          );
        }
        if (body.paymentId) {
          const payment = await tx.payment.findUnique({ where: { id: body.paymentId } });
          if (payment?.invoiceId !== invoice.id) {
            throw new NotFoundError('payment-not-found', 'The payment does not exist.');
          }
        }
        const dispute = await tx.paymentDispute.create({
          data: {
            invoiceId: invoice.id,
            paymentId: body.paymentId ?? null,
            reason: body.reason,
            previousStatus: invoice.status,
            openedById: actor.userId,
          },
        });
        await tx.invoice.update({ where: { id: invoice.id }, data: { status: 'DISPUTED' } });
        const held = invoice.bookingId
          ? await tx.teacherEarning.updateMany({
              where: {
                bookingId: invoice.bookingId,
                kind: 'SESSION',
                status: { in: ['PENDING', 'AVAILABLE'] },
              },
              data: { status: 'ON_HOLD', heldByDisputeId: dispute.id },
            })
          : { count: 0 };
        await this.events.publish(tx, 'payment.dispute_opened', {
          disputeId: dispute.id,
          invoiceId: invoice.id,
          invoiceNumber: invoice.number,
          payerId: invoice.payerId,
        });
        await this.record(actor.userId, 'dispute.opened', dispute.id, tx, {
          invoiceId: invoice.id,
          paymentId: body.paymentId ?? null,
          heldEarnings: held.count,
        });
        return dispute.id;
      });
      return this.get(id);
    } catch (error) {
      if (isUniqueViolation(error) || postgresCode(error) === '23505') {
        throw new ConflictError(
          'dispute-already-open',
          'A dispute for this invoice is already open.',
        );
      }
      throw error;
    }
  }

  async resolve(actor: Actor, disputeId: string, body: ResolveDisputeBody): Promise<DisputeView> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM payment_disputes WHERE id = ${disputeId}::uuid FOR UPDATE`;
      const dispute = await tx.paymentDispute.findUnique({ where: { id: disputeId } });
      if (!dispute) {
        throw new NotFoundError('dispute-not-found', 'The dispute does not exist.');
      }
      if (dispute.status !== 'OPEN') {
        throw new InvalidStateError('dispute-not-open', 'This dispute was already resolved.');
      }
      await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${dispute.invoiceId}::uuid FOR UPDATE`;
      const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: dispute.invoiceId } });
      // Back to the status the money figures give (a refund may have been paid meanwhile).
      await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          status: statusAfterRefund(
            invoice.totalMinor,
            invoice.refundedMinor + invoice.creditReturnedMinor,
          ),
        },
      });
      const now = new Date();
      await tx.teacherEarning.updateMany({
        where: { heldByDisputeId: dispute.id, status: 'ON_HOLD', availableAt: { lte: now } },
        data: { status: 'AVAILABLE', heldByDisputeId: null },
      });
      await tx.teacherEarning.updateMany({
        where: { heldByDisputeId: dispute.id, status: 'ON_HOLD' },
        data: { status: 'PENDING', heldByDisputeId: null },
      });
      let refundId: string | null = null;
      if (body.resolution === 'REFUND') {
        refundId = await this.refunds.create(tx, {
          invoiceId: invoice.id,
          cancellationRequestId: null,
          amountMinor: amountOf(body),
          reason: `Dispute: ${body.note}`.slice(0, 1000),
          createdById: actor.userId,
        });
      }
      if (body.resolution === 'CREDIT') {
        await this.credits.issue(tx, {
          payerId: invoice.payerId,
          amountMinor: amountOf(body),
          kind: 'DISPUTE',
          referenceKey: `dispute/${dispute.id}`,
          invoiceId: invoice.id,
          note: body.note,
          createdById: actor.userId,
        });
      }
      const { count } = await tx.paymentDispute.updateMany({
        where: { id: dispute.id, status: 'OPEN' },
        data: {
          status: 'RESOLVED',
          resolution: body.resolution,
          resolutionNote: body.note,
          resolvedById: actor.userId,
          resolvedAt: now,
          refundId,
        },
      });
      if (count === 0) {
        throw new ConflictError('dispute-changed', 'The dispute changed meanwhile.');
      }
      await this.events.publish(tx, 'payment.dispute_resolved', {
        disputeId: dispute.id,
        invoiceId: invoice.id,
        invoiceNumber: invoice.number,
        payerId: invoice.payerId,
        resolution: body.resolution,
      });
      await this.record(actor.userId, 'dispute.resolved', dispute.id, tx, {
        resolution: body.resolution,
        amountMinor: body.amountMinor ?? null,
        refundId,
      });
    });
    return this.get(disputeId);
  }

  async list(query: DisputeListQuery): Promise<Page<DisputeView>> {
    const rows = await this.prisma.paymentDispute.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      include: withInvoice,
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    return { items: await this.views(page.items), nextCursor: page.nextCursor };
  }

  async get(disputeId: string): Promise<DisputeView> {
    const row = await this.prisma.paymentDispute.findUnique({
      where: { id: disputeId },
      include: withInvoice,
    });
    if (!row) {
      throw new NotFoundError('dispute-not-found', 'The dispute does not exist.');
    }
    const [view] = await this.views([row]);
    if (!view) {
      throw new NotFoundError('dispute-not-found', 'The dispute does not exist.');
    }
    return view;
  }

  private async views(rows: readonly DisputeRow[]): Promise<DisputeView[]> {
    const [contacts, held] = await Promise.all([
      this.identity.findContacts([...new Set(rows.map((row) => row.invoice.payerId))]),
      this.prisma.teacherEarning.groupBy({
        by: ['heldByDisputeId'],
        where: { heldByDisputeId: { in: rows.map((row) => row.id) }, status: 'ON_HOLD' },
        _count: { _all: true },
      }),
    ]);
    const heldBy = new Map(held.map((group) => [group.heldByDisputeId, group._count._all]));
    return rows.map((row) =>
      toDisputeView(
        row,
        contacts.get(row.invoice.payerId)?.fullName ?? null,
        heldBy.get(row.id) ?? 0,
      ),
    );
  }

  private record(
    actorId: string,
    action: string,
    disputeId: string,
    tx: Tx,
    metadata: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      { actorId, action, entityType: 'payment_dispute', entityId: disputeId, metadata },
      tx,
    );
  }
}

function amountOf(body: ResolveDisputeBody): number {
  if (body.amountMinor === undefined) {
    throw new InvalidInputError('dispute-amount-required', 'Give the amount to return.');
  }
  return body.amountMinor;
}

function toDisputeView(
  row: PaymentDispute & { invoice: DisputeRow['invoice'] },
  payerName: string | null,
  heldEarnings: number,
): DisputeView {
  return {
    id: row.id,
    invoiceId: row.invoiceId,
    invoiceNumber: row.invoice.number,
    payerId: row.invoice.payerId,
    payerName,
    paymentId: row.paymentId,
    status: row.status,
    reason: row.reason,
    previousStatus: row.previousStatus,
    heldEarnings,
    resolution: row.resolution,
    resolutionNote: row.resolutionNote,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    refundId: row.refundId,
    amountMinor: row.invoice.totalMinor,
    currency: row.invoice.currency,
    createdAt: row.createdAt.toISOString(),
  };
}
