import { Injectable } from '@nestjs/common';
import type { Interval } from '../../../common/time/zoned.js';
import { ClassesFacade, type SessionSummary } from '../../classes/index.js';
import { StudentsFacade } from '../../students/index.js';
import { overlapsAny } from '../domain/availability.js';
import type { SessionConflictView } from '../scheduling.contracts.js';
import { Calendar } from './calendar.js';

const DAY_MS = 86_400_000;
/** How far ahead the Ustad's clash list looks. */
const LOOKAHEAD_DAYS = 120;

export type ConflictSource = SessionConflictView['source'];

/**
 * Booked classes that clash with time off or holidays (PRD §8): shown when
 * the time off is added, listed for the Ustad until they are moved, and
 * announced to both sides.
 */
@Injectable()
export class ConflictFinder {
  constructor(
    private readonly calendar: Calendar,
    private readonly classes: ClassesFacade,
    private readonly students: StudentsFacade,
  ) {}

  /** Held and scheduled classes overlapping one range, for an Ustad, a learner or everyone. */
  async inRange(
    filter: { teacherId?: string; studentId?: string },
    range: Interval,
    source: ConflictSource,
  ): Promise<SessionConflictView[]> {
    const from = new Date(Math.max(range.start.getTime(), Date.now()));
    if (from >= range.end) {
      return [];
    }
    const sessions = await this.classes.upcomingSessionsBetween(filter, from, range.end);
    return this.toViews(sessions.map((session) => ({ session, source })));
  }

  /**
   * The Ustad's upcoming classes that clash with their time off, a platform
   * holiday or the learner's time off: still to be moved.
   */
  async forTeacher(teacherId: string, now: Date = new Date()): Promise<SessionConflictView[]> {
    const to = new Date(now.getTime() + LOOKAHEAD_DAYS * DAY_MS);
    const [sessions, exceptions, holidays] = await Promise.all([
      this.classes.upcomingSessionsBetween({ teacherId }, now, to),
      this.calendar.exceptionRanges(teacherId, now, to),
      this.calendar.holidayRanges(now, to),
    ]);
    const learnerBlocks = new Map<string, Interval[]>();
    for (const studentId of new Set(sessions.map((session) => session.studentId))) {
      learnerBlocks.set(studentId, await this.calendar.learnerBlocked(studentId, now, to));
    }
    const found: { session: SessionSummary; source: ConflictSource }[] = [];
    for (const session of sessions) {
      const interval = { start: session.startsAt, end: session.endsAt };
      if (overlapsAny(interval, exceptions)) {
        found.push({ session, source: 'TIME_OFF' });
      } else if (overlapsAny(interval, holidays)) {
        found.push({ session, source: 'HOLIDAY' });
      } else if (overlapsAny(interval, learnerBlocks.get(session.studentId) ?? [])) {
        found.push({ session, source: 'LEARNER_TIME_OFF' });
      }
    }
    return this.toViews(found);
  }

  private async toViews(
    found: readonly { session: SessionSummary; source: ConflictSource }[],
  ): Promise<SessionConflictView[]> {
    const names = await this.students.findSummaries(found.map(({ session }) => session.studentId));
    return found.map(({ session, source }) => ({
      sessionId: session.id,
      bookingId: session.bookingId,
      startsAt: session.startsAt.toISOString(),
      endsAt: session.endsAt.toISOString(),
      status: session.status,
      teacherId: session.teacherId,
      studentId: session.studentId,
      studentName: names.get(session.studentId)?.fullName ?? '',
      source,
    }));
  }
}
