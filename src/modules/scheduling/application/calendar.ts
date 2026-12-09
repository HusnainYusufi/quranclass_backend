import { Injectable } from '@nestjs/common';
import type { Interval } from '../../../common/time/zoned.js';
import { addDays, dateOnly, toIsoDate } from '../../../common/time/zoned.js';
import {
  expandWindows,
  holidayInterval,
  mergeIntervals,
  subtractIntervals,
} from '../domain/availability.js';
import { SchedulingRepository } from '../infrastructure/scheduling.repository.js';
import { HOLIDAY_TIMEZONE } from '../scheduling.contracts.js';

/** Reads an Ustad's availability as UTC intervals. */
@Injectable()
export class Calendar {
  constructor(private readonly repository: SchedulingRepository) {}

  async windows(teacherId: string, from: Date, to: Date): Promise<Interval[]> {
    const rules = await this.repository.rules(teacherId);
    return expandWindows(rules, from, to);
  }

  /** The Ustad's own exceptions (leave, breaks, blocks) overlapping [from, to). */
  async exceptionRanges(teacherId: string, from: Date, to: Date): Promise<Interval[]> {
    const rows = await this.repository.exceptions(teacherId, from, to);
    return mergeIntervals(rows.map((row) => ({ start: row.startsAt, end: row.endsAt })));
  }

  /** Platform holidays overlapping [from, to), in Pakistan time. */
  async holidayRanges(from: Date, to: Date): Promise<Interval[]> {
    const rows = await this.repository.holidays(
      dateOnly(addDays(toIsoDate(from), -1)),
      dateOnly(addDays(toIsoDate(to), 1)),
    );
    return mergeIntervals(
      rows
        .map((row) =>
          holidayInterval(toIsoDate(row.startsOn), toIsoDate(row.endsOn), HOLIDAY_TIMEZONE),
        )
        .filter((interval) => interval.start < to && interval.end > from),
    );
  }

  async blocked(teacherId: string, from: Date, to: Date): Promise<Interval[]> {
    const [exceptions, holidays] = await Promise.all([
      this.repository.exceptions(teacherId, from, to),
      this.repository.holidays(
        dateOnly(addDays(toIsoDate(from), -1)),
        dateOnly(addDays(toIsoDate(to), 1)),
      ),
    ]);
    return mergeIntervals([
      ...exceptions.map((exception) => ({ start: exception.startsAt, end: exception.endsAt })),
      ...holidays
        .map((holiday) =>
          holidayInterval(toIsoDate(holiday.startsOn), toIsoDate(holiday.endsOn), HOLIDAY_TIMEZONE),
        )
        .filter((interval) => interval.start < to && interval.end > from),
    ]);
  }

  /** A learner's time off overlapping [from, to), as UTC intervals in their zone. */
  async learnerBlocked(studentId: string, from: Date, to: Date): Promise<Interval[]> {
    const rows = await this.repository.learnerTimeOff(
      [studentId],
      dateOnly(addDays(toIsoDate(from), -1)),
      dateOnly(addDays(toIsoDate(to), 1)),
    );
    return mergeIntervals(
      rows
        .map((row) => holidayInterval(toIsoDate(row.startsOn), toIsoDate(row.endsOn), row.timezone))
        .filter((interval) => interval.start < to && interval.end > from),
    );
  }

  async available(teacherId: string, from: Date, to: Date): Promise<Interval[]> {
    const [windows, blocked] = await Promise.all([
      this.windows(teacherId, from, to),
      this.blocked(teacherId, from, to),
    ]);
    return subtractIntervals(windows, blocked);
  }
}
