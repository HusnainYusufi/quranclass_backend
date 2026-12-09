import type { SessionStatus } from '../../../generated/prisma/enums.js';
import type { Interval } from '../../../common/time/zoned.js';
import type { PresenceRole } from './session-status.js';

/**
 * Attendance from connection events (PRD §12, ARCHITECTURE §5.8). Plain
 * functions: no clock, no database. A guardian joining a child's class
 * counts as the student side.
 */

export interface PresenceEvent {
  readonly role: PresenceRole;
  readonly type: 'JOINED' | 'LEFT';
  readonly at: Date;
}

export interface AttendancePolicy {
  /** Minutes after the start before a missing party is a no-show. */
  readonly graceMinutes: number;
  /** Minutes after the start from which a join counts as late. */
  readonly lateThresholdMinutes: number;
  /** Overlap needed, as a percentage of the scheduled duration, for a completed class. */
  readonly minEligiblePercent: number;
}

export interface ScheduledClass {
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly durationMinutes: number;
}

export interface PartyAttendance {
  readonly firstJoinedAt: Date | null;
  /** Seconds after the scheduled start of the first join; 0 when on time or early. */
  readonly lateSeconds: number | null;
  readonly late: boolean;
  /** Connected time inside the counting window. */
  readonly connectedSeconds: number;
  /** Times the party dropped during the class and came back. Never counted as absence. */
  readonly reconnects: number;
  readonly connectedNow: boolean;
  /** Connected intervals, clipped to the counting window and to now. */
  readonly intervals: readonly Interval[];
}

export interface AttendanceSummary {
  readonly ustad: PartyAttendance;
  readonly student: PartyAttendance;
  /** Time both parties were connected together inside the counting window. */
  readonly overlapSeconds: number;
  readonly interruptions: number;
  /** When both parties were first connected together. */
  readonly startedAt: Date | null;
  /** The last moment anyone was connected inside the window. */
  readonly lastConnectedAt: Date | null;
}

export type AttendanceDecision =
  | { readonly final: false }
  | {
      readonly final: true;
      readonly status: SessionStatus;
      /** Why the class did not complete; null when completed. */
      readonly reason: string | null;
    };

const MINUTE = 60_000;

/**
 * The counting window. A class that started late may run over by up to the
 * grace period, so a short delay does not cost a full class.
 */
export function countingWindow(session: ScheduledClass, policy: AttendancePolicy): Interval {
  return {
    start: session.startsAt,
    end: new Date(session.endsAt.getTime() + policy.graceMinutes * MINUTE),
  };
}

/**
 * Connected intervals of one party, unclipped. Several devices with the same
 * identity are counted once: the party is connected while any is. A missing
 * LEFT event keeps the interval open until `until`.
 */
export function connectedIntervals(
  events: readonly PresenceEvent[],
  role: PresenceRole,
  until: Date,
): Interval[] {
  const ordered = events
    .filter((event) => event.role === role)
    .toSorted(
      (a, b) =>
        a.at.getTime() - b.at.getTime() || (a.type === b.type ? 0 : a.type === 'JOINED' ? -1 : 1),
    );
  const intervals: Interval[] = [];
  let open = 0;
  let openedAt: Date | null = null;
  for (const event of ordered) {
    if (event.at > until) {
      break;
    }
    if (event.type === 'JOINED') {
      open += 1;
      if (open === 1) {
        openedAt = event.at;
      }
      continue;
    }
    if (open === 0) {
      continue;
    }
    open -= 1;
    if (open === 0 && openedAt) {
      pushMerged(intervals, { start: openedAt, end: event.at });
      openedAt = null;
    }
  }
  if (open > 0 && openedAt && openedAt < until) {
    pushMerged(intervals, { start: openedAt, end: until });
  }
  return intervals;
}

/** Adds an interval, merging it into the previous one when there is no gap. */
function pushMerged(intervals: Interval[], next: Interval): void {
  const last = intervals.at(-1);
  if (last && next.start <= last.end) {
    intervals[intervals.length - 1] = { start: last.start, end: maxDate(last.end, next.end) };
    return;
  }
  intervals.push(next);
}

export function clip(intervals: readonly Interval[], window: Interval): Interval[] {
  const clipped: Interval[] = [];
  for (const interval of intervals) {
    const start = maxDate(interval.start, window.start);
    const end = minDate(interval.end, window.end);
    if (start < end) {
      clipped.push({ start, end });
    }
  }
  return clipped;
}

/** Total length of the intersection of two sorted, non-overlapping interval lists. */
export function intersection(a: readonly Interval[], b: readonly Interval[]): Interval[] {
  const result: Interval[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const left = a[i] as Interval;
    const right = b[j] as Interval;
    const start = maxDate(left.start, right.start);
    const end = minDate(left.end, right.end);
    if (start < end) {
      result.push({ start, end });
    }
    if (left.end < right.end) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return result;
}

export function totalSeconds(intervals: readonly Interval[]): number {
  return Math.floor(
    intervals.reduce(
      (sum, interval) => sum + interval.end.getTime() - interval.start.getTime(),
      0,
    ) / 1000,
  );
}

export function summarize(
  session: ScheduledClass,
  events: readonly PresenceEvent[],
  policy: AttendancePolicy,
  now: Date,
): AttendanceSummary {
  const window = countingWindow(session, policy);
  const until = minDate(now, window.end);
  const party = (role: PresenceRole): PartyAttendance => {
    const raw = connectedIntervals(events, role, now);
    const first = events
      .filter((event) => event.role === role && event.type === 'JOINED' && event.at <= window.end)
      .reduce<Date | null>(
        (earliest, event) => (earliest && earliest <= event.at ? earliest : event.at),
        null,
      );
    const clipped = clip(raw, { start: window.start, end: until });
    // A reconnect is a new interval after one that ended during the class.
    const reconnects = raw.filter(
      (interval, index) =>
        index > 0 && interval.start <= until && (raw[index - 1] as Interval).end >= window.start,
    ).length;
    const lateSeconds = first
      ? Math.max(0, Math.floor((first.getTime() - session.startsAt.getTime()) / 1000))
      : null;
    return {
      firstJoinedAt: first,
      lateSeconds,
      late: lateSeconds !== null && lateSeconds > policy.lateThresholdMinutes * 60,
      connectedSeconds: totalSeconds(clipped),
      reconnects,
      connectedNow: isOpen(events, role, now),
      intervals: clipped,
    };
  };
  const ustad = party('USTAD');
  const student = party('STUDENT');
  const together = intersection(ustad.intervals, student.intervals);
  const ends = [...ustad.intervals, ...student.intervals].map((interval) => interval.end);
  return {
    ustad,
    student,
    overlapSeconds: totalSeconds(together),
    interruptions: ustad.reconnects + student.reconnects,
    startedAt: together[0]?.start ?? null,
    lastConnectedAt:
      ends.length > 0 ? new Date(Math.max(...ends.map((end) => end.getTime()))) : null,
  };
}

/** True when the party has more joins than leaves up to `now`. */
function isOpen(events: readonly PresenceEvent[], role: PresenceRole, now: Date): boolean {
  let open = 0;
  for (const event of events) {
    if (event.role !== role || event.at > now) {
      continue;
    }
    open = event.type === 'JOINED' ? open + 1 : Math.max(0, open - 1);
  }
  return open > 0;
}

/**
 * The session's outcome, or `{ final: false }` while it is too early to tell.
 *
 * - At start + grace, a party that has not joined is a no-show (both: BOTH_ABSENT,
 *   which staff review).
 * - Otherwise the class is decided when the counting window ends, or earlier
 *   once nobody is connected and either the scheduled end has passed or the
 *   required overlap is already reached.
 * - Overlap ≥ minEligiblePercent of the scheduled duration: COMPLETED.
 *   Short because a party dropped and came back: INTERRUPTED. Short without
 *   drops (someone left early): UNDER_REVIEW.
 */
export function decide(
  session: ScheduledClass,
  summary: AttendanceSummary,
  policy: AttendancePolicy,
  now: Date,
  /** When the Ustad ended the class from the room, if they did. */
  endedAt: Date | null = null,
): AttendanceDecision {
  const deadline = new Date(session.startsAt.getTime() + policy.graceMinutes * MINUTE);
  if (now < deadline) {
    return { final: false };
  }
  const joinedInTime = (party: PartyAttendance) =>
    party.firstJoinedAt !== null && party.firstJoinedAt <= deadline;
  const ustadIn = joinedInTime(summary.ustad);
  const studentIn = joinedInTime(summary.student);
  if (!ustadIn && !studentIn) {
    return { final: true, status: 'BOTH_ABSENT', reason: 'both-absent' };
  }
  if (!ustadIn) {
    return { final: true, status: 'USTAD_NO_SHOW', reason: 'ustad-no-show' };
  }
  if (!studentIn) {
    return { final: true, status: 'STUDENT_NO_SHOW', reason: 'student-no-show' };
  }

  const required = requiredOverlapSeconds(session, policy);
  const windowEnd = countingWindow(session, policy).end;
  const nobodyConnected = !summary.ustad.connectedNow && !summary.student.connectedNow;
  const endedByUstad = endedAt !== null && now >= endedAt;
  const decidable =
    now >= windowEnd ||
    (nobodyConnected &&
      (endedByUstad || now >= session.endsAt || summary.overlapSeconds >= required));
  if (!decidable) {
    return { final: false };
  }
  if (summary.overlapSeconds >= required) {
    return { final: true, status: 'COMPLETED', reason: null };
  }
  if (endedByUstad && endedAt < session.endsAt) {
    // The Ustad closed the room early, with a reason staff can weigh.
    return { final: true, status: 'UNDER_REVIEW', reason: 'ended-early-by-ustad' };
  }
  if (summary.interruptions > 0) {
    return { final: true, status: 'INTERRUPTED', reason: 'interrupted' };
  }
  return { final: true, status: 'UNDER_REVIEW', reason: 'early-end' };
}

export function requiredOverlapSeconds(session: ScheduledClass, policy: AttendancePolicy): number {
  return Math.ceil((session.durationMinutes * 60 * policy.minEligiblePercent) / 100);
}

function maxDate(a: Date, b: Date): Date {
  return a >= b ? a : b;
}

function minDate(a: Date, b: Date): Date {
  return a <= b ? a : b;
}
