import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  ForbiddenError,
  InvalidInputError,
  InvalidStateError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type {
  Booking,
  BookingPeriod,
  CancellationRequest,
  Prisma,
} from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { isUniqueViolation, postgresCode } from '../../../infrastructure/prisma/prisma-errors.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { ClassesFacade } from '../../classes/index.js';
import { FinanceFacade, type InvoiceSummary } from '../../finance/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { TeachersFacade } from '../../teachers/index.js';
import type {
  ApproveCancellationBody,
  CancellationListQuery,
  CancellationPreview,
  CancellationView,
  CancelRequestBody,
  RejectCancellationBody,
} from '../booking.contracts.js';
import {
  allocateReturns,
  cancellationCutoff,
  cancellationFee,
  cashRefundableBalance,
  type PaidPeriod,
  refundableBalance,
  refundForCancelledSessions,
} from '../domain/money.js';
import { BookingRepository } from '../infrastructure/booking.repository.js';
import { AgreementTermsService } from './agreement-terms.service.js';
import { BookingLifecycle } from './lifecycle.service.js';
import { BookingParties, bookingNotFound, cancellationNotFound } from './parties.js';
import { BookingViews, toCancellationView } from './views.js';

const CANCELLABLE: readonly Booking['status'][] = ['AWAITING_PAYMENT', 'CONFIRMED', 'PAST_DUE'];
const REFUNDABLE: readonly InvoiceSummary['status'][] = ['PAID', 'PARTIALLY_REFUNDED'];

/** Thrown to roll back a preview transaction after counting what it would cancel. */
class DryRun extends Error {
  constructor(readonly sessions: number) {
    super('dry run');
  }
}

/** Cancellation requests and their decision (PRD §20). */
@Injectable()
export class CancellationUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: BookingRepository,
    private readonly parties: BookingParties,
    private readonly lifecycle: BookingLifecycle,
    private readonly views: BookingViews,
    private readonly classes: ClassesFacade,
    private readonly finance: FinanceFacade,
    private readonly teachers: TeachersFacade,
    private readonly settings: SettingsFacade,
    private readonly events: EventBus,
    private readonly agreementTerms: AgreementTermsService,
  ) {}

  /**
   * A party asks to cancel. An unpaid booking is cancelled at once; a paid
   * one waits for staff, who decide the refund.
   */
  async request(
    actor: Actor,
    bookingId: string,
    body: CancelRequestBody,
  ): Promise<CancellationView> {
    const booking = await this.repository.findBooking(bookingId);
    if (!booking) {
      throw bookingNotFound();
    }
    const role = await this.parties.requireRole(actor, booking, bookingNotFound);
    if (role === 'STAFF') {
      throw new ForbiddenError(
        'parties-only',
        'Only the payer, learner or Ustad can ask to cancel.',
      );
    }
    if (!CANCELLABLE.includes(booking.status)) {
      throw new InvalidStateError('booking-not-cancellable', 'This booking has already ended.', {
        status: booking.status,
      });
    }
    if (booking.status === 'AWAITING_PAYMENT' && (await this.nothingPaid(booking.id))) {
      return this.cancelUnpaid(actor, booking, body);
    }
    try {
      const cancellation = await this.prisma.$transaction(async (tx) => {
        const created = await this.repository.createCancellation(tx, {
          bookingId,
          requestedById: actor.userId,
          reasonCategory: body.reasonCategory,
          details: body.details,
        });
        await this.lifecycle.record(tx, actor.userId, 'cancellation.requested', bookingId, {
          cancellationId: created.id,
          reasonCategory: body.reasonCategory,
        });
        await this.events.publish(tx, 'cancellation.requested', {
          cancellationId: created.id,
          bookingId,
          requestedById: actor.userId,
        });
        return created;
      });
      return toCancellationView(cancellation);
    } catch (error) {
      if (isUniqueViolation(error) || postgresCode(error) === '23505') {
        throw new ConflictError(
          'cancellation-already-pending',
          'A cancellation request for this booking is already waiting for a decision.',
        );
      }
      throw error;
    }
  }

  /** The requester takes back a pending request. */
  async withdraw(actor: Actor, cancellationId: string): Promise<CancellationView> {
    const cancellation = await this.load(cancellationId);
    if (cancellation.requestedById !== actor.userId) {
      throw cancellationNotFound();
    }
    await this.prisma.$transaction(async (tx) => {
      const changed = await this.repository.updateCancellationIfStatus(
        tx,
        cancellationId,
        ['PENDING'],
        { status: 'WITHDRAWN' },
      );
      if (!changed) {
        throw notPending(cancellation);
      }
      await this.lifecycle.record(
        tx,
        actor.userId,
        'cancellation.withdrawn',
        cancellation.bookingId,
        {
          cancellationId,
        },
      );
    });
    return toCancellationView(await this.load(cancellationId));
  }

  async list(query: CancellationListQuery): Promise<Page<CancellationView>> {
    const rows = await this.repository.listCancellations(
      query.status ? { status: query.status } : {},
      query.cursor,
      query.limit,
    );
    const page = toPage(rows, query.limit);
    return { items: page.items.map(toCancellationView), nextCursor: page.nextCursor };
  }

  /** Staff view: the request with the refund the policy gives if approved now. */
  async preview(cancellationId: string): Promise<CancellationPreview> {
    const cancellation = await this.load(cancellationId);
    const booking = await this.loadBooking(cancellation.bookingId);
    const cutoff = await this.cutoff(cancellation, booking, new Date());
    const sessions =
      cancellation.status === 'PENDING' && CANCELLABLE.includes(booking.status)
        ? await this.countCancellable(booking.id, cutoff)
        : 0;
    const [paid, feeBasisPoints, ustadAsked] = await Promise.all([
      this.paidPeriods(booking.id),
      this.feeBasisPoints(booking.id),
      this.requestedByUstad(cancellation, booking),
    ]);
    const [summary] = await this.views.bookings([booking]);
    if (!summary) {
      throw bookingNotFound();
    }
    const estimated = refundForCancelledSessions(sessions, paid);
    return {
      cancellation: toCancellationView(cancellation),
      booking: summary,
      cutoff: cutoff.toISOString(),
      estimatedSessions: sessions,
      estimatedRefundMinor: estimated,
      refundableBalanceMinor: refundableBalance(paid),
      feeBasisPoints,
      estimatedFeeMinor: cancellationFee(
        estimated,
        feeBasisPoints,
        cancellation.reasonCategory,
        ustadAsked,
      ),
      cashRefundableMinor: cashRefundableBalance(paid),
      currency: (await this.repository.latestPeriod(booking.id))?.currency ?? 'PKR',
    };
  }

  /**
   * Approves: classes from the cutoff are cancelled, unpaid invoices voided,
   * and the refund (calculated or set by staff) is created per paid invoice.
   */
  async approve(
    actor: Actor,
    cancellationId: string,
    body: ApproveCancellationBody,
  ): Promise<CancellationView> {
    const cancellation = await this.load(cancellationId);
    if (cancellation.status !== 'PENDING') {
      throw notPending(cancellation);
    }
    const booking = await this.loadBooking(cancellation.bookingId);
    const now = new Date();
    const cutoff = await this.cutoff(cancellation, booking, now);
    const reason = `Cancelled: ${cancellation.reasonCategory.toLowerCase().replaceAll('_', ' ')}`;
    const [feeBasisPoints, ustadAsked] = await Promise.all([
      this.feeBasisPoints(booking.id),
      this.requestedByUstad(cancellation, booking),
    ]);

    await this.prisma.$transaction(async (tx) => {
      await this.repository.lockBooking(tx, booking.id);
      const claimed = await this.repository.updateCancellationIfStatus(
        tx,
        cancellationId,
        ['PENDING'],
        {
          status: 'APPROVED',
          decisionNote: body.note ?? null,
          decidedById: actor.userId,
          decidedAt: now,
        },
      );
      if (!claimed) {
        throw notPending(cancellation);
      }
      const current = await this.repository.findBooking(booking.id, tx);
      const live = current !== null && CANCELLABLE.includes(current.status);
      const released = live ? await this.classes.releaseTentative(tx, booking.id, reason) : 0;
      const cancelled = live
        ? await this.classes.cancelFutureSessions(tx, booking.id, {
            reason,
            actorId: actor.userId,
            from: cutoff,
          })
        : 0;
      const invoices = await this.finance.bookingInvoices(booking.id, tx);
      for (const invoice of invoices) {
        if (live && (invoice.status === 'UNPAID' || invoice.status === 'OVERDUE')) {
          await this.finance.voidInvoice(tx, invoice.id, reason);
        }
      }
      if (live) {
        await this.repository.cancelUnpaidPeriods(tx, booking.id);
      }
      const paid = toPaidPeriods(invoices, await this.repository.periods(booking.id, tx));
      const balance = refundableBalance(paid);
      const cashBalance = cashRefundableBalance(paid);
      const calculated = refundForCancelledSessions(cancelled, paid);
      const fee = body.waiveFee
        ? 0
        : cancellationFee(calculated, feeBasisPoints, cancellation.reasonCategory, ustadAsked);
      // Cash first, as far as cash was paid; the rest of what is due as class credit.
      const due = calculated - fee;
      const overridden = body.refundMinor !== undefined || body.creditMinor !== undefined;
      const refund = overridden ? (body.refundMinor ?? 0) : Math.min(due, cashBalance);
      const credit = overridden ? (body.creditMinor ?? 0) : due - refund;
      if (refund > cashBalance || refund + credit > balance) {
        throw new InvalidInputError('refund-exceeds-paid', 'The refund is more than was paid.', {
          refundableBalanceMinor: balance,
          cashRefundableMinor: cashBalance,
        });
      }
      const returns = allocateReturns(refund, credit, paid);
      const refundIds: string[] = [];
      for (const [index, allocation] of returns.refunds.entries()) {
        refundIds.push(
          await this.finance.createRefund(tx, {
            invoiceId: allocation.invoiceId,
            // A refund row links the request once (unique); later invoices' refunds name it in the reason.
            cancellationRequestId: index === 0 ? cancellationId : null,
            amountMinor: allocation.amountMinor,
            reason,
            createdById: actor.userId,
          }),
        );
      }
      const creditIds: string[] = [];
      for (const allocation of returns.credits) {
        const creditId = await this.finance.issueCredit(tx, {
          payerId: booking.payerId,
          amountMinor: allocation.amountMinor,
          kind: 'CANCELLATION',
          referenceKey: `cancellation/${cancellationId}/${allocation.invoiceId}`,
          invoiceId: allocation.invoiceId,
          cancellationRequestId: cancellationId,
          note: reason,
          createdById: actor.userId,
        });
        if (creditId) {
          creditIds.push(creditId);
        }
      }
      const outcome: Prisma.InputJsonObject = {
        cutoff: cutoff.toISOString(),
        sessionsCancelled: cancelled,
        tentativeReleased: released,
        calculatedRefundMinor: calculated,
        feeBasisPoints,
        feeMinor: fee,
        feeWaived: body.waiveFee === true,
        creditMinor: credit,
        refundOverridden: overridden,
        refundIds,
        creditIds,
      };
      await this.repository.updateCancellationIfStatus(tx, cancellationId, ['APPROVED'], {
        outcome,
        refundMinor: refund,
      });
      if (live) {
        await this.repository.updateBookingIfStatus(tx, booking.id, CANCELLABLE, {
          status: 'CANCELLED',
          cancelledAt: now,
          cancelReason: reason,
          autoRenew: false,
          holdExpiresAt: null,
        });
        await this.lifecycle.refreshActiveStudents(tx, booking.teacherId);
      }
      await this.lifecycle.record(tx, actor.userId, 'cancellation.approved', booking.id, {
        cancellationId,
        ...outcome,
        refundMinor: refund,
      });
      await this.events.publish(tx, 'cancellation.decided', {
        cancellationId,
        bookingId: booking.id,
        approved: true,
        refundMinor: refund,
        requestedById: cancellation.requestedById,
      });
      if (live) {
        await this.events.publish(tx, 'booking.cancelled', {
          bookingId: booking.id,
          payerId: booking.payerId,
          teacherId: booking.teacherId,
          reason,
        });
      }
    });
    return toCancellationView(await this.load(cancellationId));
  }

  async reject(
    actor: Actor,
    cancellationId: string,
    body: RejectCancellationBody,
  ): Promise<CancellationView> {
    const cancellation = await this.load(cancellationId);
    await this.prisma.$transaction(async (tx) => {
      const changed = await this.repository.updateCancellationIfStatus(
        tx,
        cancellationId,
        ['PENDING'],
        {
          status: 'REJECTED',
          decisionNote: body.note,
          decidedById: actor.userId,
          decidedAt: new Date(),
        },
      );
      if (!changed) {
        throw notPending(cancellation);
      }
      await this.lifecycle.record(
        tx,
        actor.userId,
        'cancellation.rejected',
        cancellation.bookingId,
        { cancellationId, note: body.note },
      );
      await this.events.publish(tx, 'cancellation.decided', {
        cancellationId,
        bookingId: cancellation.bookingId,
        approved: false,
        refundMinor: 0,
        requestedById: cancellation.requestedById,
      });
    });
    return toCancellationView(await this.load(cancellationId));
  }

  /** Unpaid booking: cancelled at once, nothing to refund. */
  private async cancelUnpaid(
    actor: Actor,
    booking: Booking,
    body: CancelRequestBody,
  ): Promise<CancellationView> {
    const reason = `Cancelled before payment: ${body.reasonCategory.toLowerCase().replaceAll('_', ' ')}`;
    const cancellation = await this.prisma.$transaction(async (tx) => {
      await this.repository.lockBooking(tx, booking.id);
      const now = new Date();
      const changed = await this.repository.updateBookingIfStatus(
        tx,
        booking.id,
        ['AWAITING_PAYMENT'],
        { status: 'CANCELLED', cancelledAt: now, cancelReason: reason, holdExpiresAt: null },
      );
      if (!changed) {
        throw new ConflictError('booking-changed', 'The booking changed meanwhile. Reload it.');
      }
      const released = await this.classes.releaseTentative(tx, booking.id, reason);
      for (const invoice of await this.finance.bookingInvoices(booking.id, tx)) {
        if (invoice.status === 'UNPAID' || invoice.status === 'OVERDUE') {
          await this.finance.voidInvoice(tx, invoice.id, reason);
        }
      }
      await this.repository.cancelUnpaidPeriods(tx, booking.id);
      const created = await this.repository.createCancellation(tx, {
        bookingId: booking.id,
        requestedById: actor.userId,
        reasonCategory: body.reasonCategory,
        details: body.details,
        status: 'APPROVED',
        refundMinor: 0,
        outcome: { automatic: true, tentativeReleased: released, sessionsCancelled: 0 },
        decidedAt: now,
      });
      await this.lifecycle.record(tx, actor.userId, 'booking.cancelled_unpaid', booking.id, {
        cancellationId: created.id,
        released,
      });
      await this.events.publish(tx, 'cancellation.decided', {
        cancellationId: created.id,
        bookingId: booking.id,
        approved: true,
        refundMinor: 0,
        requestedById: actor.userId,
      });
      await this.events.publish(tx, 'booking.cancelled', {
        bookingId: booking.id,
        payerId: booking.payerId,
        teacherId: booking.teacherId,
        reason,
      });
      return created;
    });
    return toCancellationView(cancellation);
  }

  /** True when no money was paid or is being verified for the booking. */
  private async nothingPaid(bookingId: string): Promise<boolean> {
    const invoices = await this.finance.bookingInvoices(bookingId);
    return invoices.every(
      (invoice) =>
        invoice.status === 'UNPAID' ||
        invoice.status === 'OVERDUE' ||
        invoice.status === 'VOID' ||
        (invoice.status === 'PAID' && invoice.totalMinor === 0),
    );
  }

  private async cutoff(
    cancellation: CancellationRequest,
    booking: Booking,
    now: Date,
  ): Promise<Date> {
    // The notice period the booking's agreement fixed, not today's setting (PRD §20).
    const [ustad, policy] = await Promise.all([
      this.teachers.findSummary(booking.teacherId),
      this.agreementTerms.forBooking(booking.id),
    ]);
    return cancellationCutoff(
      cancellation.reasonCategory,
      ustad?.userId === cancellation.requestedById,
      now,
      policy.cancellationNoticeHours,
    );
  }

  /** The fee rate the booking's agreement fixed (current setting for older bookings). */
  private async feeBasisPoints(bookingId: string): Promise<number> {
    const policy = await this.agreementTerms.forBooking(bookingId);
    return policy.cancellationFeeBasisPoints ?? 0;
  }

  private async requestedByUstad(
    cancellation: CancellationRequest,
    booking: Booking,
  ): Promise<boolean> {
    const ustad = await this.teachers.findSummary(booking.teacherId);
    return ustad?.userId === cancellation.requestedById;
  }

  /**
   * Paid classes approval would cancel, counted by running the same steps in
   * a transaction that is then rolled back. Exact, and nothing is kept.
   */
  private async countCancellable(bookingId: string, cutoff: Date): Promise<number> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await this.classes.releaseTentative(tx, bookingId, 'preview');
        const sessions = await this.classes.cancelFutureSessions(tx, bookingId, {
          reason: 'preview',
          actorId: null,
          from: cutoff,
        });
        throw new DryRun(sessions);
      });
    } catch (error) {
      if (error instanceof DryRun) {
        return error.sessions;
      }
      throw error;
    }
    return 0;
  }

  private async paidPeriods(bookingId: string, tx?: Tx): Promise<PaidPeriod[]> {
    const [invoices, periods] = await Promise.all([
      this.finance.bookingInvoices(bookingId, tx),
      this.repository.periods(bookingId, tx),
    ]);
    return toPaidPeriods(invoices, periods);
  }

  private async load(id: string): Promise<CancellationRequest> {
    const cancellation = await this.repository.findCancellation(id);
    if (!cancellation) {
      throw cancellationNotFound();
    }
    return cancellation;
  }

  private async loadBooking(id: string): Promise<Booking> {
    const booking = await this.repository.findBooking(id);
    if (!booking) {
      throw bookingNotFound();
    }
    return booking;
  }
}

function toPaidPeriods(
  invoices: readonly InvoiceSummary[],
  periods: readonly BookingPeriod[],
): PaidPeriod[] {
  const byId = new Map(periods.map((period) => [period.id, period]));
  return invoices.flatMap((invoice) => {
    const period = invoice.periodId ? byId.get(invoice.periodId) : undefined;
    if (!period || !REFUNDABLE.includes(invoice.status)) {
      return [];
    }
    return [
      {
        invoiceId: invoice.id,
        totalMinor: invoice.totalMinor,
        // Value already returned: cash refunds and class credit.
        refundedMinor: invoice.refundedMinor + invoice.creditReturnedMinor,
        sessionCount: period.sessionCount,
        sequence: period.sequence,
        // Cash goes back only for what was paid in cash, not with class credit.
        cashRoomMinor: Math.max(
          0,
          invoice.totalMinor - invoice.creditAppliedMinor - invoice.refundedMinor,
        ),
      },
    ];
  });
}

function notPending(cancellation: CancellationRequest) {
  return new InvalidStateError(
    'cancellation-not-pending',
    'This cancellation request was already decided.',
    { status: cancellation.status },
  );
}
