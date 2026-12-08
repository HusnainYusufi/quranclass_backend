import { Injectable } from '@nestjs/common';
import type { ClassScheduleGuard, ScheduleGuardProblem } from '../../classes/index.js';
import { SchedulingFacade } from '../../scheduling/index.js';
import { AgreementTermsService } from './agreement-terms.service.js';

/** Booking's answer to what a moved class must respect (see CLASS_SCHEDULE_GUARD). */
@Injectable()
export class BookingClassScheduleGuard implements ClassScheduleGuard {
  constructor(
    private readonly agreementTerms: AgreementTermsService,
    private readonly scheduling: SchedulingFacade,
  ) {}

  async rescheduleNoticeHours(bookingId: string): Promise<number> {
    return (await this.agreementTerms.forBooking(bookingId)).rescheduleNoticeHours;
  }

  async moveProblem(input: {
    bookingId: string;
    teacherId: string;
    studentId: string;
    startsAt: Date;
    endsAt: Date;
    proposedBy: 'ustad' | 'learner';
  }): Promise<ScheduleGuardProblem | null> {
    const interval = { start: input.startsAt, end: input.endsAt };
    const [blocked, covered, learnerOff, held] = await Promise.all([
      this.scheduling.hitsBlocked(input.teacherId, [interval]),
      input.proposedBy === 'learner'
        ? this.scheduling.coversAll(input.teacherId, [interval])
        : Promise.resolve(true),
      input.proposedBy === 'ustad'
        ? this.scheduling.learnerBlockedRanges(input.studentId, input.startsAt, input.endsAt)
        : Promise.resolve([]),
      this.scheduling.reservedIntervals(
        { teacherId: input.teacherId, studentId: input.studentId },
        input.startsAt,
        input.endsAt,
        input.bookingId,
      ),
    ]);
    if (blocked || !covered) {
      return 'outside-availability';
    }
    if (learnerOff.length > 0) {
      return 'learner-time-off';
    }
    return held.length > 0 ? 'slot-unavailable' : null;
  }
}
