import {
  addDays,
  type Interval,
  type IsoDate,
  isoWeekday,
  utcToZoned,
  zonedToUtc,
} from '../../../common/time/zoned.js';

/** A weekly window: ISO weekday and minutes from local midnight, in `timezone`. */
export interface WeeklyWindow {
  readonly weekday: number;
  readonly startMinute: number;
  readonly endMinute: number;
  readonly timezone: string;
}

const MINUTE_MS = 60_000;

/** Turns weekly windows into UTC intervals overlapping [from, to). */
export function expandWindows(windows: readonly WeeklyWindow[], from: Date, to: Date): Interval[] {
  const result: Interval[] = [];
  const byZone = new Map<string, WeeklyWindow[]>();
  for (const window of windows) {
    const list = byZone.get(window.timezone) ?? [];
    list.push(window);
    byZone.set(window.timezone, list);
  }
  for (const [timezone, zoneWindows] of byZone) {
    // One local day either side covers zone offsets.
    let date: IsoDate = addDays(utcToZoned(from, timezone).date, -1);
    const lastDate = addDays(utcToZoned(to, timezone).date, 1);
    while (date <= lastDate) {
      const weekday = isoWeekday(date);
      for (const window of zoneWindows) {
        if (window.weekday !== weekday) {
          continue;
        }
        const start = zonedToUtc(date, window.startMinute, timezone);
        const end = zonedToUtc(date, window.endMinute, timezone);
        const clipped = clip({ start, end }, from, to);
        if (clipped) {
          result.push(clipped);
        }
      }
      date = addDays(date, 1);
    }
  }
  return mergeIntervals(result);
}

function clip(interval: Interval, from: Date, to: Date): Interval | null {
  const start = interval.start < from ? from : interval.start;
  const end = interval.end > to ? to : interval.end;
  return start < end ? { start, end } : null;
}

/** Sorts and merges overlapping or touching intervals. */
export function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => a.start.getTime() - b.start.getTime());
  const merged: Interval[] = [];
  for (const interval of sorted) {
    const last = merged.at(-1);
    if (last && interval.start <= last.end) {
      if (interval.end > last.end) {
        merged[merged.length - 1] = { start: last.start, end: interval.end };
      }
      continue;
    }
    merged.push(interval);
  }
  return merged;
}

/** `base` minus every interval in `remove`. */
export function subtractIntervals(
  base: readonly Interval[],
  remove: readonly Interval[],
): Interval[] {
  const cuts = mergeIntervals(remove);
  const result: Interval[] = [];
  for (const interval of mergeIntervals(base)) {
    let pieces: Interval[] = [interval];
    for (const cut of cuts) {
      const next: Interval[] = [];
      for (const piece of pieces) {
        if (cut.end <= piece.start || cut.start >= piece.end) {
          next.push(piece);
          continue;
        }
        if (cut.start > piece.start) {
          next.push({ start: piece.start, end: cut.start });
        }
        if (cut.end < piece.end) {
          next.push({ start: cut.end, end: piece.end });
        }
      }
      pieces = next;
    }
    result.push(...pieces);
  }
  return result;
}

/** True when `inner` lies completely inside one of the (merged) intervals. */
export function isCovered(inner: Interval, intervals: readonly Interval[]): boolean {
  return mergeIntervals(intervals).some(
    (interval) => interval.start <= inner.start && inner.end <= interval.end,
  );
}

/**
 * Start times on a local grid (for example every 30 minutes past the hour in
 * the Ustad's zone) where a class of `durationMinutes` fits inside a free
 * interval and starts no earlier than `notBefore`.
 */
export function startSlots(
  free: readonly Interval[],
  durationMinutes: number,
  gridMinutes: number,
  notBefore: Date,
  timezone: string,
): Date[] {
  const slots: Date[] = [];
  const durationMs = durationMinutes * MINUTE_MS;
  for (const interval of mergeIntervals(free)) {
    let cursor = interval.start < notBefore ? notBefore : interval.start;
    // Drop seconds, then move forward to the next grid line in local time.
    cursor = new Date(Math.ceil(cursor.getTime() / MINUTE_MS) * MINUTE_MS);
    const offset = utcToZoned(cursor, timezone).minuteOfDay % gridMinutes;
    if (offset !== 0) {
      cursor = new Date(cursor.getTime() + (gridMinutes - offset) * MINUTE_MS);
    }
    while (cursor.getTime() + durationMs <= interval.end.getTime()) {
      slots.push(cursor);
      cursor = new Date(cursor.getTime() + gridMinutes * MINUTE_MS);
    }
  }
  return slots;
}

/** A platform holiday as a UTC interval: whole local days in `timezone`. */
export function holidayInterval(startsOn: IsoDate, endsOn: IsoDate, timezone: string): Interval {
  return {
    start: zonedToUtc(startsOn, 0, timezone),
    end: zonedToUtc(addDays(endsOn, 1), 0, timezone),
  };
}

/** True when windows of the same weekday overlap each other. */
export function hasOverlappingWindows(
  windows: readonly { weekday: number; startMinute: number; endMinute: number }[],
): boolean {
  const sorted = [...windows].sort(
    (a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute,
  );
  return sorted.some((window, index) => {
    const previous = sorted[index - 1];
    return (
      previous !== undefined &&
      previous.weekday === window.weekday &&
      window.startMinute < previous.endMinute
    );
  });
}

/** True when the interval overlaps any of the others. */
export function overlapsAny(interval: Interval, others: readonly Interval[]): boolean {
  return others.some((other) => interval.start < other.end && other.start < interval.end);
}
