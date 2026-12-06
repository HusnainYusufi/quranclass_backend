/**
 * Wall-clock time in an IANA time zone, without a date library. Recurring
 * classes are stored as weekday + minute-of-day + zone and turned into UTC
 * instants here, so the intended local time survives daylight-saving changes
 * (PRD §8).
 */

/** "YYYY-MM-DD" */
export type IsoDate = string;

export interface ZonedParts {
  readonly date: IsoDate;
  /** ISO weekday: 1 = Monday ... 7 = Sunday. */
  readonly weekday: number;
  /** Minutes since local midnight. */
  readonly minuteOfDay: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let cached = formatters.get(timeZone);
  if (!cached) {
    cached = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, cached);
  }
  return cached;
}

function parts(instant: Date, timeZone: string) {
  const values: Record<string, number> = {};
  for (const part of formatter(timeZone).formatToParts(instant)) {
    if (part.type !== 'literal') {
      values[part.type] = Number(part.value);
    }
  }
  return values as Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', number>;
}

/** Offset of the zone from UTC at an instant, in milliseconds (Karachi: +5 h). */
export function zoneOffsetMs(instant: Date, timeZone: string): number {
  const p = parts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The UTC instant of a local date and minute-of-day in a zone. */
export function zonedToUtc(date: IsoDate, minuteOfDay: number, timeZone: string): Date {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const guess = Date.UTC(year, month - 1, day, 0, minuteOfDay);
  const first = zoneOffsetMs(new Date(guess), timeZone);
  const candidate = guess - first;
  const second = zoneOffsetMs(new Date(candidate), timeZone);
  return new Date(second === first ? candidate : guess - second);
}

/** Local date, weekday and minute-of-day of an instant in a zone. */
export function utcToZoned(instant: Date, timeZone: string): ZonedParts {
  const p = parts(instant, timeZone);
  const date = `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
  return { date, weekday: isoWeekday(date), minuteOfDay: p.hour * 60 + p.minute };
}

export function isoWeekday(date: IsoDate): number {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

export function toIsoDate(value: Date): IsoDate {
  return value.toISOString().slice(0, 10);
}

/** A DATE column value (midnight UTC) for an ISO date. */
export function dateOnly(date: IsoDate): Date {
  return new Date(`${date}T00:00:00Z`);
}

export interface Interval {
  readonly start: Date;
  readonly end: Date;
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}
