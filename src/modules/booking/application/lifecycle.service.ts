import { Injectable, Logger } from '@nestjs/common';
import type { EventPayload } from '../../../common/events/event-types.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import type { Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { ClassesFacade } from '../../classes/index.js';
import { FinanceFacade } from '../../finance/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { TeachersFacade } from '../../teachers/index.js';
import { sessionShare } from '../domain/money.js';
import { BookingRepository } from '../infrastructure/booking.repository.js';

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
    private readonly settings: SettingsFacade,
    private readonly audit: AuditFacade,
    private readonly events: EventBus,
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
    const sessions = await this.classes.confirmPeriod(tx, first.id);
    await this.refreshActiveStudents(tx, booking.teacherId);
    await this.record(tx, actorId, 'booking.confirmed', bookingId, { sessions });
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
      this.logger.warn({ bookingId, periodId, invoiceId: payload.invoiceId }, 'Paid after release');
      await this.record(tx, null, 'booking_period.paid_after_release', bookingId, {
        periodId,
        invoiceId: payload.invoiceId,
      });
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
      const sessions = await this.classes.confirmPeriod(tx, periodId);
      await this.record(tx, null, 'booking.renewed', bookingId, {
        periodId,
        sequence: period.sequence,
        sessions,
      });
    }
  }

  /** A class was taught: the Ustad earns the class's share of its period. */
  async onSessionCompleted(payload: EventPayload<'session.completed'>, tx: Tx): Promise<void> {
    await this.earn(tx, payload.sessionId, payload.bookingId, payload.periodId);
    await this.teachers.recordCompletedClass(tx, payload.teacherId);
    await this.maybeComplete(tx, payload.bookingId);
  }

  /** A missed class: a learner no-show still pays the Ustad when the policy says so. */
  async onSessionMissed(payload: EventPayload<'session.missed'>, tx: Tx): Promise<void> {
    if (
      payload.status === 'STUDENT_NO_SHOW' &&
      (await this.settings.get('attendance.studentNoShowPaysTeacher'))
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
