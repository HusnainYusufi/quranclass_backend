import { Injectable } from '@nestjs/common';
import type { Interval } from '../../common/time/zoned.js';
import { Calendar } from './application/calendar.js';
import { isCovered, mergeIntervals, overlapsAny } from './domain/availability.js';

/**
 * The scheduling module's API (PRD §8). Availability is the Ustad's weekly
 * windows minus their exceptions and platform holidays. Booked sessions are
 * not subtracted here; callers combine this with ClassesFacade.busyIntervals.
 */
@Injectable()
export class SchedulingFacade {
  constructor(private readonly calendar: Calendar) {}

  /** Teaching windows in [from, to), as UTC intervals, minus exceptions and holidays. */
  availableWindows(teacherId: string, from: Date, to: Date): Promise<Interval[]> {
    return this.calendar.available(teacherId, from, to);
  }

  /** Exceptions and holidays overlapping [from, to), as UTC intervals. */
  blockedRanges(teacherId: string, from: Date, to: Date): Promise<Interval[]> {
    return this.calendar.blocked(teacherId, from, to);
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
}
