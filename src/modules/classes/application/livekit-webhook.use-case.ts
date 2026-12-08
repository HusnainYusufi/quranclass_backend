import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import type { WebhookEvent } from 'livekit-server-sdk';
import type { ClassSession, ParticipantRole } from '../../../generated/prisma/client.js';
import { LiveKitService } from '../../../infrastructure/livekit/livekit.service.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { StudentsFacade } from '../../students/index.js';
import { TeachersFacade } from '../../teachers/index.js';
import { LIVE_STATUSES, liveStatus, type PresenceRole } from '../domain/session-status.js';
import { SessionRepository } from '../infrastructure/session.repository.js';
import { presence, sessionIdFromRoom } from './views.js';

const HANDLED = new Set(['participant_joined', 'participant_left', 'room_finished']);
const OBSERVER_PREFIX = 'observer-';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PARTICIPANT_ROLES: ReadonlySet<string> = new Set(['USTAD', 'STUDENT', 'GUARDIAN']);

/**
 * LiveKit webhooks (ARCHITECTURE §5.7 step 5): verify the signature, drop
 * repeats, store the connection event and move the live status along.
 * Attendance itself is decided later by the finalizer job.
 */
@Injectable()
export class LiveKitWebhookUseCase {
  private readonly logger = new Logger(LiveKitWebhookUseCase.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly livekit: LiveKitService,
    private readonly sessions: SessionRepository,
    private readonly teachers: TeachersFacade,
    private readonly students: StudentsFacade,
  ) {}

  async receive(rawBody: string | undefined, authorization: string | undefined): Promise<void> {
    let event: WebhookEvent;
    try {
      if (!rawBody) {
        throw new Error('empty body');
      }
      event = await this.livekit.receiveWebhook(rawBody, authorization);
    } catch {
      throw new UnauthorizedException('The webhook signature is not valid.');
    }
    if (!HANDLED.has(event.event)) {
      return;
    }
    const sessionId = sessionIdFromRoom(event.room?.name);
    if (sessionId && event.event === 'room_finished') {
      // Everyone is gone: close connections whose leave webhook never came.
      const finishedAtMs = Number(event.createdAt) * 1000;
      await this.closeAll(sessionId, new Date(finishedAtMs > 0 ? finishedAtMs : Date.now()));
      return;
    }
    const participant = event.participant;
    if (!sessionId || !participant) {
      return;
    }
    const type = event.event === 'participant_joined' ? 'JOINED' : 'LEFT';
    const createdAtMs = Number(event.createdAt) * 1000;
    const joinedAtMs = Number(participant.joinedAtMs);
    const occurredAt = new Date(
      type === 'JOINED' && joinedAtMs > 0 ? joinedAtMs : createdAtMs > 0 ? createdAtMs : Date.now(),
    );
    const eventId = event.id || `${event.event}:${participant.sid}:${createdAtMs}`;

    await this.prisma.$transaction(async (tx) => {
      // ON CONFLICT DO NOTHING keeps the transaction usable when the event is a repeat.
      const receipt = await tx.webhookReceipt.createMany({
        data: [{ provider: 'livekit', eventId, type: event.event }],
        skipDuplicates: true,
      });
      if (receipt.count === 0) {
        return;
      }
      const session = await this.sessions.lock(sessionId, tx);
      if (!session) {
        return;
      }
      if (participant.identity.startsWith(OBSERVER_PREFIX)) {
        await this.recordObserver(tx, session, participant.identity, type, occurredAt, eventId);
        return;
      }
      if (!UUID.test(participant.identity)) {
        this.logger.warn({ sessionId, identity: participant.identity }, 'Unknown room identity');
        return;
      }
      const role = await this.roleOf(session, participant.identity, participant.metadata);
      await tx.connectionEvent.createMany({
        data: [
          {
            sessionId,
            userId: participant.identity,
            role,
            type,
            occurredAt,
            providerEventId: eventId,
            participantSid: participant.sid || null,
          },
        ],
        skipDuplicates: true,
      });
      await this.updateLiveStatus(tx, session, occurredAt);
    });
  }

  /**
   * Adds a leave, at `at`, for every connection still open: after the room
   * closed (room_finished) or after the Ustad ended the class.
   */
  async closeAll(sessionId: string, at: Date): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const session = await this.sessions.lock(sessionId, tx);
      if (!session) {
        return 0;
      }
      const events = await tx.connectionEvent.findMany({
        where: { sessionId, role: { not: 'OBSERVER' }, participantSid: { not: null } },
        select: { participantSid: true, userId: true, role: true, type: true },
      });
      const closed = new Set(
        events.filter((event) => event.type === 'LEFT').map((event) => event.participantSid),
      );
      const open = events.filter(
        (event) => event.type === 'JOINED' && !closed.has(event.participantSid),
      );
      if (open.length === 0) {
        return 0;
      }
      const { count } = await tx.connectionEvent.createMany({
        data: open.map((event) => ({
          sessionId,
          userId: event.userId,
          role: event.role,
          type: 'LEFT' as const,
          occurredAt: at,
          providerEventId: `closed:${event.participantSid}`,
          participantSid: event.participantSid,
        })),
        skipDuplicates: true,
      });
      await this.updateLiveStatus(tx, session, at);
      return count;
    });
  }

  /** Moves the live status along after joins or leaves recorded by another source. */
  async refreshLiveStatus(tx: Tx, sessionId: string, at: Date): Promise<void> {
    const session = await this.sessions.lock(sessionId, tx);
    if (session) {
      await this.updateLiveStatus(tx, session, at);
    }
  }

  private async recordObserver(
    tx: Tx,
    session: ClassSession,
    identity: string,
    type: 'JOINED' | 'LEFT',
    occurredAt: Date,
    eventId: string,
  ): Promise<void> {
    const logId = identity.slice(OBSERVER_PREFIX.length);
    if (!UUID.test(logId)) {
      return;
    }
    const log = await tx.monitoringLog.findUnique({ where: { id: logId } });
    if (!log || log.sessionId !== session.id) {
      return;
    }
    await tx.connectionEvent.createMany({
      data: [
        {
          sessionId: session.id,
          userId: log.moderatorId,
          role: 'OBSERVER',
          type,
          occurredAt,
          providerEventId: eventId,
        },
      ],
      skipDuplicates: true,
    });
    if (type === 'LEFT') {
      await tx.monitoringLog.updateMany({
        where: { id: log.id, endedAt: null },
        data: { endedAt: occurredAt },
      });
    }
  }

  /** The role signed into the token's metadata, or worked out from the session's parties. */
  private async roleOf(
    session: ClassSession,
    userId: string,
    metadata: string,
  ): Promise<ParticipantRole> {
    try {
      const parsed = JSON.parse(metadata) as { role?: unknown };
      if (typeof parsed.role === 'string' && PARTICIPANT_ROLES.has(parsed.role)) {
        return parsed.role as ParticipantRole;
      }
    } catch {
      // Fall through to the parties.
    }
    const [teacher, students] = await Promise.all([
      this.teachers.findSummary(session.teacherId),
      this.students.findSummaries([session.studentId]),
    ]);
    if (teacher?.userId === userId) {
      return 'USTAD';
    }
    return students.get(session.studentId)?.userId === userId ? 'STUDENT' : 'GUARDIAN';
  }

  private async updateLiveStatus(tx: Tx, session: ClassSession, occurredAt: Date): Promise<void> {
    if (session.finalizedAt || !LIVE_STATUSES.includes(session.status)) {
      return;
    }
    const events = await tx.connectionEvent.findMany({
      where: { sessionId: session.id, role: { not: 'OBSERVER' } },
      select: { role: true, type: true, occurredAt: true },
    });
    const now = presence(events);
    const connected = new Set<PresenceRole>([
      ...(now.ustad ? (['USTAD'] as const) : []),
      ...(now.student ? (['STUDENT'] as const) : []),
    ]);
    const firstJoin = (roles: readonly ParticipantRole[]) =>
      events
        .filter((event) => event.type === 'JOINED' && roles.includes(event.role))
        .reduce<Date | null>(
          (earliest, event) =>
            earliest && earliest <= event.occurredAt ? earliest : event.occurredAt,
          null,
        );
    const bothIn = now.ustad && now.student;
    await this.sessions.updateIfStatus(
      session.id,
      LIVE_STATUSES,
      {
        status: liveStatus(connected, session.startedAt !== null),
        teacherJoinedAt: session.teacherJoinedAt ?? firstJoin(['USTAD']),
        studentJoinedAt: session.studentJoinedAt ?? firstJoin(['STUDENT', 'GUARDIAN']),
        startedAt: session.startedAt ?? (bothIn ? occurredAt : null),
      },
      tx,
    );
  }
}
