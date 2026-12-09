/**
 * Ustad settlement cycles (`finance.settlementCycle`, PRD §9/§40): one
 * withdrawal per week or per calendar month, counted in the platform's time
 * zone. A cycle key names the period, for example `2026-W50` or `2026-12`,
 * and groups requests into payout batches.
 */

export type SettlementCycle = 'WEEKLY' | 'MONTHLY';

export const PLATFORM_TIME_ZONE = 'Asia/Karachi';

const DAY_MS = 24 * 60 * 60 * 1000;

interface LocalDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  /** Local wall time minus UTC, in milliseconds, at the given instant. */
  readonly offsetMs: number;
}

function localDate(instant: Date, timeZone: string): LocalDate {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const wall = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    offsetMs: wall - Math.floor(instant.getTime() / 1000) * 1000,
  };
}

/** ISO-8601 week of a calendar date: weeks start on Monday, week 1 holds the first Thursday. */
export function isoWeek(year: number, month: number, day: number): { year: number; week: number } {
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - weekday);
  const weekYear = date.getUTCFullYear();
  const firstDay = Date.UTC(weekYear, 0, 1);
  const week = Math.ceil(((date.getTime() - firstDay) / DAY_MS + 1) / 7);
  return { year: weekYear, week };
}

/** The cycle an instant falls in, e.g. `2026-W50` (weekly) or `2026-12` (monthly). */
export function settlementCycleKey(
  instant: Date,
  cycle: SettlementCycle,
  timeZone = PLATFORM_TIME_ZONE,
): string {
  const local = localDate(instant, timeZone);
  if (cycle === 'MONTHLY') {
    return `${local.year}-${String(local.month).padStart(2, '0')}`;
  }
  const { year, week } = isoWeek(local.year, local.month, local.day);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/**
 * When the next cycle starts: local midnight of the next Monday (weekly) or
 * of the first of next month (monthly). Uses the offset at `instant`, which
 * is exact for zones without daylight saving (Pakistan has none).
 */
export function nextSettlementCycleStart(
  instant: Date,
  cycle: SettlementCycle,
  timeZone = PLATFORM_TIME_ZONE,
): Date {
  const local = localDate(instant, timeZone);
  let next: number;
  if (cycle === 'MONTHLY') {
    next = Date.UTC(local.year, local.month, 1);
  } else {
    const today = Date.UTC(local.year, local.month - 1, local.day);
    const weekday = new Date(today).getUTCDay() || 7;
    next = today + (8 - weekday) * DAY_MS;
  }
  return new Date(next - local.offsetMs);
}
