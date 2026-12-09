import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { InvalidStateError, NotFoundError } from '../../../common/errors/domain-error.js';
import type {
  ClassSession,
  MonitoringLog,
  Prisma,
  TicketPriority,
} from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { LiveKitService } from '../../../infrastructure/livekit/livekit.service.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { SupportFacade } from '../../support/index.js';
import type {
  LiveBoardItem,
  LiveBoardView,
  MonitoringLogView,
  ObserverTokenView,
  ReportBody,
  TicketRef,
} from '../classes.contracts.js';
import { qualityFlag } from '../domain/quality-flag.js';
import { LIVE_STATUSES, MISSED_STATUSES } from '../domain/session-status.js';
import { SessionRepository } from '../infrastructure/session.repository.js';
import { classNotFound, SessionAccess } from './session-access.js';
import { StaffNames } from './staff-names.js';
import { presence, roomName, studentParty, teacherParty, toMonitoringLog } from './views.js';

const OBSERVER_TOKEN_TTL_SECONDS = 10 * 60;
const BOARD_LOOKBACK_MS = 12 * 3_600_000;
const BOARD_LOOKAHEAD_MS = 60 * 60_000;
const BOARD_REFRESH_SECONDS = 5;
/** Quality samples arrive in batches about every 60 s; look a little further back. */
const QUALITY_WINDOW_MS = 3 * 60_000;

const REPORT_PRIORITY: Record<ReportBody['category'], TicketPriority> = {
  CHILD_SAFETY: 'URGENT',
  TEACHER_COMPLAINT: 'HIGH',
  STUDENT_COMPLAINT: 'HIGH',
  TECHNICAL: 'NORMAL',
  GENERAL: 'NORMAL',
};

/**
 * Quality and safety oversight (PRD §11, ARCHITECTURE §5.9): the live board,
 * disclosed listen-only observation with a recorded reason, notes, emergency
 * end and safeguarding escalation; and participants' report button.
 */
@Injectable()
export class ModerationUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionRepository,
    private readonly access: SessionAccess,
    private readonly settings: SettingsFacade,
    private readonly livekit: LiveKitService,
    private readonly support: SupportFacade,
    private readonly events: EventBus,
    private readonly audit: AuditFacade,
    private readonly staffNames: StaffNames,
  ) {}

  /** Today's waiting, live, upcoming and missed classes. Polled by the portal. */
  async liveBoard(): Promise<LiveBoardView> {
    const now = new Date();
    const early = await this.settings.get('classes.earlyJoinMinutes');
    const sessions = await this.prisma.classSession.findMany({
      where: {
        startsAt: {
          gte: new Date(now.getTime() - BOARD_LOOKBACK_MS),
          lte: new Date(now.getTime() + BOARD_LOOKAHEAD_MS),
        },
        status: { in: [...LIVE_STATUSES, ...MISSED_STATUSES] },
      },
      orderBy: { startsAt: 'asc' },
      take: 500,
    });
    const ids = sessions.map((session) => session.id);
    const [parties, events, samples, openLogs] = await Promise.all([
      this.access.parties(sessions),
      this.prisma.connectionEvent.findMany({
        where: { sessionId: { in: ids } },
        select: { sessionId: true, role: true, type: true, occurredAt: true },
      }),
      this.prisma.qualitySample.findMany({
        where: {
          sessionId: { in: ids },
          sampledAt: { gte: new Date(now.getTime() - QUALITY_WINDOW_MS) },
        },
        select: {
          sessionId: true,
          userId: true,
          rttMs: true,
          jitterMs: true,
          packetLossBp: true,
          quality: true,
          audioOnly: true,
        },
      }),
      this.prisma.monitoringLog.findMany({
        where: { sessionId: { in: ids }, endedAt: null },
        orderBy: { startedAt: 'asc' },
      }),
    ]);
    const names = await this.staffNames.of(openLogs.map((log) => log.moderatorId));
    const samplesBySession = groupBy(samples, (sample) => sample.sessionId);
    const logsBySession = groupBy(openLogs, (log) => log.sessionId);
    const eventsBySession = new Map<string, typeof events>();
    for (const event of events) {
      eventsBySession.set(event.sessionId, [
        ...(eventsBySession.get(event.sessionId) ?? []),
        event,
      ]);
    }
    const items = sessions
      .map((session): LiveBoardItem | null => {
        const bucket = boardBucket(session, now, early);
        if (!bucket) {
          return null;
        }
        const here = presence(eventsBySession.get(session.id) ?? []);
        return {
          id: session.id,
          kind: session.kind,
          status: session.status,
          bucket,
          startsAt: session.startsAt.toISOString(),
          endsAt: session.endsAt.toISOString(),
          durationMinutes: session.durationMinutes,
          teacher: teacherParty(parties.teachers.get(session.teacherId), session.teacherId),
          student: studentParty(parties.students.get(session.studentId), session.studentId),
          connected: { ustad: here.ustad, student: here.student },
          liveSeconds:
            bucket === 'live' && session.startedAt
              ? Math.floor((now.getTime() - session.startedAt.getTime()) / 1000)
              : null,
          activeObservers: here.observers,
          quality: qualityFlag(samplesBySession.get(session.id) ?? []),
          observers: (logsBySession.get(session.id) ?? []).map((log) => ({
            monitoringLogId: log.id,
            moderatorId: log.moderatorId,
            moderatorName: names.get(log.moderatorId) ?? null,
            startedAt: log.startedAt.toISOString(),
          })),
        };
      })
      .filter((item): item is LiveBoardItem => item !== null);
    return { generatedAt: now.toISOString(), refreshSeconds: BOARD_REFRESH_SECONDS, items };
  }

  /**
   * Listen-only observation. The reason and an audit row are committed
   * before the token is issued; the token is hidden and subscribe-only.
   */
  async observe(actor: Actor, sessionId: string, reason: string): Promise<ObserverTokenView> {
    const session = await this.requireLiveSession(sessionId);
    const log = await this.prisma.$transaction(async (tx) => {
      const created = await tx.monitoringLog.create({
        data: { sessionId, moderatorId: actor.userId, reason },
      });
      await this.record(tx, actor, 'class.observed', sessionId, {
        monitoringLogId: created.id,
        reason,
      });
      return created;
    });
    const room = roomName(session.id);
    const identity = `observer-${log.id}`;
    const token = await this.livekit.createToken({
      room,
      identity,
      name: 'Observer',
      metadata: JSON.stringify({ role: 'OBSERVER', monitoringLogId: log.id }),
      ttlSeconds: OBSERVER_TOKEN_TTL_SECONDS,
      mode: 'observer',
    });
    return {
      url: this.livekit.publicUrl,
      token,
      room,
      identity,
      expiresAt: new Date(Date.now() + OBSERVER_TOKEN_TTL_SECONDS * 1000).toISOString(),
      monitoringLogId: log.id,
    };
  }

  /** A new observer token for the moderator's own open observation of a live class. */
  async refreshObserverToken(actor: Actor, logId: string): Promise<ObserverTokenView> {
    const log = await this.ownLog(actor, logId);
    if (log.endedAt) {
      throw new InvalidStateError('observation-ended', 'This observation has ended.');
    }
    const session = await this.requireLiveSession(log.sessionId);
    const identity = `observer-${log.id}`;
    const token = await this.livekit.createToken({
      room: roomName(session.id),
      identity,
      name: 'Observer',
      metadata: JSON.stringify({ role: 'OBSERVER', monitoringLogId: log.id }),
      ttlSeconds: OBSERVER_TOKEN_TTL_SECONDS,
      mode: 'observer',
    });
    return {
      url: this.livekit.publicUrl,
      token,
      room: roomName(session.id),
      identity,
      expiresAt: new Date(Date.now() + OBSERVER_TOKEN_TTL_SECONDS * 1000).toISOString(),
      monitoringLogId: log.id,
    };
  }

  async saveNotes(actor: Actor, logId: string, notes: string): Promise<MonitoringLogView> {
    const log = await this.ownLog(actor, logId);
    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.monitoringLog.update({ where: { id: log.id }, data: { notes } });
      await this.record(tx, actor, 'class.observation_notes_saved', log.sessionId, {
        monitoringLogId: log.id,
        length: notes.length,
      });
      return saved;
    });
    return this.withName(updated);
  }

  async endObservation(
    actor: Actor,
    logId: string,
    evaluation?: number,
  ): Promise<MonitoringLogView> {
    const log = await this.ownLog(actor, logId);
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.monitoringLog.updateMany({
        where: { id: log.id, endedAt: null },
        data: { endedAt: new Date() },
      });
      // The observer may rate the class as they leave or just after (PRD §21).
      if (evaluation) {
        await tx.monitoringLog.update({
          where: { id: log.id },
          data: { evaluationScore: evaluation },
        });
      }
      await this.record(tx, actor, 'class.observation_ended', log.sessionId, {
        monitoringLogId: log.id,
        ...(evaluation ? { evaluation } : {}),
      });
      return tx.monitoringLog.findUniqueOrThrow({ where: { id: log.id } });
    });
    return this.withName(updated);
  }

  /** Emergency end (classes.terminate): the room closes and staff review the session. */
  async terminate(actor: Actor, sessionId: string, reason: string): Promise<void> {
    const session = await this.requireLiveSession(sessionId);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const changed = await this.sessions.updateIfStatus(
        session.id,
        LIVE_STATUSES,
        {
          status: 'UNDER_REVIEW',
          endedAt: now,
          finalizedAt: now,
          endReason: 'terminated-by-moderator',
        },
        tx,
      );
      if (!changed) {
        throw new InvalidStateError('class-not-live', 'This class is no longer live.');
      }
      await tx.monitoringLog.updateMany({
        where: { sessionId, moderatorId: actor.userId, endedAt: null },
        data: { terminated: true, endedAt: now },
      });
      await this.events.publish(tx, 'session.missed', {
        sessionId,
        bookingId: session.bookingId,
        teacherId: session.teacherId,
        studentId: session.studentId,
        status: 'UNDER_REVIEW',
      });
      await this.record(tx, actor, 'class.terminated', sessionId, { reason });
    });
    await this.livekit.closeRoom(roomName(sessionId));
  }

  /** Opens an urgent, staff-only child-safety ticket about the observed class. */
  async escalate(actor: Actor, logId: string, summary: string): Promise<TicketRef> {
    const log = await this.ownLog(actor, logId);
    const session = await this.sessions.findById(log.sessionId);
    if (!session) {
      throw classNotFound();
    }
    return this.prisma.$transaction(async (tx) => {
      const ticket = await this.support.openTicket(tx, {
        requesterId: actor.userId,
        category: 'CHILD_SAFETY',
        priority: 'URGENT',
        subject: `Safeguarding escalation: class on ${session.startsAt.toISOString().slice(0, 10)}`,
        body: summary,
        sessionId: session.id,
        bookingId: session.bookingId,
        internal: true,
      });
      // The first escalation marks the observation; later ones stay in the audit trail.
      await tx.monitoringLog.updateMany({
        where: { id: log.id, escalatedAt: null },
        data: { escalatedAt: new Date(), escalationTicketId: ticket.id },
      });
      await this.record(tx, actor, 'class.escalated', session.id, {
        monitoringLogId: log.id,
        ticketId: ticket.id,
      });
      return { ticketId: ticket.id, number: ticket.number };
    });
  }

  /** The report button for both classroom participants (PRD §22). */
  async report(actor: Actor, sessionId: string, body: ReportBody): Promise<TicketRef> {
    const { session } = await this.access.requireParticipant(actor, sessionId);
    return this.prisma.$transaction(async (tx) => {
      const ticket = await this.support.openTicket(tx, {
        requesterId: actor.userId,
        category: body.category,
        priority: REPORT_PRIORITY[body.category],
        subject: `Report about the class on ${session.startsAt.toISOString().slice(0, 10)}`,
        body: body.details,
        sessionId: session.id,
        bookingId: session.bookingId,
      });
      await this.record(tx, actor, 'class.reported', session.id, {
        category: body.category,
        ticketId: ticket.id,
      });
      return { ticketId: ticket.id, number: ticket.number };
    });
  }

  private async requireLiveSession(sessionId: string): Promise<ClassSession> {
    const session = await this.sessions.findById(sessionId);
    if (!session) {
      throw classNotFound();
    }
    const [early, grace] = await Promise.all([
      this.settings.get('classes.earlyJoinMinutes'),
      this.settings.get('attendance.graceMinutes'),
    ]);
    const now = Date.now();
    const open =
      LIVE_STATUSES.includes(session.status) &&
      now >= session.startsAt.getTime() - early * 60_000 &&
      now < session.endsAt.getTime() + grace * 60_000;
    if (!open) {
      throw new InvalidStateError('class-not-live', 'This class is not live.', {
        status: session.status,
      });
    }
    return session;
  }

  private async withName(log: MonitoringLog): Promise<MonitoringLogView> {
    const names = await this.staffNames.of([log.moderatorId]);
    return toMonitoringLog(log, names.get(log.moderatorId) ?? null);
  }

  private async ownLog(actor: Actor, logId: string): Promise<MonitoringLog> {
    const log = await this.prisma.monitoringLog.findUnique({ where: { id: logId } });
    if (!log || log.moderatorId !== actor.userId) {
      throw new NotFoundError('monitoring-log-not-found', 'The observation does not exist.');
    }
    return log;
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

export function boardBucket(
  session: Pick<ClassSession, 'status' | 'startsAt'>,
  now: Date,
  earlyJoinMinutes: number,
): LiveBoardItem['bucket'] | null {
  if (session.status === 'IN_PROGRESS') {
    return 'live';
  }
  if (session.status === 'WAITING_FOR_USTAD' || session.status === 'WAITING_FOR_STUDENT') {
    return 'waiting';
  }
  if (session.status === 'SCHEDULED') {
    return session.startsAt.getTime() - earlyJoinMinutes * 60_000 <= now.getTime()
      ? 'waiting'
      : 'upcoming';
  }
  return MISSED_STATUSES.includes(session.status) ? 'missed' : null;
}

function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group) {
      group.push(row);
    } else {
      groups.set(key(row), [row]);
    }
  }
  return groups;
}
