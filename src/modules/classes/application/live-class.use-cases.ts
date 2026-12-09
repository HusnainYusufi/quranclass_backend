import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  ForbiddenError,
  InvalidInputError,
  InvalidStateError,
} from '../../../common/errors/domain-error.js';
import type { SessionStatus } from '../../../generated/prisma/client.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { LiveKitService } from '../../../infrastructure/livekit/livekit.service.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { SupportFacade } from '../../support/index.js';
import type {
  DisputeBody,
  EndClassBody,
  JoinAttemptBody,
  NetworkTestView,
  PresencePingBody,
  ReadingPositionInput,
  ReadingPositionView,
  TicketRef,
} from '../classes.contracts.js';
import { joinBlock } from '../domain/join-window.js';
import { disputeBlock, isEarlyEnd } from '../domain/live-class.js';
import { isLive, LIVE_STATUSES } from '../domain/session-status.js';
import { SessionRepository } from '../infrastructure/session.repository.js';
import { AttendanceJob } from './attendance.job.js';
import { LiveKitWebhookUseCase } from './livekit-webhook.use-case.js';
import { SessionAccess } from './session-access.js';
import { roomName } from './views.js';

const NETWORK_TEST_TTL_SECONDS = 2 * 60;

const DISPUTE_MESSAGES = {
  'class-not-finished': 'This class has not finished yet.',
  'class-already-under-review': 'Our team is already reviewing this class.',
  'class-not-disputable': 'This class outcome cannot be disputed.',
  'class-already-disputed': 'This class has already been disputed.',
  'dispute-window-closed': 'The time to dispute this class has passed.',
} as const;

/**
 * The live classroom beyond joining (PRD §10-§12, ARCHITECTURE §5.7): the
 * Ustad's end of class, the shared reading position, presence heartbeats,
 * join telemetry, the pre-join network check, and outcome disputes.
 */
@Injectable()
export class LiveClassUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionRepository,
    private readonly access: SessionAccess,
    private readonly settings: SettingsFacade,
    private readonly livekit: LiveKitService,
    private readonly events: EventBus,
    private readonly audit: AuditFacade,
    private readonly support: SupportFacade,
    private readonly attendance: AttendanceJob,
    private readonly webhook: LiveKitWebhookUseCase,
  ) {}

  /**
   * The Ustad ends the class for everyone: the room closes, open connections
   * are closed at this moment, and attendance is decided at once. Ending
   * before the scheduled end needs a reason, which staff see if the class
   * comes up short.
   */
  async endClass(
    actor: Actor,
    sessionId: string,
    body: EndClassBody,
  ): Promise<{ status: SessionStatus; finalized: boolean }> {
    const { session, role } = await this.access.requireParticipant(actor, sessionId);
    if (role !== 'USTAD') {
      throw new ForbiddenError(
        'class-end-ustad-only',
        'Only the Ustad can end the class for everyone.',
      );
    }
    if (!isLive(session.status) || session.finalizedAt || session.endRequestedAt) {
      throw new InvalidStateError('class-not-live', 'This class is not live.', {
        status: session.status,
      });
    }
    const now = new Date();
    const grace = await this.settings.get('attendance.graceMinutes');
    const noShowDecidable = now.getTime() >= session.startsAt.getTime() + grace * 60_000;
    if (!session.startedAt && !noShowDecidable) {
      throw new InvalidStateError(
        'class-not-started',
        'The class can be ended once it has started, or once the waiting time is over.',
      );
    }
    const early = isEarlyEnd(session, now);
    if (early && !body.reason) {
      throw new InvalidInputError('end-reason-required', 'Say why the class is ending early.');
    }
    await this.prisma.$transaction(async (tx) => {
      const changed = await this.sessions.updateIfStatus(
        session.id,
        LIVE_STATUSES,
        {
          endedById: actor.userId,
          endRequestedAt: now,
          earlyEndReason: early ? (body.reason ?? null) : null,
          earlyEndNote: early ? (body.note ?? null) : null,
        },
        tx,
      );
      if (!changed) {
        throw new InvalidStateError('class-not-live', 'This class is no longer live.');
      }
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'class.ended_by_ustad',
          entityType: 'class_session',
          entityId: session.id,
          metadata: { early, reason: early ? (body.reason ?? null) : null },
        },
        tx,
      );
    });
    const room = roomName(session.id);
    await this.livekit.sendData(room, 'class', { type: 'ended', by: 'USTAD' });
    await this.livekit.closeRoom(room);
    await this.webhook.closeAll(session.id, now);
    const finalized = await this.attendance.finalizeNow(session.id, now);
    const updated = await this.sessions.findById(session.id);
    return { status: updated?.status ?? session.status, finalized };
  }

  /** The Ustad moves the shared reading position; the learner's reader follows. */
  async setReadingPosition(
    actor: Actor,
    sessionId: string,
    input: ReadingPositionInput,
  ): Promise<ReadingPositionView> {
    const { session, role } = await this.access.requireParticipant(actor, sessionId);
    if (role !== 'USTAD') {
      throw new ForbiddenError(
        'reading-position-ustad-only',
        'Only the Ustad leads the reading position.',
      );
    }
    await this.requireOpenRoom(session);
    const now = new Date();
    const position: ReadingPositionView = {
      surahNumber: input.surahNumber,
      ayah: input.ayah,
      page: input.page,
      juz: input.juz,
      updatedAt: now.toISOString(),
      seq: now.getTime(),
    };
    await this.prisma.classSession.update({
      where: { id: session.id },
      data: { readingPosition: position },
    });
    await this.livekit.sendData(roomName(session.id), 'reading', {
      type: 'reading',
      sessionId: session.id,
      position,
    });
    return position;
  }

  async readingPosition(actor: Actor, sessionId: string): Promise<ReadingPositionView | null> {
    const { session } = await this.access.requireParticipant(actor, sessionId);
    return toPosition(session.readingPosition);
  }

  /**
   * A heartbeat from the classroom while connected, every 30 s. With LiveKit's
   * own record it keeps attendance true when webhooks are lost.
   */
  async presence(actor: Actor, sessionId: string, body: PresencePingBody): Promise<boolean> {
    const { session, role } = await this.access.requireParticipant(actor, sessionId);
    const early = await this.settings.get('classes.earlyJoinMinutes');
    if (joinBlock(session, early, new Date()) !== null) {
      return false;
    }
    const now = new Date();
    await this.prisma.classPresencePing.upsert({
      where: { sessionId_participantSid: { sessionId, participantSid: body.participantSid } },
      create: {
        sessionId,
        userId: actor.userId,
        role,
        participantSid: body.participantSid,
        firstSeenAt: now,
        lastSeenAt: now,
      },
      update: { lastSeenAt: now },
    });
    return true;
  }

  /** How long a join took and over which path (ARCHITECTURE §5.7 join P95, TURN share). */
  async recordJoinAttempt(actor: Actor, sessionId: string, body: JoinAttemptBody): Promise<void> {
    const { role } = await this.access.requireParticipant(actor, sessionId);
    await this.prisma.classJoinAttempt.create({
      data: {
        sessionId,
        userId: actor.userId,
        role,
        outcome: body.outcome,
        joinMs: body.outcome === 'CONNECTED' ? (body.joinMs ?? null) : null,
        errorCode: body.errorCode ?? null,
        candidateType: body.candidateType ?? null,
        protocol: body.protocol ?? null,
        networkVerdict: body.networkVerdict ?? null,
        attemptedAt: body.attemptedAt,
      },
    });
  }

  /**
   * A short token for the pre-join network check, in a throwaway room that is
   * not the class room, so the check never counts as attendance.
   */
  async networkTest(actor: Actor, sessionId: string): Promise<NetworkTestView> {
    await this.access.requireParticipant(actor, sessionId);
    const { room, token } = await this.livekit.networkTestToken(
      `nettest-${randomUUID()}`,
      NETWORK_TEST_TTL_SECONDS,
    );
    return {
      url: this.livekit.publicUrl,
      token,
      room,
      expiresAt: new Date(Date.now() + NETWORK_TEST_TTL_SECONDS * 1000).toISOString(),
    };
  }

  /**
   * Either side disputes a final outcome within the dispute window: the class
   * goes to staff review (UNDER_REVIEW) with a ticket, and the other side and
   * staff are told. Staff resolve it like any class under review.
   */
  async dispute(actor: Actor, sessionId: string, body: DisputeBody): Promise<TicketRef> {
    const { session } = await this.access.requireParticipant(actor, sessionId);
    const windowHours = await this.settings.get('classes.disputeWindowHours');
    const now = new Date();
    const block = disputeBlock(session, windowHours, now);
    if (block) {
      throw new InvalidStateError(block, DISPUTE_MESSAGES[block], { status: session.status });
    }
    return this.prisma.$transaction(async (tx) => {
      const ticket = await this.support.openTicket(tx, {
        requesterId: actor.userId,
        category: 'GENERAL',
        priority: 'HIGH',
        subject: `Dispute about the class on ${session.startsAt.toISOString().slice(0, 10)}`,
        body: `${body.reason}: ${body.details}`,
        sessionId: session.id,
        bookingId: session.bookingId,
      });
      const changed = await this.sessions.updateIfStatus(
        session.id,
        [session.status],
        {
          status: 'UNDER_REVIEW',
          disputedAt: now,
          disputedById: actor.userId,
          disputeReason: body.reason,
          disputeDetails: body.details,
          disputedStatus: session.status,
          disputeTicketId: ticket.id,
        },
        tx,
      );
      if (!changed) {
        throw new ConflictError(
          'class-changed',
          'The class changed meanwhile. Reload and try again.',
        );
      }
      await this.events.publish(tx, 'session.disputed', {
        sessionId: session.id,
        bookingId: session.bookingId,
        teacherId: session.teacherId,
        studentId: session.studentId,
        disputedById: actor.userId,
        previousStatus: session.status,
        ticketId: ticket.id,
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'class.disputed',
          entityType: 'class_session',
          entityId: session.id,
          metadata: { from: session.status, reason: body.reason, ticketId: ticket.id },
        },
        tx,
      );
      return { ticketId: ticket.id, number: ticket.number };
    });
  }

  private async requireOpenRoom(session: Parameters<typeof joinBlock>[0]): Promise<void> {
    const early = await this.settings.get('classes.earlyJoinMinutes');
    if (joinBlock(session, early, new Date()) !== null) {
      throw new InvalidStateError('class-not-live', 'This class is not live.', {
        status: session.status,
      });
    }
  }
}

/** The stored reading position, or null when unset or malformed. */
export function toPosition(value: unknown): ReadingPositionView | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const raw = value as Record<string, unknown>;
  const int = (key: string): number | null =>
    typeof raw[key] === 'number' && Number.isInteger(raw[key]) ? (raw[key] as number) : null;
  const updatedAt = typeof raw['updatedAt'] === 'string' ? raw['updatedAt'] : null;
  const seq = int('seq');
  if (!updatedAt || seq === null) {
    return null;
  }
  return {
    surahNumber: int('surahNumber'),
    ayah: int('ayah'),
    page: int('page'),
    juz: int('juz'),
    updatedAt,
    seq,
  };
}
