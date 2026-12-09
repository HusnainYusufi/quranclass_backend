import { addDays, type DateRange, rangeDays } from './report-range.js';

/**
 * Pure helpers behind the acquisition, funnel, retention, utilization and
 * support reports, unit tested without the database.
 */

/** How many times each ISO weekday (1 = Monday … 7 = Sunday) falls in a range. */
export function weekdayCounts(range: DateRange): Record<number, number> {
  const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 };
  const days = rangeDays(range);
  for (let i = 0; i < days; i += 1) {
    const day = new Date(`${addDays(range.from, i)}T00:00:00Z`).getUTCDay();
    counts[day === 0 ? 7 : day] = (counts[day === 0 ? 7 : day] ?? 0) + 1;
  }
  return counts;
}

export interface WeeklyWindow {
  readonly weekday: number;
  readonly startMinute: number;
  readonly endMinute: number;
}

/** Teaching minutes the weekly windows offer over a range (before leave). */
export function availableMinutes(windows: readonly WeeklyWindow[], range: DateRange): number {
  const counts = weekdayCounts(range);
  return windows.reduce(
    (sum, w) => sum + Math.max(0, w.endMinute - w.startMinute) * (counts[w.weekday] ?? 0),
    0,
  );
}

/** Booked ÷ available minutes in basis points, capped at 100%; null with no availability. */
export function utilizationBp(bookedMinutes: number, available: number): number | null {
  if (available <= 0) return null;
  return Math.min(10_000, Math.round((bookedMinutes * 10_000) / available));
}

/** Retention for one month: renewed share of the periods that came up for renewal. */
export function retentionMonth(due: number, renewed: number) {
  const churned = Math.max(0, due - renewed);
  return {
    renewalsDue: due,
    renewed,
    churned,
    retentionBp: due > 0 ? Math.round((renewed * 10_000) / due) : null,
  };
}

/** First-response targets by ticket priority, in minutes (support desk defaults). */
export const FIRST_RESPONSE_TARGET_MINUTES = {
  URGENT: 60,
  HIGH: 4 * 60,
  NORMAL: 24 * 60,
  LOW: 72 * 60,
} as const;
export type TicketPriorityKey = keyof typeof FIRST_RESPONSE_TARGET_MINUTES;

/** Whether a first response came within its priority's target. */
export function withinTarget(priority: TicketPriorityKey, minutes: number): boolean {
  return minutes <= FIRST_RESPONSE_TARGET_MINUTES[priority];
}
