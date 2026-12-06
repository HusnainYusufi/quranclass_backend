import {
  addDays,
  type Interval,
  type IsoDate,
  isoWeekday,
  zonedToUtc,
} from '../../../common/time/zoned.js';

/** A weekly class time: ISO weekday and minutes from local midnight. */
export interface WeeklySlot {
  readonly weekday: number;
  readonly startMinute: number;
}

const MINUTE_MS = 60_000;

export function sessionInterval(start: Date, durationMinutes: number): Interval {
  return { start, end: new Date(start.getTime() + durationMinutes * MINUTE_MS) };
}

export type WeeklySlotProblem = 'wrong-count' | 'duplicate-day' | 'crosses-midnight';

/** Checks a weekly pattern: one slot per class per week, one class a day, inside the day. */
export function checkWeeklySlots(
  slots: readonly WeeklySlot[],
  sessionsPerWeek: number,
  durationMinutes: number,
): WeeklySlotProblem | null {
  if (slots.length !== sessionsPerWeek) {
    return 'wrong-count';
  }
  if (new Set(slots.map((slot) => slot.weekday)).size !== slots.length) {
    return 'duplicate-day';
  }
  if (slots.some((slot) => slot.startMinute + durationMinutes > 1440)) {
    return 'crosses-midnight';
  }
  return null;
}

export interface GenerateStartsInput {
  readonly slots: readonly WeeklySlot[];
  /** IANA zone the slots are written in. */
  readonly timezone: string;
  /** First local date to consider. */
  readonly fromDate: IsoDate;
  /** Classes wanted. */
  readonly count: number;
  readonly durationMinutes: number;
  /** Classes may not start before this instant. */
  readonly notBefore: Date;
  /** Ustad time off and holidays: classes there are skipped and do not count. */
  readonly blocked: readonly Interval[];
  /** Stop looking after this many days. */
  readonly maxDays: number;
}

/**
 * Class start instants for one period (ARCHITECTURE §5.4): walks local dates
 * from `fromDate`, places each weekly slot in its zone (so wall-clock time
 * survives daylight saving), skips blocked times, and stops at `count`.
 * Returns fewer than `count` when the window runs out.
 */
export function generateStarts(input: GenerateStartsInput): Date[] {
  const starts: Date[] = [];
  const ordered = [...input.slots].sort((a, b) => a.startMinute - b.startMinute);
  for (let day = 0; day < input.maxDays && starts.length < input.count; day += 1) {
    const date = addDays(input.fromDate, day);
    const weekday = isoWeekday(date);
    for (const slot of ordered) {
      if (slot.weekday !== weekday || starts.length >= input.count) {
        continue;
      }
      const start = zonedToUtc(date, slot.startMinute, input.timezone);
      if (start < input.notBefore) {
        continue;
      }
      const interval = sessionInterval(start, input.durationMinutes);
      if (input.blocked.some((block) => interval.start < block.end && block.start < interval.end)) {
        continue;
      }
      starts.push(start);
    }
  }
  return starts;
}

/** True when any two classes overlap each other. */
export function hasInternalOverlap(starts: readonly Date[], durationMinutes: number): boolean {
  const sorted = [...starts].sort((a, b) => a.getTime() - b.getTime());
  return sorted.some((start, index) => {
    const previous = sorted[index - 1];
    return (
      previous !== undefined && start.getTime() < previous.getTime() + durationMinutes * MINUTE_MS
    );
  });
}

/**
 * When the payment hold ends: after `holdHours`, but at least an hour before
 * the first class, so an unpaid booking never reaches a class. Null when the
 * first class is too close to hold anything.
 */
export function holdUntil(now: Date, holdHours: number, firstStart: Date): Date | null {
  const byHours = now.getTime() + holdHours * 3_600_000;
  const beforeClass = firstStart.getTime() - 3_600_000;
  const hold = Math.min(byHours, beforeClass);
  return hold > now.getTime() ? new Date(hold) : null;
}
