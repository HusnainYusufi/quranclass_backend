import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  ForbiddenError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import type { AvailabilityException } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { type TeacherSummary, TeachersFacade } from '../../teachers/index.js';
import { SchedulingRepository } from '../infrastructure/scheduling.repository.js';
import type {
  AvailabilityView,
  CreateExceptionBody,
  ExceptionView,
  PutAvailabilityBody,
  SessionConflictView,
} from '../scheduling.contracts.js';
import { ConflictFinder } from './conflicts.js';

const MAX_EXCEPTION_DAYS = 365;
const DAY_MS = 86_400_000;

/** An Ustad's own weekly availability and time off (PRD §8). */
@Injectable()
export class AvailabilityUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: SchedulingRepository,
    private readonly teachers: TeachersFacade,
    private readonly audit: AuditFacade,
    private readonly conflicts: ConflictFinder,
    private readonly events: EventBus,
  ) {}

  async get(actor: Actor): Promise<AvailabilityView> {
    const teacher = await this.ownTeacher(actor);
    const rules = await this.repository.rules(teacher.id);
    return {
      timezone: rules[0]?.timezone ?? teacher.timezone,
      windows: rules.map(({ weekday, startMinute, endMinute }) => ({
        weekday,
        startMinute,
        endMinute,
      })),
    };
  }

  /** Replaces every weekly window. Confirmed classes are not affected. */
  async replace(actor: Actor, body: PutAvailabilityBody): Promise<AvailabilityView> {
    const teacher = await this.ownTeacher(actor);
    const timezone = body.timezone ?? teacher.timezone;
    await this.prisma.$transaction(async (tx) => {
      await this.repository.replaceRules(tx, teacher.id, timezone, body.windows);
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'availability.updated',
          entityType: 'teacher',
          entityId: teacher.id,
          metadata: { timezone, windows: body.windows.length },
        },
        tx,
      );
    });
    return this.get(actor);
  }

  async listExceptions(actor: Actor): Promise<ExceptionView[]> {
    const teacher = await this.ownTeacher(actor);
    const now = new Date();
    const rows = await this.repository.exceptions(
      teacher.id,
      now,
      new Date(now.getTime() + MAX_EXCEPTION_DAYS * DAY_MS),
    );
    return rows.map(toExceptionView);
  }

  async addException(actor: Actor, body: CreateExceptionBody): Promise<ExceptionView> {
    const teacher = await this.ownTeacher(actor);
    const now = Date.now();
    if (body.endsAt.getTime() <= now) {
      throw new InvalidInputError('exception-in-past', 'Time off must end in the future.');
    }
    if (body.startsAt.getTime() > now + MAX_EXCEPTION_DAYS * DAY_MS) {
      throw new InvalidInputError('exception-too-far', 'Time off can be set up to a year ahead.');
    }
    // Classes already booked in this time are not moved silently (PRD §8):
    // the Ustad confirms, then both sides are asked to agree new times.
    const clashes = await this.conflicts.inRange(
      { teacherId: teacher.id },
      { start: body.startsAt, end: body.endsAt },
      'TIME_OFF',
    );
    if (clashes.length > 0 && !body.acknowledgeConflicts) {
      throw new ConflictError(
        'time-off-conflicts-classes',
        'Booked classes fall in this time. Confirm to add it and ask to move them.',
        { conflicts: clashes },
      );
    }
    const created = await this.prisma.$transaction(async (tx) => {
      const exception = await this.repository.createException(tx, {
        teacherId: teacher.id,
        kind: body.kind,
        startsAt: body.startsAt,
        endsAt: body.endsAt,
        reason: body.reason ?? null,
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'availability.exception_added',
          entityType: 'teacher',
          entityId: teacher.id,
          metadata: { exceptionId: exception.id, kind: body.kind, conflicts: clashes.length },
        },
        tx,
      );
      if (clashes.length > 0) {
        await this.events.publish(tx, 'availability.sessions_conflict', {
          teacherId: teacher.id,
          source: 'TIME_OFF',
          sessionIds: clashes.map((clash) => clash.sessionId),
        });
      }
      return exception;
    });
    return toExceptionView(created);
  }

  /** Upcoming classes that clash with time off or holidays and still need new times. */
  async listConflicts(actor: Actor): Promise<SessionConflictView[]> {
    const teacher = await this.ownTeacher(actor);
    return this.conflicts.forTeacher(teacher.id);
  }

  async removeException(actor: Actor, exceptionId: string): Promise<void> {
    const teacher = await this.ownTeacher(actor);
    const exception = await this.repository.findException(exceptionId);
    if (!exception) {
      throw new NotFoundError('exception-not-found', 'The time off does not exist.');
    }
    if (exception.teacherId !== teacher.id) {
      throw new ForbiddenError('not-your-exception', 'This time off belongs to another Ustad.');
    }
    await this.prisma.$transaction(async (tx) => {
      await this.repository.deleteException(tx, exceptionId);
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'availability.exception_removed',
          entityType: 'teacher',
          entityId: teacher.id,
          metadata: { exceptionId },
        },
        tx,
      );
    });
  }

  private async ownTeacher(actor: Actor): Promise<TeacherSummary> {
    const teacher = await this.teachers.findByUserId(actor.userId);
    if (!teacher) {
      throw new NotFoundError('teacher-profile-not-found', 'You do not have an Ustad profile.');
    }
    if (teacher.status === 'APPLICANT' || teacher.status === 'DEACTIVATED') {
      throw new InvalidStateError(
        'teacher-not-approved',
        'Your profile cannot set availability now.',
      );
    }
    return teacher;
  }
}

function toExceptionView(exception: AvailabilityException): ExceptionView {
  return {
    id: exception.id,
    kind: exception.kind,
    startsAt: exception.startsAt.toISOString(),
    endsAt: exception.endsAt.toISOString(),
    reason: exception.reason,
  };
}
