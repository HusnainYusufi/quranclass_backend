import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { ClassesFacade } from '../../classes/index.js';
import { LearningFacade } from '../../learning/index.js';
import { StudentsFacade } from '../../students/index.js';
import type { TeacherLearnerView } from '../booking.contracts.js';
import {
  compareLearners,
  LEARNER_ACTIVE_STATUSES,
  LEARNER_PAST_STATUSES,
  summarizeLearners,
} from '../domain/teacher-learners.js';
import { BookingRepository } from '../infrastructure/booking.repository.js';
import { BookingParties } from './parties.js';

/** The calling Ustad's learners: current and past, with the next class and last assessment. */
@Injectable()
export class TeacherLearnersQueries {
  constructor(
    private readonly repository: BookingRepository,
    private readonly parties: BookingParties,
    private readonly students: StudentsFacade,
    private readonly classes: ClassesFacade,
    private readonly learning: LearningFacade,
  ) {}

  async list(actor: Actor): Promise<{ items: TeacherLearnerView[] }> {
    const teacher = await this.parties.ownTeacher(actor);
    const bookings = await this.repository.findForTeacher(teacher.id, [
      ...LEARNER_ACTIVE_STATUSES,
      ...LEARNER_PAST_STATUSES,
    ]);
    const learners = summarizeLearners(bookings);
    const studentIds = learners.map((learner) => learner.studentId);
    const [profiles, nextClasses, lastAssessments] = await Promise.all([
      this.students.findSummaries(studentIds),
      this.classes.nextSessionsWith(teacher.id, studentIds),
      this.learning.lastSubmittedAt(teacher.id, studentIds),
    ]);
    const items = learners.map((learner) => {
      const profile = profiles.get(learner.studentId);
      const next = nextClasses.get(learner.studentId);
      return {
        view: {
          studentId: learner.studentId,
          fullName: profile?.fullName ?? 'Student',
          managed: profile?.managed ?? false,
          learningObjective: profile?.learningObjective ?? null,
          currentLevel: profile?.currentLevel ?? null,
          status: learner.status,
          activeBookings: learner.activeBookings,
          pastBookings: learner.pastBookings,
          since: learner.since.toISOString(),
          nextClass: next
            ? {
                sessionId: next.id,
                bookingId: next.bookingId,
                startsAt: next.startsAt.toISOString(),
                endsAt: next.endsAt.toISOString(),
              }
            : null,
          lastAssessmentAt: lastAssessments.get(learner.studentId)?.toISOString() ?? null,
        } satisfies TeacherLearnerView,
        sortKey: {
          status: learner.status,
          nextClassAt: next?.startsAt ?? null,
          fullName: profile?.fullName ?? '',
        },
      };
    });
    items.sort((a, b) => compareLearners(a.sortKey, b.sortKey));
    return { items: items.map((item) => item.view) };
  }
}
