import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import type { ClassSession, RescheduleRequest } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { SettingsFacade } from '../../settings/index.js';
import type { CalendarQuery, ClassRole, SessionView, UpcomingQuery } from '../classes.contracts.js';
import { HELD_STATUSES, LIVE_STATUSES } from '../domain/session-status.js';
import { type ParticipantScope, SessionAccess } from './session-access.js';
import { presence, toSessionView } from './views.js';

/** What students, parents and Ustads see of their classes. */
@Injectable()
export class ParticipantQueries {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SessionAccess,
    private readonly settings: SettingsFacade,
  ) {}

  /** Classes not yet over, soonest first: held (awaiting payment), scheduled and live. */
  async upcoming(actor: Actor, query: UpcomingQuery): Promise<SessionView[]> {
    const scope = await this.access.scopeFor(actor);
    if (!scope) {
      return [];
    }
    const sessions = await this.prisma.classSession.findMany({
      where: {
        AND: [scope.where],
        status: { in: [...HELD_STATUSES, ...LIVE_STATUSES] },
        endsAt: { gt: new Date() },
      },
      orderBy: { startsAt: 'asc' },
      take: query.limit,
    });
    return this.views(actor, scope, sessions);
  }

  /** Every class in a date range, for the calendar. */
  async calendar(actor: Actor, query: CalendarQuery): Promise<SessionView[]> {
    const scope = await this.access.scopeFor(actor);
    if (!scope) {
      return [];
    }
    const sessions = await this.prisma.classSession.findMany({
      where: {
        AND: [scope.where],
        status: { not: 'RESCHEDULED' },
        startsAt: { lt: query.to },
        endsAt: { gt: query.from },
      },
      orderBy: { startsAt: 'asc' },
      take: 500,
    });
    return this.views(actor, scope, sessions);
  }

  async detail(actor: Actor, sessionId: string): Promise<SessionView> {
    const context = await this.access.requireParticipant(actor, sessionId);
    const [earlyJoinMinutes, disputeWindowHours, pending, observerPresent] = await Promise.all([
      this.settings.get('classes.earlyJoinMinutes'),
      this.settings.get('classes.disputeWindowHours'),
      this.prisma.rescheduleRequest.findFirst({ where: { sessionId, status: 'PENDING' } }),
      this.observerPresence([sessionId]),
    ]);
    return toSessionView(context.session, {
      role: context.role,
      teacher: context.teacher,
      student: context.student,
      earlyJoinMinutes,
      now: new Date(),
      actorUserId: actor.userId,
      pendingReschedule: pending,
      observerPresent: observerPresent ? (observerPresent.get(sessionId) ?? false) : null,
      disputeWindowHours,
    });
  }

  private async views(
    actor: Actor,
    scope: ParticipantScope,
    sessions: readonly ClassSession[],
  ): Promise<SessionView[]> {
    if (sessions.length === 0) {
      return [];
    }
    const ids = sessions.map((session) => session.id);
    const [earlyJoinMinutes, disputeWindowHours, parties, pending, observers] = await Promise.all([
      this.settings.get('classes.earlyJoinMinutes'),
      this.settings.get('classes.disputeWindowHours'),
      this.access.parties(sessions),
      this.prisma.rescheduleRequest.findMany({
        where: { sessionId: { in: ids }, status: 'PENDING' },
      }),
      this.observerPresence(ids),
    ]);
    const pendingBySession = new Map<string, RescheduleRequest>(
      pending.map((request) => [request.sessionId, request]),
    );
    const now = new Date();
    return sessions.map((session) => {
      const student = parties.students.get(session.studentId);
      const role: ClassRole =
        session.teacherId === scope.teacherId
          ? 'USTAD'
          : student?.userId === actor.userId
            ? 'STUDENT'
            : 'GUARDIAN';
      return toSessionView(session, {
        role,
        teacher: parties.teachers.get(session.teacherId),
        student,
        earlyJoinMinutes,
        now,
        actorUserId: actor.userId,
        pendingReschedule: pendingBySession.get(session.id) ?? null,
        observerPresent: observers ? (observers.get(session.id) ?? false) : null,
        disputeWindowHours,
      });
    });
  }

  /**
   * Whether an observer is in each room, only when the live indicator is on
   * (moderation.showObserverPresence); null otherwise.
   */
  private async observerPresence(
    sessionIds: readonly string[],
  ): Promise<Map<string, boolean> | null> {
    if (!(await this.settings.get('moderation.showObserverPresence'))) {
      return null;
    }
    const events = await this.prisma.connectionEvent.findMany({
      where: { sessionId: { in: [...sessionIds] }, role: 'OBSERVER' },
      select: { sessionId: true, role: true, type: true, occurredAt: true },
    });
    const bySession = new Map<string, typeof events>();
    for (const event of events) {
      bySession.set(event.sessionId, [...(bySession.get(event.sessionId) ?? []), event]);
    }
    return new Map(sessionIds.map((id) => [id, presence(bySession.get(id) ?? []).observers > 0]));
  }
}
