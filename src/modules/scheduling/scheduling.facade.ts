import { Injectable } from '@nestjs/common';
import type { Interval } from '../../common/time/zoned.js';
import type { Tx } from '../../infrastructure/prisma/prisma.service.js';
import { Calendar } from './application/calendar.js';
import { isCovered, mergeIntervals, overlapsAny } from './domain/availability.js';
import { SchedulingRepository } from './infrastructure/scheduling.repository.js';

/**
 * The scheduling module's API (PRD §8). Availability is the Ustad's weekly
 * windows minus their exceptions and platform holidays. Booked sessions are
 * not subtracted here; callers combine this with ClassesFacade.busyIntervals
 * and with `reservedIntervals` (next-period holds of monthly learners).
 */
@Injectable()
export class SchedulingFacade {
  constructor(
    private readonly calendar: Calendar,
    private readonly repository: SchedulingRepository,
  ) {}

  /** Teaching windows in [from, to), as UTC intervals, minus exceptions and holidays. */
  availableWindows(teacherId: string, from: Date, to: Date): Promise<Interval[]> {
    return this.calendar.available(teacherId, from, to);
  }

  /** Exceptions and holidays overlapping [from, to), as UTC intervals. */
  blockedRanges(teacherId: string, from: Date, to: Date): Promise<Interval[]> {
    return this.calendar.blocked(teacherId, from, to);
  }

  /** The learner's time off overlapping [from, to), as UTC intervals. */
  learnerBlockedRanges(studentId: string, from: Date, to: Date): Promise<Interval[]> {
    return this.calendar.learnerBlocked(studentId, from, to);
  }

  /**
   * Everything a new period of classes must skip: the Ustad's time off,
   * platform holidays and the learner's time off.
   */
  async bookingBlockedRanges(
    teacherId: string,
    studentId: string,
    from: Date,
    to: Date,
  ): Promise<Interval[]> {
    const [ustad, learner] = await Promise.all([
      this.calendar.blocked(teacherId, from, to),
      this.calendar.learnerBlocked(studentId, from, to),
    ]);
    return mergeIntervals([...ustad, ...learner]);
  }

  /** True when every interval lies inside a teaching window and outside blocked ranges. */
  async coversAll(teacherId: string, intervals: readonly Interval[]): Promise<boolean> {
    const sorted = mergeIntervals(intervals);
    const first = sorted[0];
    const last = sorted.at(-1);
    if (!first || !last) {
      return true;
    }
    const from = first.start;
    const to = last.end;
    const [windows, blocked] = await Promise.all([
      this.calendar.windows(teacherId, from, to),
      this.calendar.blocked(teacherId, from, to),
    ]);
    return intervals.every(
      (interval) => isCovered(interval, windows) && !overlapsAny(interval, blocked),
    );
  }

  /** True when any interval overlaps the Ustad's time off or a platform holiday. */
  async hitsBlocked(teacherId: string, intervals: readonly Interval[]): Promise<boolean> {
    const sorted = mergeIntervals(intervals);
    const first = sorted[0];
    const last = sorted.at(-1);
    if (!first || !last) {
      return false;
    }
    const blocked = await this.calendar.blocked(teacherId, first.start, last.end);
    return intervals.some((interval) => overlapsAny(interval, blocked));
  }

  /**
   * Next-period class times held for monthly learners (PRD §8), for an Ustad
   * or a learner, overlapping [from, to). A booking's own holds can be left out.
   */
  async reservedIntervals(
    filter: { teacherId?: string; studentId?: string },
    from: Date,
    to: Date,
    exceptBookingId?: string,
  ): Promise<Interval[]> {
    const rows = await this.repository.reservations(filter, from, to, exceptBookingId);
    return rows.map((row) => ({ start: row.startsAt, end: row.endsAt }));
  }

  /** The booking's held next-period times, in order. */
  async bookingReservations(bookingId: string, tx?: Tx): Promise<Interval[]> {
    const rows = await this.repository.bookingReservations(bookingId, tx);
    return rows.map((row) => ({ start: row.startsAt, end: row.endsAt }));
  }

  /** Replaces a booking's next-period holds, in the caller's transaction. */
  replaceReservations(
    tx: Tx,
    input: {
      bookingId: string;
      teacherId: string;
      studentId: string;
      intervals: readonly Interval[];
    },
  ): Promise<void> {
    return this.repository.replaceReservations(
      tx,
      input.bookingId,
      input.intervals.map((interval) => ({
        teacherId: input.teacherId,
        studentId: input.studentId,
        startsAt: interval.start,
        endsAt: interval.end,
      })),
    );
  }

  /** Drops a booking's next-period holds (renewal stopped, booking ended). */
  releaseReservations(tx: Tx, bookingId: string): Promise<number> {
    return this.repository.deleteReservations(tx, bookingId);
  }
}
