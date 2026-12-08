import { Injectable } from '@nestjs/common';
import { addDays, toIsoDate, utcToZoned, zonedToUtc } from '../../../common/time/zoned.js';
import type { Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { SchedulingFacade } from '../../scheduling/index.js';
import { generateStarts, sessionInterval } from '../domain/schedule.js';
import { BookingRepository } from '../infrastructure/booking.repository.js';
import { parseWeeklySlots } from './views.js';

const DAY_MS = 86_400_000;
/** Matches the renewal's own search window. */
const SEARCH_DAYS = 84;

/**
 * Holds a monthly learner's weekly times for the next period (PRD §8), so
 * nobody else books them before the renewal is issued. The holds are
 * recomputed whenever the booking's state or pattern changes and dropped
 * when renewal cannot or will not happen.
 */
@Injectable()
export class BookingReservations {
  constructor(
    private readonly repository: BookingRepository,
    private readonly scheduling: SchedulingFacade,
  ) {}

  /** Recomputes the holds from the booking's current state. Returns how many are held. */
  async refresh(tx: Tx, bookingId: string, now: Date = new Date()): Promise<number> {
    const booking = await this.repository.findBooking(bookingId, tx);
    if (
      !booking ||
      booking.type !== 'MONTHLY' ||
      booking.status !== 'CONFIRMED' ||
      !booking.autoRenew
    ) {
      await this.scheduling.releaseReservations(tx, bookingId);
      return 0;
    }
    const latest = await this.repository.latestPeriod(bookingId, tx);
    if (latest?.status !== 'PAID') {
      // An issued, unpaid renewal holds its own (tentative) sessions.
      await this.scheduling.releaseReservations(tx, bookingId);
      return 0;
    }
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
      notBefore: now,
      blocked,
      maxDays: SEARCH_DAYS,
    });
    await this.scheduling.replaceReservations(tx, {
      bookingId,
      teacherId: booking.teacherId,
      studentId: booking.studentId,
      intervals: starts.map((start) => sessionInterval(start, booking.durationMinutes)),
    });
    return starts.length;
  }

  release(tx: Tx, bookingId: string): Promise<number> {
    return this.scheduling.releaseReservations(tx, bookingId);
  }
}
