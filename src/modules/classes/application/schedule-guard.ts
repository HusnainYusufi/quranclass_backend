import type { ModuleRef } from '@nestjs/core';

/**
 * What moving a class must respect beyond free slots (PRD §8): the
 * booking's agreed notice period and the Ustad's availability. The booking
 * module provides it under this token; classes cannot import booking or
 * scheduling, so it is looked up at call time.
 */
export const CLASS_SCHEDULE_GUARD = Symbol('ClassScheduleGuard');

export type ScheduleGuardProblem = 'outside-availability' | 'learner-time-off' | 'slot-unavailable';

export interface ClassScheduleGuard {
  /** Hours before a class it can still be moved, from the booking's accepted agreement. */
  rescheduleNoticeHours(bookingId: string): Promise<number>;
  /**
   * Why a class of this booking cannot take place at [startsAt, endsAt), or
   * null. `proposedBy` is the side choosing the time: a learner must pick
   * inside the Ustad's teaching hours; an Ustad must avoid the learner's time
   * off. Nobody may pick the Ustad's time off, a holiday, or a time held for
   * another booking's next period.
   */
  moveProblem(input: {
    bookingId: string;
    teacherId: string;
    studentId: string;
    startsAt: Date;
    endsAt: Date;
    proposedBy: 'ustad' | 'learner';
  }): Promise<ScheduleGuardProblem | null>;
}

/** The guard if the booking module is loaded (it is in the app; unit tests may omit it). */
export function findScheduleGuard(moduleRef: ModuleRef): ClassScheduleGuard | null {
  try {
    return moduleRef.get<ClassScheduleGuard>(CLASS_SCHEDULE_GUARD, { strict: false });
  } catch {
    return null;
  }
}
