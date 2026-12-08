import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { ConflictError, InvalidStateError } from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { FinanceFacade } from '../../finance/index.js';
import type {
  AdminSessionDetail,
  AdminSessionListQuery,
  AdminSessionView,
  MonitoringEntryView,
  MonitoringListQuery,
  ResolveBody,
} from '../classes.contracts.js';
import { REVIEWABLE_STATUSES } from '../domain/session-status.js';
import { rescheduleMode } from '../domain/reschedule-policy.js';
import { SessionRepository } from '../infrastructure/session.repository.js';
import { classNotFound, SessionAccess } from './session-access.js';
import { StaffNames } from './staff-names.js';
import {
  monitoringStatus,
  studentParty,
  teacherParty,
  toAdminSession,
  toConnectionEvent,
  toMonitoringLog,
} from './views.js';

/** Staff view of sessions and resolution of disputed ones (bookings.manage). */
@Injectable()
export class AdminSessionsUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionRepository,
    private readonly access: SessionAccess,
    private readonly events: EventBus,
    private readonly audit: AuditFacade,
    private readonly staffNames: StaffNames,
    private readonly finance: FinanceFacade,
  ) {}

  async list(query: AdminSessionListQuery): Promise<Page<AdminSessionView>> {
    const where: Prisma.ClassSessionWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.needsReview ? { status: { in: [...REVIEWABLE_STATUSES] } } : {}),
      ...(query.teacherId ? { teacherId: query.teacherId } : {}),
      ...(query.studentId ? { studentId: query.studentId } : {}),
      ...(query.bookingId ? { bookingId: query.bookingId } : {}),
      ...(query.from || query.to
        ? {
            startsAt: {
              ...(query.from ? { gte: query.from } : {}),
              ...(query.to ? { lt: query.to } : {}),
            },
          }
        : {}),
      ...(query.cursor ? { id: { lt: query.cursor } } : {}),
    };
    const rows = await this.prisma.classSession.findMany({
      where,
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    const parties = await this.access.parties(page.items);
    return {
      items: page.items.map((session) =>
        toAdminSession(
          session,
          parties.teachers.get(session.teacherId),
          parties.students.get(session.studentId),
        ),
      ),
      nextCursor: page.nextCursor,
    };
  }

  async detail(sessionId: string): Promise<AdminSessionDetail> {
    const session = await this.prisma.classSession.findUnique({
      where: { id: sessionId },
      include: {
        connectionEvents: { orderBy: { occurredAt: 'asc' } },
        monitoringLogs: { orderBy: { startedAt: 'asc' } },
        reschedules: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!session) {
      throw classNotFound();
    }
    const [parties, names] = await Promise.all([
      this.access.parties([session]),
      this.staffNames.of(session.monitoringLogs.map((log) => log.moderatorId)),
    ]);
    const mode = rescheduleMode(session.status) === 'replacement' ? 'replacement' : 'move';
    return {
      ...toAdminSession(
        session,
        parties.teachers.get(session.teacherId),
        parties.students.get(session.studentId),
      ),
      connectionEvents: session.connectionEvents.map(toConnectionEvent),
      monitoringLogs: session.monitoringLogs.map((log) =>
        toMonitoringLog(log, names.get(log.moderatorId) ?? null),
      ),
      reschedules: session.reschedules.map((request) => ({
        id: request.id,
        sessionId: request.sessionId,
        proposedStartsAt: request.proposedStartsAt.toISOString(),
        reason: request.reason,
        status: request.status,
        mode,
        newSessionId: request.newSessionId,
        respondedAt: request.respondedAt?.toISOString() ?? null,
        createdAt: request.createdAt.toISOString(),
        requestedById: request.requestedById,
        respondedById: request.respondedById,
      })),
    };
  }

  /** `GET /admin/monitoring`: observation history and escalations, newest first. */
  async monitoringLogs(query: MonitoringListQuery): Promise<Page<MonitoringEntryView>> {
    const statusWhere: Prisma.MonitoringLogWhereInput =
      query.status === 'ACTIVE'
        ? { endedAt: null, terminated: false }
        : query.status === 'ENDED'
          ? { endedAt: { not: null }, terminated: false }
          : query.status === 'TERMINATED'
            ? { terminated: true }
            : {};
    const rows = await this.prisma.monitoringLog.findMany({
      where: {
        ...statusWhere,
        ...(query.moderatorId ? { moderatorId: query.moderatorId } : {}),
        ...(query.sessionId ? { sessionId: query.sessionId } : {}),
        ...(query.escalated === undefined
          ? {}
          : { escalatedAt: query.escalated ? { not: null } : null }),
        ...(query.from || query.to
          ? {
              startedAt: {
                ...(query.from ? { gte: query.from } : {}),
                ...(query.to ? { lt: query.to } : {}),
              },
            }
          : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      include: { session: true },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    const [parties, names] = await Promise.all([
      this.access.parties(page.items.map((log) => log.session)),
      this.staffNames.of(page.items.map((log) => log.moderatorId)),
    ]);
    return {
      items: page.items.map((log) => {
        const teacher = teacherParty(
          parties.teachers.get(log.session.teacherId),
          log.session.teacherId,
        );
        const student = studentParty(
          parties.students.get(log.session.studentId),
          log.session.studentId,
        );
        return {
          ...toMonitoringLog(log, names.get(log.moderatorId) ?? null),
          status: monitoringStatus(log),
          hasNotes: Boolean(log.notes?.trim()),
          session: {
            id: log.session.id,
            status: log.session.status,
            startsAt: log.session.startsAt.toISOString(),
            endsAt: log.session.endsAt.toISOString(),
            teacher: { id: teacher.id, displayName: teacher.displayName },
            student: { id: student.id, fullName: student.fullName },
          },
        };
      }),
      nextCursor: page.nextCursor,
    };
  }

  /** Decides a disputed, interrupted or both-absent session. */
  async resolve(actor: Actor, sessionId: string, body: ResolveBody): Promise<AdminSessionView> {
    const session = await this.sessions.findById(sessionId);
    if (!session) {
      throw classNotFound();
    }
    if (!REVIEWABLE_STATUSES.includes(session.status)) {
      throw new InvalidStateError(
        'class-not-under-review',
        'This class does not need a decision.',
        {
          status: session.status,
        },
      );
    }
    const disputed = session.disputedStatus;
    if (body.outcome === 'RESTORE' && !disputed) {
      throw new InvalidStateError(
        'class-not-disputed',
        'Only a disputed class can keep its original outcome.',
      );
    }
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const changed = await this.sessions.updateIfStatus(
        session.id,
        [session.status],
        body.outcome === 'RESTORE' && disputed
          ? { status: disputed }
          : body.outcome === 'COMPLETED'
            ? { status: 'COMPLETED', finalizedAt: session.finalizedAt ?? now }
            : {
                status: 'CANCELLED',
                finalizedAt: session.finalizedAt ?? now,
                cancelledAt: now,
                cancelledById: actor.userId,
                cancelReason: body.reason,
              },
        tx,
      );
      if (!changed) {
        throw new ConflictError(
          'class-changed',
          'The class changed meanwhile. Reload and try again.',
        );
      }
      const base = {
        sessionId: session.id,
        bookingId: session.bookingId,
        teacherId: session.teacherId,
        studentId: session.studentId,
      };
      if (body.outcome === 'RESTORE') {
        // The original outcome and everything it caused stand.
      } else if (body.outcome === 'COMPLETED') {
        // A disputed class that had completed keeps its earning; others earn now.
        if (disputed !== 'COMPLETED') {
          await this.events.publish(tx, 'session.completed', {
            ...base,
            periodId: session.periodId,
          });
        }
      } else {
        // An earning from the overturned outcome (completed, or a paid no-show)
        // goes back; one already paid out needs a finance adjustment instead.
        await this.finance.reverseEarning(
          tx,
          session.id,
          `class resolved as cancelled: ${body.reason}`,
        );
        await this.events.publish(tx, 'session.cancelled', {
          ...base,
          reason: body.reason,
          ...(body.creditLearner ? { creditLearner: true } : {}),
        });
      }
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'class.resolved',
          entityType: 'class_session',
          entityId: session.id,
          metadata: {
            from: session.status,
            outcome: body.outcome,
            reason: body.reason,
            disputedStatus: disputed,
            creditLearner: body.creditLearner ?? false,
          },
        },
        tx,
      );
    });
    const updated = await this.sessions.findById(sessionId);
    if (!updated) {
      throw classNotFound();
    }
    const parties = await this.access.parties([updated]);
    return toAdminSession(
      updated,
      parties.teachers.get(updated.teacherId),
      parties.students.get(updated.studentId),
    );
  }
}
