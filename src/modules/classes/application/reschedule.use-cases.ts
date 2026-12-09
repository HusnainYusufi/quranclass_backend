import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  ForbiddenError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import type { ClassSession, Prisma, RescheduleRequest } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { JobRunner } from '../../../infrastructure/jobs/job-runner.js';
import { isUniqueViolation } from '../../../infrastructure/prisma/prisma-errors.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { slotUnavailable } from '../classes.facade.js';
import type { ClassRole, ProposeRescheduleBody, RescheduleView } from '../classes.contracts.js';
import {
  proposalProblem,
  type RescheduleMode,
  rescheduleMode,
} from '../domain/reschedule-policy.js';
import { FREED_STATUSES } from '../domain/session-status.js';
import { isSlotConflict } from '../infrastructure/slot-conflict.js';
import { SessionRepository } from '../infrastructure/session.repository.js';
import { findScheduleGuard } from './schedule-guard.js';
import { type SessionContext, SessionAccess } from './session-access.js';
import { toReschedule } from './views.js';

const side = (role: ClassRole): 'ustad' | 'learner' => (role === 'USTAD' ? 'ustad' : 'learner');

/**
 * Moving a class, or booking a replacement for one the Ustad missed (PRD §8,
 * §12). One party proposes a time; the other accepts or declines.
 */
@Injectable()
export class RescheduleUseCases implements OnApplicationBootstrap {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SessionAccess,
    private readonly sessions: SessionRepository,
    private readonly settings: SettingsFacade,
    private readonly events: EventBus,
    private readonly audit: AuditFacade,
    private readonly jobs: JobRunner,
    private readonly moduleRef: ModuleRef,
  ) {}

  onApplicationBootstrap(): void {
    this.jobs.register('classes.reschedule-expiry', 60_000, () => this.expire());
  }

  async list(actor: Actor, sessionId: string): Promise<RescheduleView[]> {
    const { session } = await this.access.requireParticipant(actor, sessionId);
    const requests = await this.prisma.rescheduleRequest.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return requests.map((request) => toReschedule(request, session, actor.userId));
  }

  async propose(
    actor: Actor,
    sessionId: string,
    body: ProposeRescheduleBody,
  ): Promise<RescheduleView> {
    const context = await this.access.requireParticipant(actor, sessionId);
    const { session } = context;
    const mode = this.requireMode(session);
    if (mode === 'replacement') {
      await this.assertNoReplacement(session.id);
    }
    // The notice period is the one in the booking's accepted agreement (PRD §20).
    const guard = findScheduleGuard(this.moduleRef);
    const [noticeHours, minLeadHours] = await Promise.all([
      guard
        ? guard.rescheduleNoticeHours(session.bookingId)
        : this.settings.get('cancellation.noticeHours'),
      this.settings.get('booking.minLeadHours'),
    ]);
    const problem = proposalProblem({
      mode,
      startsAt: session.startsAt,
      proposedStartsAt: body.proposedStartsAt,
      now: new Date(),
      noticeHours,
      minLeadHours,
    });
    if (problem) {
      throw new InvalidInputError(problem, PROBLEM_MESSAGES[problem], {
        noticeHours,
        minLeadHours,
      });
    }
    await this.assertFree(session, body.proposedStartsAt);
    await this.assertSchedulable(session, body.proposedStartsAt, side(context.role));

    try {
      const request = await this.prisma.$transaction(async (tx) => {
        const created = await tx.rescheduleRequest.create({
          data: {
            sessionId,
            requestedById: actor.userId,
            proposedStartsAt: body.proposedStartsAt,
            reason: body.reason ?? null,
          },
        });
        await this.events.publish(tx, 'reschedule.requested', {
          requestId: created.id,
          sessionId,
          requestedById: actor.userId,
          teacherId: session.teacherId,
          studentId: session.studentId,
        });
        await this.record(tx, actor, 'class.reschedule_requested', sessionId, {
          requestId: created.id,
          mode,
          proposedStartsAt: body.proposedStartsAt.toISOString(),
        });
        return created;
      });
      return toReschedule(request, session, actor.userId);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(
          'reschedule-pending',
          'There is already a pending request to move this class.',
        );
      }
      throw error;
    }
  }

  async accept(actor: Actor, requestId: string): Promise<RescheduleView> {
    const { request, context } = await this.loadForCounterpart(actor, requestId);
    const { session } = context;
    const mode = this.requireMode(session);
    if (request.proposedStartsAt <= new Date()) {
      throw new InvalidStateError('reschedule-expired', 'The proposed time has already passed.');
    }
    // Availability may have changed since the proposal; check it for the side that chose the time.
    await this.assertSchedulable(
      session,
      request.proposedStartsAt,
      side(context.role) === 'ustad' ? 'learner' : 'ustad',
    );
    const endsAt = new Date(request.proposedStartsAt.getTime() + session.durationMinutes * 60_000);
    const now = new Date();
    try {
      const accepted = await this.prisma.$transaction(async (tx) => {
        await this.mustUpdateRequest(tx, request.id, {
          status: 'ACCEPTED',
          respondedById: actor.userId,
          respondedAt: now,
        });
        // A moved class frees its old slot first, so the new one may overlap it.
        if (
          mode === 'move' &&
          !(await this.sessions.updateIfStatus(
            session.id,
            ['SCHEDULED'],
            { status: 'RESCHEDULED' },
            tx,
          ))
        ) {
          throw new ConflictError(
            'class-changed',
            'The class changed meanwhile. Reload and try again.',
          );
        }
        const created = await this.createReplacement(
          tx,
          session,
          mode,
          request.proposedStartsAt,
          endsAt,
        );
        const updated = await tx.rescheduleRequest.update({
          where: { id: request.id },
          data: { newSessionId: created.id },
        });
        await this.events.publish(tx, 'session.rescheduled', {
          sessionId: session.id,
          newSessionId: created.id,
          bookingId: session.bookingId,
          teacherId: session.teacherId,
          studentId: session.studentId,
          startsAt: created.startsAt.toISOString(),
        });
        await this.record(tx, actor, 'class.rescheduled', session.id, {
          requestId: request.id,
          newSessionId: created.id,
          mode,
        });
        return updated;
      });
      return toReschedule(accepted, session, actor.userId);
    } catch (error) {
      if (isSlotConflict(error)) {
        throw slotUnavailable(request.proposedStartsAt, error);
      }
      if (isUniqueViolation(error)) {
        throw new ConflictError('replacement-exists', 'This class has already been replaced.');
      }
      throw error;
    }
  }

  async decline(actor: Actor, requestId: string, reason?: string): Promise<RescheduleView> {
    const { request, context } = await this.loadForCounterpart(actor, requestId);
    const declined = await this.prisma.$transaction(async (tx) => {
      const updated = await this.mustUpdateRequest(tx, request.id, {
        status: 'DECLINED',
        respondedById: actor.userId,
        respondedAt: new Date(),
      });
      await this.record(tx, actor, 'class.reschedule_declined', context.session.id, {
        requestId: request.id,
        ...(reason ? { reason } : {}),
      });
      return updated;
    });
    return toReschedule(declined, context.session, actor.userId);
  }

  async cancel(actor: Actor, requestId: string): Promise<RescheduleView> {
    const request = await this.findRequest(requestId);
    const context = await this.access.requireParticipant(actor, request.sessionId);
    if (request.requestedById !== actor.userId) {
      throw new ForbiddenError(
        'not-your-request',
        'Only the person who asked can withdraw this request.',
      );
    }
    const cancelled = await this.prisma.$transaction(async (tx) => {
      const updated = await this.mustUpdateRequest(tx, request.id, {
        status: 'CANCELLED',
        respondedAt: new Date(),
      });
      await this.record(tx, actor, 'class.reschedule_cancelled', context.session.id, {
        requestId: request.id,
      });
      return updated;
    });
    return toReschedule(cancelled, context.session, actor.userId);
  }

  /** Pending requests whose time passed, or whose class can no longer move, expire. */
  async expire(now: Date = new Date()): Promise<number> {
    const result = await this.prisma.rescheduleRequest.updateMany({
      where: {
        status: 'PENDING',
        OR: [
          { proposedStartsAt: { lte: now } },
          { session: { status: 'SCHEDULED', startsAt: { lte: now } } },
          { session: { status: { notIn: ['SCHEDULED', 'USTAD_NO_SHOW', 'INTERRUPTED'] } } },
        ],
      },
      data: { status: 'EXPIRED', respondedAt: now },
    });
    return result.count;
  }

  private requireMode(session: ClassSession): RescheduleMode {
    const mode = rescheduleMode(session.status);
    if (!mode) {
      throw new InvalidStateError('class-not-reschedulable', 'This class cannot be moved.', {
        status: session.status,
      });
    }
    return mode;
  }

  private async assertNoReplacement(sessionId: string): Promise<void> {
    const existing = await this.prisma.classSession.count({
      where: { replacesSessionId: sessionId },
    });
    if (existing > 0) {
      throw new ConflictError('replacement-exists', 'This class has already been replaced.');
    }
  }

  /** A friendly early check; the exclusion constraints decide for certain on accept. */
  private async assertFree(session: ClassSession, startsAt: Date): Promise<void> {
    const endsAt = new Date(startsAt.getTime() + session.durationMinutes * 60_000);
    const clash = await this.prisma.classSession.findFirst({
      where: {
        id: { not: session.id },
        OR: [{ teacherId: session.teacherId }, { studentId: session.studentId }],
        status: { notIn: [...FREED_STATUSES] },
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
      },
      select: { id: true },
    });
    if (clash) {
      throw slotUnavailable(startsAt);
    }
  }

  /** The Ustad's availability, the learner's time off and other bookings' held times (PRD §8). */
  private async assertSchedulable(
    session: ClassSession,
    startsAt: Date,
    proposedBy: 'ustad' | 'learner',
  ): Promise<void> {
    const guard = findScheduleGuard(this.moduleRef);
    if (!guard) {
      return;
    }
    const endsAt = new Date(startsAt.getTime() + session.durationMinutes * 60_000);
    const problem = await guard.moveProblem({
      bookingId: session.bookingId,
      teacherId: session.teacherId,
      studentId: session.studentId,
      startsAt,
      endsAt,
      proposedBy,
    });
    if (problem === 'slot-unavailable') {
      throw slotUnavailable(startsAt);
    }
    if (problem) {
      throw new InvalidInputError(problem, GUARD_MESSAGES[problem], {
        startsAt: startsAt.toISOString(),
      });
    }
  }

  private createReplacement(
    tx: Tx,
    session: ClassSession,
    mode: RescheduleMode,
    startsAt: Date,
    endsAt: Date,
  ): Promise<ClassSession> {
    return tx.classSession.create({
      data: {
        bookingId: session.bookingId,
        periodId: session.periodId,
        teacherId: session.teacherId,
        studentId: session.studentId,
        kind: mode === 'replacement' ? 'REPLACEMENT' : session.kind,
        status: 'SCHEDULED',
        startsAt,
        endsAt,
        durationMinutes: session.durationMinutes,
        replacesSessionId: session.id,
      },
    });
  }

  private async findRequest(requestId: string): Promise<RescheduleRequest> {
    const request = await this.prisma.rescheduleRequest.findUnique({ where: { id: requestId } });
    if (!request) {
      throw new NotFoundError('reschedule-not-found', 'The request does not exist.');
    }
    return request;
  }

  /** Loads a pending request the actor may answer: the other party to the class. */
  private async loadForCounterpart(
    actor: Actor,
    requestId: string,
  ): Promise<{ request: RescheduleRequest; context: SessionContext }> {
    const request = await this.findRequest(requestId);
    const context = await this.access.requireParticipant(actor, request.sessionId);
    if (request.status !== 'PENDING') {
      throw new InvalidStateError(
        'reschedule-not-pending',
        'This request has already been answered.',
        {
          status: request.status,
        },
      );
    }
    const requesterSide = request.requestedById === context.teacher.userId ? 'ustad' : 'learner';
    if (requesterSide === side(context.role)) {
      throw new ForbiddenError('not-your-decision', 'The other party answers this request.');
    }
    return { request, context };
  }

  private async mustUpdateRequest(
    tx: Tx,
    requestId: string,
    data: Prisma.RescheduleRequestUncheckedUpdateManyInput,
  ): Promise<RescheduleRequest> {
    const result = await tx.rescheduleRequest.updateMany({
      where: { id: requestId, status: 'PENDING' },
      data,
    });
    if (result.count !== 1) {
      throw new ConflictError(
        'reschedule-changed',
        'The request changed meanwhile. Reload and try again.',
      );
    }
    return tx.rescheduleRequest.findUniqueOrThrow({ where: { id: requestId } });
  }

  private record(
    tx: Tx,
    actor: Actor,
    action: string,
    sessionId: string,
    metadata: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      { actorId: actor.userId, action, entityType: 'class_session', entityId: sessionId, metadata },
      tx,
    );
  }
}

const GUARD_MESSAGES = {
  'outside-availability': 'The Ustad is not available at that time.',
  'learner-time-off': 'The learner is away at that time.',
} as const;

const PROBLEM_MESSAGES = {
  'reschedule-too-late': 'It is too close to the class to move it.',
  'proposal-too-soon': 'Choose a time further ahead.',
  'same-time': 'Choose a different time.',
} as const;
