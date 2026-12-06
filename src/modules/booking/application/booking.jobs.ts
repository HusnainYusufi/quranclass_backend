import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Booking } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { JobRunner } from '../../../infrastructure/jobs/job-runner.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { ClassesFacade } from '../../classes/index.js';
import { FinanceFacade, type InvoiceSummary } from '../../finance/index.js';
import { BookingRepository } from '../infrastructure/booking.repository.js';
import { BookingLifecycle } from './lifecycle.service.js';
import { RenewalService } from './renewal.service.js';

const MINUTE_MS = 60_000;
const BATCH = 100;
/** Pages one run may sweep, so a backlog cannot keep a run going forever. */
const MAX_PAGES = 20;

/** An invoice the payer has paid or is paying; its booking waits for verification. */
function inFlight(invoice: InvoiceSummary | null): boolean {
  return invoice?.status === 'PENDING_VERIFICATION' || invoice?.status === 'PAID';
}

function voidable(invoice: InvoiceSummary | null): invoice is InvoiceSummary {
  return invoice?.status === 'UNPAID' || invoice?.status === 'OVERDUE';
}

/**
 * Booking sweepers (ARCHITECTURE §5.4): unanswered requests, unpaid holds,
 * lapsed renewals and renewal invoices. Each item runs in its own
 * transaction with guarded updates, so several processes may run them.
 */
@Injectable()
export class BookingJobs implements OnApplicationBootstrap {
  private readonly logger = new Logger(BookingJobs.name);

  constructor(
    private readonly jobs: JobRunner,
    private readonly prisma: PrismaService,
    private readonly repository: BookingRepository,
    private readonly lifecycle: BookingLifecycle,
    private readonly renewals: RenewalService,
    private readonly classes: ClassesFacade,
    private readonly finance: FinanceFacade,
    private readonly audit: AuditFacade,
    private readonly events: EventBus,
  ) {}

  onApplicationBootstrap(): void {
    this.jobs.register('booking.expire-requests', MINUTE_MS, () => this.expireRequests());
    this.jobs.register('booking.expire-holds', MINUTE_MS, () => this.expireHolds());
    this.jobs.register('booking.renewals', 10 * MINUTE_MS, () => this.renewals.run());
  }

  /** PENDING requests past their deadline become EXPIRED. */
  async expireRequests(): Promise<number> {
    const rows = await this.repository.expiredRequests(new Date(), BATCH);
    let expired = 0;
    for (const row of rows) {
      try {
        const changed = await this.prisma.$transaction(async (tx) => {
          const ok = await this.repository.updateRequestIfStatus(tx, row.id, ['PENDING'], {
            status: 'EXPIRED',
          });
          if (!ok) {
            return false;
          }
          await this.audit.record(
            {
              actorId: null,
              action: 'booking_request.expired',
              entityType: 'booking_request',
              entityId: row.id,
            },
            tx,
          );
          await this.events.publish(tx, 'booking_request.expired', {
            requestId: row.id,
            requestedById: row.requestedById,
            teacherId: row.teacherId,
          });
          return true;
        });
        expired += changed ? 1 : 0;
      } catch (error) {
        this.logger.error({ err: error, requestId: row.id }, 'Request expiry failed');
      }
    }
    return expired;
  }

  /** First-period holds and renewal holds that ran out unpaid. */
  async expireHolds(): Promise<number> {
    const now = new Date();
    const expired = await this.sweep(
      (cursor) => this.repository.expiredHolds(now, cursor, BATCH),
      (booking) => this.expireFirstHold(booking.id, now),
    );
    const lapsed = await this.sweep(
      (cursor) => this.repository.expiredRenewalHolds(now, cursor, BATCH),
      (booking) => this.lapseRenewal(booking.id, now),
    );
    return expired + lapsed;
  }

  /** Unpaid first period: the booking EXPIRES and its held classes are released. */
  async expireFirstHold(bookingId: string, now: Date): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      await this.repository.lockBooking(tx, bookingId);
      const booking = await this.repository.findBooking(bookingId, tx);
      if (booking?.status !== 'AWAITING_PAYMENT' || !booking.holdExpiresAt) {
        return false;
      }
      if (booking.holdExpiresAt > now) {
        return false;
      }
      const [first] = await this.repository.periods(bookingId, tx);
      const invoice = first ? await this.finance.findInvoiceForPeriod(first.id, tx) : null;
      if (inFlight(invoice)) {
        return false;
      }
      const changed = await this.repository.updateBookingIfStatus(
        tx,
        bookingId,
        ['AWAITING_PAYMENT'],
        { status: 'EXPIRED', holdExpiresAt: null, autoRenew: false },
      );
      if (!changed) {
        return false;
      }
      await this.repository.cancelUnpaidPeriods(tx, bookingId);
      const released = await this.classes.releaseTentative(
        tx,
        bookingId,
        'Payment not received in time',
      );
      if (voidable(invoice)) {
        await this.finance.voidInvoice(tx, invoice.id, 'Payment hold expired');
      }
      await this.lifecycle.record(tx, null, 'booking.expired', bookingId, { released });
      await this.events.publish(tx, 'booking.expired', {
        bookingId,
        payerId: booking.payerId,
        teacherId: booking.teacherId,
      });
      return true;
    });
  }

  /**
   * Unpaid renewal: the booking becomes PAST_DUE, stops renewing, and the
   * renewal's held classes are released. It completes once its paid classes end.
   */
  async lapseRenewal(bookingId: string, now: Date): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      await this.repository.lockBooking(tx, bookingId);
      const booking = await this.repository.findBooking(bookingId, tx);
      if (booking?.status !== 'CONFIRMED' || !booking.holdExpiresAt) {
        return false;
      }
      if (booking.holdExpiresAt > now) {
        return false;
      }
      const period = await this.repository.latestPeriod(bookingId, tx);
      if (period?.status !== 'PENDING_PAYMENT') {
        // Nothing awaits payment: a stale hold.
        await this.repository.updateBookingIfStatus(tx, bookingId, ['CONFIRMED'], {
          holdExpiresAt: null,
        });
        return false;
      }
      const invoice = await this.finance.findInvoiceForPeriod(period.id, tx);
      if (inFlight(invoice)) {
        return false;
      }
      const changed = await this.repository.updateBookingIfStatus(tx, bookingId, ['CONFIRMED'], {
        status: 'PAST_DUE',
        holdExpiresAt: null,
        autoRenew: false,
      });
      if (!changed) {
        return false;
      }
      await this.repository.updatePeriodIfStatus(tx, period.id, ['PENDING_PAYMENT'], 'CANCELLED');
      const released = await this.classes.releaseTentative(
        tx,
        bookingId,
        'Renewal not paid in time',
      );
      if (voidable(invoice)) {
        await this.finance.voidInvoice(tx, invoice.id, 'Renewal not paid in time');
      }
      await this.lifecycle.record(tx, null, 'booking.past_due', bookingId, {
        periodId: period.id,
        released,
      });
      await this.events.publish(tx, 'booking.past_due', {
        bookingId,
        periodId: period.id,
        payerId: booking.payerId,
        teacherId: booking.teacherId,
      });
      await this.lifecycle.maybeComplete(tx, bookingId);
      return true;
    });
  }

  /** Walks rows page by page; one failing booking never stops the rest. */
  private async sweep(
    page: (cursor: string | undefined) => Promise<Booking[]>,
    handle: (booking: Booking) => Promise<boolean>,
  ): Promise<number> {
    let cursor: string | undefined;
    let done = 0;
    for (let index = 0; index < MAX_PAGES; index += 1) {
      const rows = await page(cursor);
      for (const booking of rows) {
        try {
          done += (await handle(booking)) ? 1 : 0;
        } catch (error) {
          this.logger.error({ err: error, bookingId: booking.id }, 'Booking sweep failed');
        }
      }
      const last = rows.at(-1);
      if (rows.length < BATCH || !last) {
        break;
      }
      cursor = last.id;
    }
    return done;
  }
}
