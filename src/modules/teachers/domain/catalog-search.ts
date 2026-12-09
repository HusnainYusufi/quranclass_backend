import {
  addDays,
  type Interval,
  type IsoDate,
  isoWeekday,
  utcToZoned,
  zonedToUtc,
} from '../../../common/time/zoned.js';

/**
 * Marketplace search rules that the database cannot express directly (PRD §7,
 * AC-07): minimum rating, the days and times a learner wants classes, and
 * sorting. Pure functions over a small projection of each ACTIVE Ustad.
 */

export const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;
export type WeekdayCode = (typeof WEEKDAYS)[number];

/**
 * Parts of the day, in the searcher's time zone. NIGHT wraps past midnight,
 * so 21:00–05:00 belongs to the day it starts on.
 */
export const DAY_PARTS = {
  MORNING: { startMinute: 5 * 60, endMinute: 12 * 60 },
  AFTERNOON: { startMinute: 12 * 60, endMinute: 17 * 60 },
  EVENING: { startMinute: 17 * 60, endMinute: 21 * 60 },
  NIGHT: { startMinute: 21 * 60, endMinute: 29 * 60 },
} as const;
export type DayPart = keyof typeof DAY_PARTS;
export const DAY_PART_KEYS = Object.keys(DAY_PARTS) as DayPart[];

export const CATALOG_SORTS = [
  'recommended',
  'rating',
  'experience',
  'price-asc',
  'price-desc',
  'newest',
] as const;
export type CatalogSort = (typeof CATALOG_SORTS)[number];

/** The shortest class; a window shorter than this cannot hold one. */
export const MIN_MATCH_MINUTES = 30;
/** How far ahead weekly windows are matched: one full week. */
const LOOKAHEAD_DAYS = 7;
const MINUTE_MS = 60_000;

export interface WeeklyWindow {
  /** ISO weekday: 1 = Monday ... 7 = Sunday. */
  readonly weekday: number;
  readonly startMinute: number;
  readonly endMinute: number;
  /** IANA zone the window is written in. */
  readonly timezone: string;
}

export interface ScheduleFilter {
  /** ISO weekdays in the searcher's zone; empty means any day. */
  readonly weekdays: readonly number[];
  /** Parts of the day in the searcher's zone; empty means any time. */
  readonly parts: readonly DayPart[];
  /** The searcher's IANA zone. */
  readonly timeZone: string;
}

export interface CatalogCandidate {
  readonly id: string;
  readonly rank: string | null;
  readonly ratingSum: number;
  readonly ratingCount: number;
  readonly completedClasses: number;
  readonly yearsExperience: number;
  readonly hourlyRateMinor: number | null;
  readonly monthlyRateMinor: number | null;
  readonly publishedAt: Date | null;
  readonly approvedAt: Date | null;
  readonly windows?: readonly WeeklyWindow[];
}

export function weekdayNumber(code: WeekdayCode): number {
  return WEEKDAYS.indexOf(code) + 1;
}

/** Average rating with one decimal, or null with no ratings. */
export function averageRating(candidate: Pick<CatalogCandidate, 'ratingSum' | 'ratingCount'>) {
  return candidate.ratingCount > 0 ? candidate.ratingSum / candidate.ratingCount : null;
}

/** Ustads with at least one rating whose average reaches `minRating`. */
export function meetsMinRating(
  candidate: Pick<CatalogCandidate, 'ratingSum' | 'ratingCount'>,
  minRating: number,
): boolean {
  return candidate.ratingCount > 0 && candidate.ratingSum >= minRating * candidate.ratingCount;
}

function expandWindows(windows: readonly WeeklyWindow[], from: Date, to: Date): Interval[] {
  const result: Interval[] = [];
  for (const window of windows) {
    let date: IsoDate = addDays(utcToZoned(from, window.timezone).date, -1);
    const last = addDays(utcToZoned(to, window.timezone).date, 1);
    while (date <= last) {
      if (isoWeekday(date) === window.weekday) {
        const start = zonedToUtc(date, window.startMinute, window.timezone);
        const end = zonedToUtc(date, window.endMinute, window.timezone);
        if (end > from && start < to) {
          result.push({ start, end });
        }
      }
      date = addDays(date, 1);
    }
  }
  return result;
}

/** The searcher's wanted times over the next week, as UTC intervals. */
export function wantedIntervals(filter: ScheduleFilter, from: Date, to: Date): Interval[] {
  const result: Interval[] = [];
  const parts = filter.parts.length > 0 ? filter.parts.map((part) => DAY_PARTS[part]) : [null];
  let date: IsoDate = addDays(utcToZoned(from, filter.timeZone).date, -1);
  const last = addDays(utcToZoned(to, filter.timeZone).date, 1);
  while (date <= last) {
    if (filter.weekdays.length === 0 || filter.weekdays.includes(isoWeekday(date))) {
      for (const part of parts) {
        const startMinute = part?.startMinute ?? 0;
        const endMinute = part?.endMinute ?? 24 * 60;
        // zonedToUtc takes minutes of one day; NIGHT's end falls on the next date.
        const start = zonedToUtc(date, startMinute, filter.timeZone);
        const end =
          endMinute > 24 * 60
            ? zonedToUtc(addDays(date, 1), endMinute - 24 * 60, filter.timeZone)
            : zonedToUtc(date, endMinute, filter.timeZone);
        result.push({ start, end });
      }
    }
    date = addDays(date, 1);
  }
  return result;
}

function overlapMinutes(a: Interval, b: Interval): number {
  const start = Math.max(a.start.getTime(), b.start.getTime());
  const end = Math.min(a.end.getTime(), b.end.getTime());
  return end > start ? (end - start) / MINUTE_MS : 0;
}

/**
 * True when the Ustad's weekly teaching windows leave room for at least one
 * class inside the wanted days and times during the coming week. Exceptions
 * and booked classes are not subtracted: the profile shows exact free times.
 */
export function matchesSchedule(
  windows: readonly WeeklyWindow[],
  filter: ScheduleFilter,
  now: Date,
): boolean {
  if (filter.weekdays.length === 0 && filter.parts.length === 0) {
    return true;
  }
  const to = new Date(now.getTime() + LOOKAHEAD_DAYS * 24 * 60 * MINUTE_MS);
  const teaching = expandWindows(windows, now, to);
  if (teaching.length === 0) {
    return false;
  }
  const wanted = wantedIntervals(filter, now, to);
  return teaching.some((window) =>
    wanted.some((slot) => overlapMinutes(window, slot) >= MIN_MATCH_MINUTES),
  );
}

const RANK_WEIGHT: Readonly<Record<string, number>> = { EXPERT: 3, ADVANCED: 2, CERTIFIED: 1 };
/** Bayesian prior for "recommended": a new Ustad counts as 5 ratings of 4.0. */
const PRIOR_MEAN = 4;
const PRIOR_WEIGHT = 5;

function recommendedScore(candidate: CatalogCandidate): number {
  return (candidate.ratingSum + PRIOR_MEAN * PRIOR_WEIGHT) / (candidate.ratingCount + PRIOR_WEIGHT);
}

type Comparator = (a: CatalogCandidate, b: CatalogCandidate) => number;

const desc = (a: number, b: number) => b - a;
/** Ascending with nulls last. */
const ascNullsLast = (a: number | null, b: number | null) =>
  a === null ? (b === null ? 0 : 1) : b === null ? -1 : a - b;
const descNullsLast = (a: number | null, b: number | null) =>
  a === null ? (b === null ? 0 : 1) : b === null ? -1 : b - a;
const time = (value: Date | null) => value?.getTime() ?? null;

const COMPARATORS: Readonly<Record<CatalogSort, Comparator[]>> = {
  recommended: [
    (a, b) => desc(recommendedScore(a), recommendedScore(b)),
    (a, b) => desc(RANK_WEIGHT[a.rank ?? ''] ?? 0, RANK_WEIGHT[b.rank ?? ''] ?? 0),
    (a, b) => desc(a.completedClasses, b.completedClasses),
  ],
  rating: [
    (a, b) => descNullsLast(averageRating(a), averageRating(b)),
    (a, b) => desc(a.ratingCount, b.ratingCount),
  ],
  experience: [
    (a, b) => desc(a.yearsExperience, b.yearsExperience),
    (a, b) => desc(a.completedClasses, b.completedClasses),
  ],
  'price-asc': [
    (a, b) => ascNullsLast(a.hourlyRateMinor, b.hourlyRateMinor),
    (a, b) => ascNullsLast(a.monthlyRateMinor, b.monthlyRateMinor),
  ],
  'price-desc': [
    (a, b) => descNullsLast(a.hourlyRateMinor, b.hourlyRateMinor),
    (a, b) => descNullsLast(a.monthlyRateMinor, b.monthlyRateMinor),
  ],
  newest: [
    (a, b) =>
      descNullsLast(time(a.publishedAt ?? a.approvedAt), time(b.publishedAt ?? b.approvedAt)),
  ],
};

/** A stable order: the sort's keys, then id so equal Ustads never swap between pages. */
export function sortCandidates<T extends CatalogCandidate>(
  candidates: readonly T[],
  sort: CatalogSort,
): T[] {
  const comparators = COMPARATORS[sort];
  return [...candidates].sort((a, b) => {
    for (const compare of comparators) {
      const result = compare(a, b);
      if (result !== 0) {
        return result;
      }
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/**
 * One page of an ordered list. The cursor is the last id of the previous
 * page; an id no longer in the list (the Ustad left the results) restarts
 * from the top rather than failing.
 */
export function pageAfter<T extends { id: string }>(
  ordered: readonly T[],
  cursor: string | undefined,
  limit: number,
): { items: T[]; nextCursor: string | null } {
  const index = cursor ? ordered.findIndex((item) => item.id === cursor) : -1;
  const rest = ordered.slice(index + 1);
  const items = rest.slice(0, limit);
  const last = items.at(-1);
  return { items, nextCursor: rest.length > limit && last ? last.id : null };
}
