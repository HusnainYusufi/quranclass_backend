import { Injectable, Logger } from '@nestjs/common';
import type { EventPayload } from '../../../common/events/event-types.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import type { Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { ClassesFacade } from '../../classes/index.js';
import { FinanceFacade } from '../../finance/index.js';
import { TeachersFacade } from '../../teachers/index.js';
import { sessionShare } from '../domain/money.js';
import { BookingRepository } from '../infrastructure/booking.repository.js';
import { AgreementTermsService } from './agreement-terms.service.js';
import { BookingReservations } from './reservations.service.js';

/**
 * Booking state changes driven by other modules (ARCHITECTURE §5.4): payment,
 * agreement acceptance and finished classes. Every method runs in the
 * caller's transaction.
 */
@Injectable()
export class BookingLifecycle {
  private readonly logger = new Logger(BookingLifecycle.name);

  constructor(
    private readonly repository: BookingRepository,
    private readonly classes: ClassesFacade,
    private readonly finance: FinanceFacade,
    private readonly teachers: TeachersFacade,
    private readonly audit: AuditFacade,
    private readonly events: EventBus,
    private readonly reservations: BookingReservations,
    private readonly agreementTerms: AgreementTermsService,
  ) {}

  /**
   * Confirms a booking once its first period is paid and the payer accepted
   * the agreement, in either order. Returns true when this call confirmed it.
   */
  async tryConfirm(tx: Tx, bookingId: string, actorId: string | null): Promise<boolean> {
    await this.repository.lockBooking(tx, bookingId);
    const booking = await this.repository.findBookingFull(bookingId, tx);
    if (booking?.status !== 'AWAITING_PAYMENT') {
      return false;
    }
    const first = booking.periods.find((period) => period.sequence === 1);
    const payerAccepted =
      booking.agreement?.acceptances.some((acceptance) => acceptance.party === 'PAYER') ?? false;
    if (first?.status !== 'PAID' || !payerAccepted) {
      return false;
    }
    const confirmed = await this.repository.updateBookingIfStatus(
      tx,
      bookingId,
      ['AWAITING_PAYMENT'],
      { status: 'CONFIRMED', confirmedAt: new Date(), holdExpiresAt: null },
    );
    if (!confirmed) {
      return false;
    }
    const lapsed = await this.creditLapsedClasses(tx, bookingId, first.id);
    const sessions = await this.classes.confirmPeriod(tx, first.id);
    await this.refreshActiveStudents(tx, booking.teacherId);
    const held = await this.reservations.refresh(tx, bookingId);
    await this.record(tx, actorId, 'booking.confirmed', bookingId, { sessions, held, lapsed });
    await this.events.publish(tx, 'booking.confirmed', {
      bookingId,
      payerId: booking.payerId,
      teacherId: booking.teacherId,
      studentId: booking.studentId,
    });
    return true;
  }

  /** A period's invoice is paid: first period confirms the booking, a renewal confirms its classes. */
  async onInvoicePaid(payload: EventPayload<'invoice.paid'>, tx: Tx): Promise<void> {
    const { bookingId, periodId } = payload;
    if (!bookingId || !periodId) {
      return;
    }
    await this.repository.lockBooking(tx, bookingId);
    const period = await this.repository.findPeriod(periodId, tx);
    if (period?.bookingId !== bookingId) {
      return;
    }
    if (period.status === 'CANCELLED') {
      // The hold ran out or the booking was cancelled before the payment was verified.
      // Finance refunds it or returns it as class credit from its unapplied queue.
      this.logger.warn({ bookingId, periodId, invoiceId: payload.invoiceId }, 'Paid after release');
      await this.record(tx, null, 'booking_period.paid_after_release', bookingId, {
        periodId,
        invoiceId: payload.invoiceId,
      });
      const invoice = await this.finance.findInvoice(payload.invoiceId, tx);
      if (invoice) {
        await this.events.publish(tx, 'payment.paid_after_release', {
          invoiceId: invoice.id,
          invoiceNumber: invoice.number,
          bookingId,
          periodId,
          payerId: invoice.payerId,
          amountMinor: invoice.totalMinor,
        });
      }
      return;
    }
    await this.repository.updatePeriodIfStatus(tx, periodId, ['PENDING_PAYMENT'], 'PAID');
    if (period.sequence === 1) {
      await this.tryConfirm(tx, bookingId, null);
      return;
    }
    const renewed = await this.repository.updateBookingIfStatus(tx, bookingId, ['CONFIRMED'], {
      holdExpiresAt: null,
    });
    if (renewed) {
      const lapsed = await this.creditLapsedClasses(tx, bookingId, periodId);
      const sessions = await this.classes.confirmPeriod(tx, periodId);
      const held = await this.reservations.refresh(tx, bookingId);
      await this.record(tx, null, 'booking.renewed', bookingId, {
        periodId,
        sequence: period.sequence,
        sessions,
        held,
        lapsed,
      });
    }
  }

  /**
   * Classes whose time passed while the payment waited for verification
   * cannot be taught: they are cancelled and their paid share returns to the
   * payer as class credit (PRD §9 verification SLA).
   */
  private async creditLapsedClasses(tx: Tx, bookingId: string, periodId: string): Promise<number> {
    const lapsed = await this.classes.cancelLapsedTentative(
      tx,
      periodId,
      new Date(),
      'The payment was verified after the class time',
    );
    if (lapsed === 0) {
      return 0;
    }
    const [period, invoice] = await Promise.all([
      this.repository.findPeriod(periodId, tx),
      this.finance.findInvoiceForPeriod(periodId, tx),
    ]);
    if (period && invoice) {
      const returnable = invoice.totalMinor - invoice.refundedMinor - invoice.creditReturnedMinor;
      const amount = Math.min(
        sessionShare(invoice.totalMinor, period.sessionCount) * lapsed,
        returnable,
      );
      if (amount > 0) {
        await this.finance.issueCredit(tx, {
          payerId: invoice.payerId,
          amountMinor: amount,
          kind: 'LATE_VERIFICATION',
          referenceKey: `late-verification/${periodId}`,
          invoiceId: invoice.id,
          note: `${lapsed} class(es) passed before the payment was verified`,
          createdById: null,
        });
      }
    }
    await this.record(tx, null, 'booking_period.classes_lapsed', bookingId, { periodId, lapsed });
    return lapsed;
  }

  /** A class was taught: the Ustad earns the class's share of its period. */
  async onSessionCompleted(payload: EventPayload<'session.completed'>, tx: Tx): Promise<void> {
    await this.earn(tx, payload.sessionId, payload.bookingId, payload.periodId);
    await this.teachers.recordCompletedClass(tx, payload.teacherId);
    await this.maybeComplete(tx, payload.bookingId);
  }

  /**
   * A missed class: a learner no-show still pays the Ustad when the booking's
   * accepted agreement says so (PRD §20), not whatever the setting is today.
   */
  async onSessionMissed(payload: EventPayload<'session.missed'>, tx: Tx): Promise<void> {
    if (
      payload.status === 'STUDENT_NO_SHOW' &&
      (await this.agreementTerms.forBooking(payload.bookingId, tx)).studentNoShowPaysTeacher
    ) {
      const session = await this.classes.getSession(payload.sessionId, tx);
      await this.earn(tx, payload.sessionId, payload.bookingId, session?.periodId ?? null);
    }
    // Other outcomes go to replacement or staff review; the booking stays open for them.
    if (payload.status === 'STUDENT_NO_SHOW') {
      await this.maybeComplete(tx, payload.bookingId);
    }
  }

  /**
   * A cancelled class. When staff resolved it with credit (for example the
   * Ustad was absent), its paid share returns to the payer as class credit.
   */
  async onSessionCancelled(payload: EventPayload<'session.cancelled'>, tx: Tx): Promise<void> {
    if (payload.creditLearner) {
      const session = await this.classes.getSession(payload.sessionId, tx);
      const period = session?.periodId
        ? await this.repository.findPeriod(session.periodId, tx)
        : await this.repository.latestPaidPeriod(payload.bookingId, tx);
      const invoice = period ? await this.finance.findInvoiceForPeriod(period.id, tx) : null;
      if (period && invoice) {
        const returnable = invoice.totalMinor - invoice.refundedMinor - invoice.creditReturnedMinor;
        const amount = Math.min(sessionShare(invoice.totalMinor, period.sessionCount), returnable);
        if (amount > 0) {
          await this.finance.issueCredit(tx, {
            payerId: invoice.payerId,
            amountMinor: amount,
            kind: 'SESSION_NOT_DELIVERED',
            referenceKey: `session/${payload.sessionId}`,
            invoiceId: invoice.id,
            sessionId: payload.sessionId,
            note: `Class not delivered: ${payload.reason}`,
            createdById: null,
          });
        }
      } else {
        this.logger.warn(
          { sessionId: payload.sessionId },
          'No paid invoice to credit the class from',
        );
      }
    }
    await this.maybeComplete(tx, payload.bookingId);
  }

  /**
   * A booking with no classes left and nothing to renew is COMPLETED. A
   * monthly booking that still renews stays CONFIRMED between periods.
   */
  async maybeComplete(tx: Tx, bookingId: string): Promise<boolean> {
    const booking = await this.repository.findBooking(bookingId, tx);
    if (!booking || (booking.status !== 'CONFIRMED' && booking.status !== 'PAST_DUE')) {
      return false;
    }
    if (booking.status === 'CONFIRMED' && booking.autoRenew) {
      return false;
    }
    const stats = await this.classes.bookingSessionStats(bookingId, tx);
    if (stats.upcoming > 0 || stats.tentative > 0) {
      return false;
    }
    const completed = await this.repository.updateBookingIfStatus(
      tx,
      bookingId,
      ['CONFIRMED', 'PAST_DUE'],
      { status: 'COMPLETED', holdExpiresAt: null },
    );
    if (completed) {
      await this.refreshActiveStudents(tx, booking.teacherId);
      await this.record(tx, null, 'booking.completed', bookingId, {
        completed: stats.completed,
        missed: stats.missed,
      });
    }
    return completed;
  }

  async refreshActiveStudents(tx: Tx, teacherId: string): Promise<void> {
    const count = await this.repository.countActiveStudents(tx, teacherId);
    await this.teachers.setActiveStudents(tx, teacherId, count);
  }

  record(
    tx: Tx,
    actorId: string | null,
    action: string,
    bookingId: string,
    metadata?: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      {
        actorId,
        action,
        entityType: 'booking',
        entityId: bookingId,
        ...(metadata ? { metadata } : {}),
      },
      tx,
    );
  }

  /**
   * Records the earning for one class: its share of the period's list price
   * (gross) and of what was paid. Sessions without a period (replacements)
   * draw from the latest paid period. Unpaid periods earn nothing.
   */
  private async earn(
    tx: Tx,
    sessionId: string,
    bookingId: string,
    periodId: string | null,
  ): Promise<void> {
    const booking = await this.repository.findBooking(bookingId, tx);
    const period = periodId
      ? await this.repository.findPeriod(periodId, tx)
      : await this.repository.latestPaidPeriod(bookingId, tx);
    if (!booking || period?.status !== 'PAID') {
      this.logger.warn({ sessionId, bookingId, periodId }, 'No paid period for earning');
      return;
    }
    const invoice = await this.finance.findInvoiceForPeriod(period.id, tx);
    await this.finance.recordEarning(tx, {
      sessionId,
      teacherId: booking.teacherId,
      bookingId,
      packageId: booking.packageId,
      grossMinor: sessionShare(period.priceMinor, period.sessionCount),
      paidMinor: sessionShare(invoice?.totalMinor ?? 0, period.sessionCount),
      currency: period.currency,
    });
  }
}
