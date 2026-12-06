/** Bookings that make a learner one of the Ustad's current students. */
export const LEARNER_ACTIVE_STATUSES = ['CONFIRMED', 'PAST_DUE'] as const;
/** Bookings that make a learner a past student. Unpaid and expired requests do not count. */
export const LEARNER_PAST_STATUSES = ['COMPLETED', 'CANCELLED'] as const;

export interface LearnerBooking {
  readonly studentId: string;
  /** A booking status; only active and past statuses should be passed in. */
  readonly status: string;
  readonly createdAt: Date;
}

export interface LearnerSummary {
  readonly studentId: string;
  /** ACTIVE while any booking is confirmed or past due. */
  readonly status: 'ACTIVE' | 'PAST';
  readonly activeBookings: number;
  readonly pastBookings: number;
  /** When the first counted booking was made. */
  readonly since: Date;
}

/** One entry per learner, from the Ustad's counted bookings. */
export function summarizeLearners(bookings: readonly LearnerBooking[]): LearnerSummary[] {
  const byStudent = new Map<string, { active: number; past: number; since: Date }>();
  for (const booking of bookings) {
    const entry = byStudent.get(booking.studentId) ?? {
      active: 0,
      past: 0,
      since: booking.createdAt,
    };
    if ((LEARNER_ACTIVE_STATUSES as readonly string[]).includes(booking.status)) {
      entry.active += 1;
    } else {
      entry.past += 1;
    }
    if (booking.createdAt < entry.since) {
      entry.since = booking.createdAt;
    }
    byStudent.set(booking.studentId, entry);
  }
  return [...byStudent].map(([studentId, entry]) => ({
    studentId,
    status: entry.active > 0 ? 'ACTIVE' : 'PAST',
    activeBookings: entry.active,
    pastBookings: entry.past,
    since: entry.since,
  }));
}

/** Current learners first, soonest next class first, then by name. */
export function compareLearners(
  a: { status: 'ACTIVE' | 'PAST'; nextClassAt: Date | null; fullName: string },
  b: { status: 'ACTIVE' | 'PAST'; nextClassAt: Date | null; fullName: string },
): number {
  if (a.status !== b.status) {
    return a.status === 'ACTIVE' ? -1 : 1;
  }
  if (a.nextClassAt && b.nextClassAt) {
    const diff = a.nextClassAt.getTime() - b.nextClassAt.getTime();
    if (diff !== 0) {
      return diff;
    }
  } else if (a.nextClassAt || b.nextClassAt) {
    return a.nextClassAt ? -1 : 1;
  }
  return a.fullName.localeCompare(b.fullName);
}
