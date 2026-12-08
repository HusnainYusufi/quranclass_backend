import { Injectable, Logger } from '@nestjs/common';
import { DomainError } from '../../../common/errors/domain-error.js';
import {
  addDays,
  dateOnly,
  toIsoDate,
  utcToZoned,
  zonedToUtc,
} from '../../../common/time/zoned.js';
import type { Booking, BookingPeriod } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { CatalogFacade } from '../../catalog/index.js';
import { ClassesFacade } from '../../classes/index.js';
import { FinanceFacade } from '../../finance/index.js';
import { SchedulingFacade } from '../../scheduling/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { TeachersFacade } from '../../teachers/index.js';
import { generateStarts, sessionInterval } from '../domain/schedule.js';
import { BookingRepository } from '../infrastructure/booking.repository.js';
import { BookingLifecycle } from './lifecycle.service.js';
import { BookingReservations } from './reservations.service.js';
import { parseWeeklySlots } from './views.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const BATCH = 100;
const MAX_PAGES = 20;
const SEARCH_DAYS = 84;
/** The renewal's first class must leave at least this long to pay. */
const MIN_LEAD_MS = 2 * HOUR_MS;

type Plan =
  | { readonly ok: true; readonly starts: Date[]; readonly latest: BookingPeriod }
  | { readonly ok: false; readonly reason: string }
  | null;

/**
 * Monthly renewal (PRD §8 and §9): when few paid classes are left, the next
 * period's classes are held and its invoice is issued at the same price.
 * It lapses to PAST_DUE if unpaid by an hour before its first class.
 */
@Injectable()
export class RenewalService {
  private readonly logger = new Logger(RenewalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: BookingRepository,
    private readonly lifecycle: BookingLifecycle,
    private readonly catalog: CatalogFacade,
    private readonly classes: ClassesFacade,
    private readonly finance: FinanceFacade,
    private readonly scheduling: SchedulingFacade,
    private readonly teachers: TeachersFacade,
    private readonly settings: SettingsFacade,
    private readonly events: EventBus,
    private readonly reservations: BookingReservations,
  ) {}

  async run(): Promise<number> {
    const notice = await this.settings.get('booking.renewalNoticeSessions');
    let cursor: string | undefined;
    let renewed = 0;
    for (let index = 0; index < MAX_PAGES; index += 1) {
      const rows = await this.repository.renewalCandidates(cursor, BATCH);
      for (const booking of rows) {
        try {
          renewed += (await this.renew(booking, notice)) ? 1 : 0;
        } catch (error) {
          this.logger.error({ err: error, bookingId: booking.id }, 'Renewal failed');
        }
      }
      const last = rows.at(-1);
      if (rows.length < BATCH || !last) {
        break;
      }
      cursor = last.id;
    }
    return renewed;
  }

  /** Issues the next period when due. Returns true when a renewal was created. */
  async renew(booking: Booking, notice: number): Promise<boolean> {
    const plan = await this.plan(booking, notice);
    if (!plan) {
      return false;
    }
    if (!plan.ok) {
      await this.stop(booking, plan.reason);
      return false;
    }
    try {
      return await this.issue(booking, plan.latest, plan.starts);
    } catch (error) {
      if (error instanceof DomainError && error.code === 'slot-unavailable') {
        await this.stop(booking, 'slot-unavailable');
        return false;
      }
      throw error;
    }
  }

  private async plan(booking: Booking, notice: number): Promise<Plan> {
    if (booking.type !== 'MONTHLY') {
      return null;
    }
    const latest = await this.repository.latestPeriod(booking.id);
    if (latest?.status !== 'PAID') {
      return null;
    }
    const stats = await this.classes.bookingSessionStats(booking.id);
    if (stats.tentative > 0 || stats.upcoming > notice) {
      return null;
    }
    try {
      await this.teachers.getBookable(booking.teacherId, false);
    } catch (error) {
      if (error instanceof DomainError) {
        return { ok: false, reason: 'ustad-unavailable' };
      }
      throw error;
    }
    const now = new Date();
    const nextDay = addDays(toIsoDate(latest.endsOn), 1);
    const today = utcToZoned(now, booking.timezone).date;
    const fromDate = nextDay > today ? nextDay : today;
    const from = zonedToUtc(fromDate, 0, booking.timezone);
    const blocked = await this.scheduling.bookingBlockedRanges(
      booking.teacherId,
      booking.studentId,
      from,
      new Date(from.getTime() + (SEARCH_DAYS + 1) * DAY_MS),
    );
    const starts = generateStarts({
      slots: parseWeeklySlots(booking.weeklySlots),
      timezone: booking.timezone,
      fromDate,
      count: latest.sessionCount,
      durationMinutes: booking.durationMinutes,
      notBefore: new Date(now.getTime() + MIN_LEAD_MS),
      blocked,
      maxDays: SEARCH_DAYS,
    });
    if (starts.length < latest.sessionCount) {
      return { ok: false, reason: 'schedule-unavailable' };
    }
    const intervals = starts.map((start) => sessionInterval(start, booking.durationMinutes));
    if (!(await this.scheduling.coversAll(booking.teacherId, intervals))) {
      return { ok: false, reason: 'outside-availability' };
    }
    return { ok: true, starts, latest };
  }

  private async issue(booking: Booking, latest: BookingPeriod, starts: Date[]): Promise<boolean> {
    const first = starts[0];
    const last = starts.at(-1);
    if (!first || !last) {
      return false;
    }
    const hold = new Date(first.getTime() - HOUR_MS);
    const pkg = await this.catalog.findPackage(booking.packageId);
    const teacher = await this.teachers.findSummary(booking.teacherId);
    return this.prisma.$transaction(async (tx) => {
      await this.repository.lockBooking(tx, booking.id);
      const claimed = await this.repository.updateBookingIfStatus(
        tx,
        booking.id,
        ['CONFIRMED'],
        { holdExpiresAt: hold },
        { autoRenew: true, holdExpiresAt: null },
      );
      if (!claimed) {
        return false;
      }
      const period = await this.repository.createPeriod(tx, {
        bookingId: booking.id,
        sequence: latest.sequence + 1,
        startsOn: dateOnly(utcToZoned(first, booking.timezone).date),
        endsOn: dateOnly(utcToZoned(last, booking.timezone).date),
        sessionCount: starts.length,
        priceMinor: latest.priceMinor,
        currency: latest.currency,
      });
      // The held next-period times become real (tentative) sessions now.
      await this.reservations.release(tx, booking.id);
      await this.classes.createSessions(tx, {
        bookingId: booking.id,
        periodId: period.id,
        teacherId: booking.teacherId,
        studentId: booking.studentId,
        kind: 'REGULAR',
        durationMinutes: booking.durationMinutes,
        startsAt: starts,
        holdExpiresAt: hold,
      });
      const invoice = await this.finance.createInvoice(tx, {
        payerId: booking.payerId,
        bookingId: booking.id,
        periodId: period.id,
        teacherId: booking.teacherId,
        description: `${pkg?.name ?? 'Monthly classes'} with ${teacher?.displayName ?? 'Ustad'}: period ${period.sequence}`,
        subtotalMinor: latest.priceMinor,
        currency: latest.currency,
        couponCode: null,
        bookingType: booking.type,
        dueAt: hold,
      });
      await this.lifecycle.record(tx, null, 'booking.renewal_issued', booking.id, {
        periodId: period.id,
        sequence: period.sequence,
        invoiceId: invoice.id,
        sessions: starts.length,
      });
      await this.events.publish(tx, 'booking.renewal_due', {
        bookingId: booking.id,
        periodId: period.id,
        invoiceId: invoice.id,
        payerId: booking.payerId,
      });
      return true;
    });
  }

  /**
   * Renewal cannot continue: the booking ends after its paid classes. Never
   * silent (PRD §20): payer, learner and Ustad are told why and what next.
   */
  private async stop(booking: Booking, reason: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const stopped = await this.repository.updateBookingIfStatus(
        tx,
        booking.id,
        ['CONFIRMED'],
        { autoRenew: false },
        { autoRenew: true, holdExpiresAt: null },
      );
      if (!stopped) {
        return;
      }
      await this.reservations.release(tx, booking.id);
      const remaining = await this.classes.upcomingSessionsBetween(
        { bookingId: booking.id },
        new Date(),
        new Date(Date.now() + 366 * DAY_MS),
        { tx },
      );
      const lastClassAt = remaining.at(-1)?.startsAt.toISOString() ?? null;
      await this.lifecycle.record(tx, null, 'booking.renewal_stopped', booking.id, {
        reason,
        lastClassAt,
      });
      await this.events.publish(tx, 'booking.renewal_stopped', {
        bookingId: booking.id,
        payerId: booking.payerId,
        teacherId: booking.teacherId,
        studentId: booking.studentId,
        reason,
        lastClassAt,
      });
      await this.lifecycle.maybeComplete(tx, booking.id);
    });
  }
}
