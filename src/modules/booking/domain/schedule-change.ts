import { type Interval, type IsoDate, zonedToUtc } from '../../../common/time/zoned.js';

const HOUR_MS = 3_600_000;

export interface PlannedMove {
  readonly sessionId: string;
  readonly from: Date;
  readonly to: Date;
}

/**
 * Classes starting before this instant keep their time: the new pattern
 * starts on `effectiveFrom` (local midnight in the booking's zone), and a
 * class can only be moved up to the reschedule notice before it starts.
 */
export function changeCutoff(
  effectiveFrom: IsoDate,
  timezone: string,
  now: Date,
  noticeHours: number,
): Date {
  const fromDate = zonedToUtc(effectiveFrom, 0, timezone).getTime();
  const notice = now.getTime() + noticeHours * HOUR_MS;
  return new Date(Math.max(fromDate, notice));
}

/**
 * Pairs the classes to move, earliest first, with the new pattern's start
 * times, earliest first. Classes already at their new time are left out.
 * Returns null when there are fewer new times than classes.
 */
export function pairMoves(
  affected: readonly { readonly id: string; readonly startsAt: Date }[],
  newStarts: readonly Date[],
): PlannedMove[] | null {
  if (newStarts.length < affected.length) {
    return null;
  }
  const sessions = [...affected].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const starts = [...newStarts].sort((a, b) => a.getTime() - b.getTime());
  const moves: PlannedMove[] = [];
  sessions.forEach((session, index) => {
    const to = starts[index];
    if (to && to.getTime() !== session.startsAt.getTime()) {
      moves.push({ sessionId: session.id, from: session.startsAt, to });
    }
  });
  return moves;
}

/** The first new interval that overlaps a taken one, or null. */
export function firstOverlap(
  intervals: readonly Interval[],
  taken: readonly Interval[],
): Interval | null {
  return (
    intervals.find((interval) =>
      taken.some((other) => interval.start < other.end && other.start < interval.end),
    ) ?? null
  );
}
