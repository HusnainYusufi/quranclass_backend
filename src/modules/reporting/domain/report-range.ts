import { InvalidInputError } from '../../../common/errors/domain-error.js';

/** A calendar date, YYYY-MM-DD, in the report's time zone. */
export type IsoDate = string;

/** Inclusive calendar range, read in the report's time zone. */
export interface DateRange {
  readonly from: IsoDate;
  readonly to: IsoDate;
}

const DAY_MS = 86_400_000;

/** The calendar date of an instant in a time zone. */
export function localDate(instant: Date, timeZone: string): IsoDate {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Days in an inclusive range: the same date twice is one day. */
export function rangeDays(range: DateRange): number {
  return Math.round((Date.parse(range.to) - Date.parse(range.from)) / DAY_MS) + 1;
}

export function firstOfMonth(date: IsoDate, monthsBack = 0): IsoDate {
  const [year, month] = date.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(year, month - 1 - monthsBack, 1));
  return first.toISOString().slice(0, 10);
}

/** Every month a range touches, as YYYY-MM, oldest first. */
export function monthsIn(range: DateRange): string[] {
  const months: string[] = [];
  let cursor = firstOfMonth(range.from);
  const last = range.to.slice(0, 7);
  while (cursor.slice(0, 7) <= last) {
    months.push(cursor.slice(0, 7));
    cursor = addDays(cursor, 32).slice(0, 8) + '01';
  }
  return months;
}

export interface RangeDefaults {
  /** Start used when `from` is missing. */
  readonly defaultFrom: (to: IsoDate) => IsoDate;
  readonly maxDays: number;
}

/** Fills in a missing end (today) or start, and refuses backwards or oversized ranges. */
export function resolveRange(
  input: { from?: IsoDate | undefined; to?: IsoDate | undefined },
  today: IsoDate,
  defaults: RangeDefaults,
): DateRange {
  const to = input.to ?? today;
  const range = { from: input.from ?? defaults.defaultFrom(to), to };
  if (range.from > range.to) {
    throw new InvalidInputError('range-backwards', '"from" must be on or before "to".', range);
  }
  if (rangeDays(range) > defaults.maxDays) {
    throw new InvalidInputError(
      'range-too-long',
      `A report covers at most ${defaults.maxDays} days.`,
      { ...range, maxDays: defaults.maxDays },
    );
  }
  return range;
}

/** part / whole in basis points (10000 = 100%), or null with nothing to divide by. */
export function rateBp(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part * 10_000) / whole) : null;
}
