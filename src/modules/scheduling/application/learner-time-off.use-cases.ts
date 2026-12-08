import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ForbiddenError,
  InvalidInputError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { addDays, dateOnly, toIsoDate, utcToZoned } from '../../../common/time/zoned.js';
import type { LearnerTimeOff } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { ClassesFacade } from '../../classes/index.js';
import { IdentityFacade } from '../../identity/index.js';
import { StudentsFacade } from '../../students/index.js';
import { TeachersFacade } from '../../teachers/index.js';
import { holidayInterval } from '../domain/availability.js';
import {
  TIME_OFF_MAX_AHEAD_DAYS,
  TIME_OFF_MAX_LENGTH_DAYS,
  timeOffProblem,
} from '../domain/time-off.js';
import { SchedulingRepository } from '../infrastructure/scheduling.repository.js';
import type {
  CreateLearnerTimeOffBody,
  LearnerTimeOffCreatedView,
  LearnerTimeOffView,
} from '../scheduling.contracts.js';
import { ConflictFinder } from './conflicts.js';

const LIST_LIMIT = 100;
/** Time off can be set up to this many days ahead, and last at most this long. */
const TIME_OFF_MESSAGES = {
  'time-off-in-past': 'Time off must end today or later.',
  'time-off-too-far': 'Time off can be set up to a year ahead.',
  'time-off-too-long': `Time off can last at most ${TIME_OFF_MAX_LENGTH_DAYS} days.`,
} as const;
const FALLBACK_TIMEZONE = 'Asia/Karachi';

/**
 * A learner's days off (PRD §8): travel, exams, family events. New periods
 * skip these days and move the classes later; classes already booked inside
 * are returned so the family can ask to move them, and their Ustads are told.
 */
@Injectable()
export class LearnerTimeOffUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: SchedulingRepository,
    private readonly conflicts: ConflictFinder,
    private readonly students: StudentsFacade,
    private readonly teachers: TeachersFacade,
    private readonly classes: ClassesFacade,
    private readonly identity: IdentityFacade,
    private readonly audit: AuditFacade,
    private readonly events: EventBus,
  ) {}

  /** The learner, their guardians and their Ustads may see it. */
  async list(actor: Actor, studentId: string): Promise<LearnerTimeOffView[]> {
    await this.requireReader(actor, studentId);
    const rows = await this.repository.learnerTimeOffFrom(
      studentId,
      dateOnly(addDays(toIsoDate(new Date()), -1)),
      LIST_LIMIT,
    );
    return rows.map(toView);
  }

  async add(
    actor: Actor,
    studentId: string,
    body: CreateLearnerTimeOffBody,
  ): Promise<LearnerTimeOffCreatedView> {
    await this.requireActor(actor, studentId);
    const timezone =
      body.timezone ?? (await this.identity.findUser(actor.userId))?.timezone ?? FALLBACK_TIMEZONE;
    const today = utcToZoned(new Date(), timezone).date;
    const problem = timeOffProblem({ startsOn: body.startsOn, endsOn: body.endsOn, today });
    if (problem) {
      throw new InvalidInputError(problem, TIME_OFF_MESSAGES[problem], {
        maxAheadDays: TIME_OFF_MAX_AHEAD_DAYS,
        maxLengthDays: TIME_OFF_MAX_LENGTH_DAYS,
      });
    }
    const clashes = await this.conflicts.inRange(
      { studentId },
      holidayInterval(body.startsOn, body.endsOn, timezone),
      'LEARNER_TIME_OFF',
    );
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await this.repository.createLearnerTimeOff(tx, {
        studentId,
        startsOn: dateOnly(body.startsOn),
        endsOn: dateOnly(body.endsOn),
        timezone,
        reason: body.reason ?? null,
        createdById: actor.userId,
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'learner.time_off_added',
          entityType: 'student',
          entityId: studentId,
          metadata: {
            timeOffId: row.id,
            startsOn: body.startsOn,
            endsOn: body.endsOn,
            conflicts: clashes.length,
          },
        },
        tx,
      );
      await this.events.publish(tx, 'learner.time_off_added', {
        timeOffId: row.id,
        studentId,
        createdById: actor.userId,
        startsOn: body.startsOn,
        endsOn: body.endsOn,
        conflictingSessionIds: clashes.map((clash) => clash.sessionId),
      });
      return row;
    });
    return { timeOff: toView(created), conflicts: clashes };
  }

  async remove(actor: Actor, studentId: string, timeOffId: string): Promise<void> {
    await this.requireActor(actor, studentId);
    const row = await this.repository.findLearnerTimeOff(timeOffId);
    if (row?.studentId !== studentId) {
      throw new NotFoundError('time-off-not-found', 'The time off does not exist.');
    }
    await this.prisma.$transaction(async (tx) => {
      await this.repository.deleteLearnerTimeOff(tx, timeOffId);
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'learner.time_off_removed',
          entityType: 'student',
          entityId: studentId,
          metadata: { timeOffId },
        },
        tx,
      );
    });
  }

  /** The learner themself or a guardian. */
  private async requireActor(actor: Actor, studentId: string): Promise<void> {
    if (!(await this.students.canActFor(actor.userId, studentId))) {
      throw new ForbiddenError('not-your-learner', 'You cannot act for this learner.');
    }
  }

  /** The learner, a guardian, or an Ustad who teaches or taught them. */
  private async requireReader(actor: Actor, studentId: string): Promise<void> {
    if (await this.students.canActFor(actor.userId, studentId)) {
      return;
    }
    const teacher = await this.teachers.findByUserId(actor.userId);
    if (teacher && (await this.classes.hasSessionWith(teacher.id, studentId))) {
      return;
    }
    throw new ForbiddenError('not-your-learner', 'You cannot see this learner’s time off.');
  }
}

function toView(row: LearnerTimeOff): LearnerTimeOffView {
  return {
    id: row.id,
    studentId: row.studentId,
    startsOn: toIsoDate(row.startsOn),
    endsOn: toIsoDate(row.endsOn),
    timezone: row.timezone,
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
  };
}
