import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { InvalidStateError, NotFoundError } from '../../../common/errors/domain-error.js';
import type { Page } from '../../../common/http/pagination.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade } from '../../identity/index.js';
import { cashRefundableMinor, returnableMinor } from '../domain/invoice-rules.js';
import type { SettleUnappliedBody, UnappliedPaymentView } from '../finance.contracts.js';
import { CreditsService } from './credits.service.js';
import { RefundsUseCases } from './refunds.use-cases.js';

interface UnappliedRow {
  id: string;
  number: string;
  payer_id: string;
  booking_id: string;
  booking_status: string;
  period_status: string;
  paid_at: Date | null;
  total_minor: number;
  refunded_minor: number;
  credit_applied_minor: number;
  credit_returned_minor: number;
  pending_minor: number;
  currency: string;
}

/**
 * Money received for a booking period that was already released (hold
 * expired) or cancelled (PRD §9 "late payment"). Such invoices are PAID but
 * buy nothing, so finance settles them here: a refund, or class credit.
 * Reads booking periods directly (read-only) to find them.
 */
@Injectable()
export class UnappliedPaymentsUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly refunds: RefundsUseCases,
    private readonly credits: CreditsService,
    private readonly identity: IdentityFacade,
    private readonly audit: AuditFacade,
  ) {}

  async list(query: {
    cursor?: string | undefined;
    limit: number;
  }): Promise<Page<UnappliedPaymentView>> {
    const rows = await this.rows(null, query.cursor ?? null, query.limit + 1);
    const items = rows.slice(0, query.limit);
    const contacts = await this.identity.findContacts([
      ...new Set(items.map((row) => row.payer_id)),
    ]);
    const last = items.at(-1);
    return {
      items: items.map((row) => toView(row, contacts.get(row.payer_id)?.fullName ?? null)),
      nextCursor: rows.length > query.limit && last ? last.id : null,
    };
  }

  /** Refund the unapplied money in full (a pending refund), or return it as class credit. */
  async settle(
    actor: Actor,
    invoiceId: string,
    body: SettleUnappliedBody,
  ): Promise<UnappliedPaymentView> {
    const [row] = await this.rows(invoiceId, null, 1);
    if (!row) {
      throw new NotFoundError(
        'unapplied-payment-not-found',
        'Nothing is waiting to be settled on this invoice.',
      );
    }
    const figures = toFigures(row);
    const amount =
      body.outcome === 'REFUND'
        ? cashRefundableMinor(figures, row.pending_minor)
        : returnableMinor(figures, row.pending_minor);
    if (amount <= 0) {
      throw new InvalidStateError(
        'nothing-to-settle',
        'Nothing is left to settle on this invoice.',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      if (body.outcome === 'REFUND') {
        await this.refunds.create(tx, {
          invoiceId,
          cancellationRequestId: null,
          amountMinor: amount,
          reason: `Paid after the booking was released: ${body.note}`.slice(0, 1000),
          createdById: actor.userId,
        });
      } else {
        await this.credits.issue(tx, {
          payerId: row.payer_id,
          amountMinor: amount,
          kind: 'PAID_AFTER_RELEASE',
          referenceKey: `paid-after-release/${invoiceId}/${row.credit_returned_minor}`,
          invoiceId,
          note: body.note,
          createdById: actor.userId,
        });
      }
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'invoice.unapplied_settled',
          entityType: 'invoice',
          entityId: invoiceId,
          metadata: { outcome: body.outcome, amountMinor: amount, note: body.note },
        },
        tx,
      );
    });
    const [after] = await this.rows(invoiceId, null, 1);
    const contacts = await this.identity.findContacts([row.payer_id]);
    return toView(
      after ?? { ...row, pending_minor: row.pending_minor + amount },
      contacts.get(row.payer_id)?.fullName ?? null,
    );
  }

  /**
   * Paid invoices whose period was cancelled and that still hold value not
   * refunded, credited or waiting in a pending refund. Newest first.
   */
  private rows(
    invoiceId: string | null,
    cursor: string | null,
    take: number,
  ): Promise<UnappliedRow[]> {
    return this.prisma.$queryRaw<UnappliedRow[]>`
      SELECT i.id, i.number, i.payer_id, i.booking_id, b.status::text AS booking_status,
             bp.status::text AS period_status, i.paid_at, i.total_minor, i.refunded_minor,
             i.credit_applied_minor, i.credit_returned_minor, i.currency,
             COALESCE(pending.sum, 0)::int AS pending_minor
      FROM invoices i
      JOIN booking_periods bp ON bp.id = i.period_id
      JOIN bookings b ON b.id = i.booking_id
      LEFT JOIN LATERAL (
        SELECT SUM(r.amount_minor) AS sum FROM refunds r
        WHERE r.invoice_id = i.id AND r.status = 'PENDING'
      ) pending ON true
      WHERE i.status IN ('PAID', 'PARTIALLY_REFUNDED')
        AND bp.status = 'CANCELLED'
        AND i.total_minor - i.refunded_minor - i.credit_returned_minor - COALESCE(pending.sum, 0) > 0
        AND (${invoiceId}::uuid IS NULL OR i.id = ${invoiceId}::uuid)
        AND (${cursor}::uuid IS NULL OR i.id < ${cursor}::uuid)
      ORDER BY i.id DESC
      LIMIT ${take}
    `;
  }
}

function toFigures(row: UnappliedRow) {
  return {
    totalMinor: row.total_minor,
    refundedMinor: row.refunded_minor,
    creditAppliedMinor: row.credit_applied_minor,
    creditReturnedMinor: row.credit_returned_minor,
  };
}

function toView(row: UnappliedRow, payerName: string | null): UnappliedPaymentView {
  return {
    invoiceId: row.id,
    invoiceNumber: row.number,
    payerId: row.payer_id,
    payerName,
    bookingId: row.booking_id,
    bookingStatus: row.booking_status,
    periodStatus: row.period_status,
    paidAt: row.paid_at ? row.paid_at.toISOString() : null,
    totalMinor: row.total_minor,
    unappliedMinor: returnableMinor(toFigures(row), row.pending_minor),
    pendingRefundMinor: row.pending_minor,
    currency: row.currency,
  };
}
