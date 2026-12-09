import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { EventPayload } from '../../../common/events/event-types.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { LiveKitService } from '../../../infrastructure/livekit/livekit.service.js';
import type { Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { StudentsFacade } from '../../students/index.js';
import { SupportFacade } from '../../support/index.js';
import { TeachersFacade } from '../../teachers/index.js';
import { roomName } from './views.js';

/** Shown to families on each cancelled class; the notice itself explains next steps. */
export const TEACHER_UNAVAILABLE_REASON = 'Ustad unavailable';

/** Rooms that are open now: someone has joined or the class is under way. */
const OPEN_ROOM_STATUSES = ['WAITING_FOR_USTAD', 'WAITING_FOR_STUDENT', 'IN_PROGRESS'] as const;
const WITHDRAWN_STATUSES = new Set(['SUSPENDED', 'DEACTIVATED']);

/**
 * A suspended or deactivated Ustad stops teaching at once (PRD §6, §20, §28):
 * open rooms close and go to staff review, classes not yet over are cancelled,
 * one staff ticket lists the affected families, and families are told once.
 * Join tokens are refused separately (JoinUseCase checks the Ustad's status).
 */
@Injectable()
export class TeacherStatusHandler implements OnModuleInit {
  private readonly logger = new Logger(TeacherStatusHandler.name);

  constructor(
    private readonly bus: EventBus,
    private readonly livekit: LiveKitService,
    private readonly teachers: TeachersFacade,
    private readonly students: StudentsFacade,
    private readonly support: SupportFacade,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('teacher.status_changed', 'classes.teacher-status-changed', (payload, tx) =>
      this.onStatusChanged(payload, tx),
    );
  }

  async onStatusChanged(payload: EventPayload<'teacher.status_changed'>, tx: Tx): Promise<void> {
    if (!WITHDRAWN_STATUSES.has(payload.to)) {
      return;
    }
    const now = new Date();
    const closed = await tx.classSession.updateManyAndReturn({
      where: { teacherId: payload.teacherId, status: { in: [...OPEN_ROOM_STATUSES] } },
      data: {
        status: 'UNDER_REVIEW',
        endedAt: now,
        finalizedAt: now,
        endReason: payload.safeguarding ? 'teacher-safeguarding-suspension' : 'teacher-withdrawn',
      },
    });
    for (const session of closed) {
      await this.bus.publish(tx, 'session.missed', {
        sessionId: session.id,
        bookingId: session.bookingId,
        teacherId: session.teacherId,
        studentId: session.studentId,
        status: 'UNDER_REVIEW',
      });
    }
    const cancelled = await tx.classSession.updateManyAndReturn({
      where: {
        teacherId: payload.teacherId,
        status: { in: ['TENTATIVE', 'SCHEDULED'] },
        endsAt: { gt: now },
      },
      data: {
        status: 'CANCELLED',
        cancelledAt: now,
        cancelledById: payload.actorId,
        cancelReason: TEACHER_UNAVAILABLE_REASON,
        holdExpiresAt: null,
      },
    });
    for (const session of cancelled) {
      await this.bus.publish(tx, 'session.cancelled', {
        sessionId: session.id,
        bookingId: session.bookingId,
        teacherId: session.teacherId,
        studentId: session.studentId,
        reason: TEACHER_UNAVAILABLE_REASON,
      });
    }
    // Media is outside the transaction: close rooms now; a retry closes them again harmlessly.
    for (const session of closed) {
      await this.livekit.closeRoom(roomName(session.id)).catch((error: unknown) => {
        this.logger.warn(`Could not close room for session ${session.id}: ${String(error)}`);
      });
    }

    const affected = [...closed, ...cancelled];
    if (affected.length === 0) {
      return;
    }
    const studentIds = [...new Set(affected.map((session) => session.studentId))];
    const bookingIds = [...new Set(affected.map((session) => session.bookingId))];
    const [teacher, names] = await Promise.all([
      this.teachers.findSummary(payload.teacherId),
      this.students.findSummaries(studentIds),
    ]);
    const lines = bookingIds.map((bookingId) => {
      const sessions = affected.filter((session) => session.bookingId === bookingId);
      const first = sessions.reduce((a, b) => (a.startsAt <= b.startsAt ? a : b));
      const name = names.get(first.studentId)?.fullName ?? first.studentId;
      return `- ${name}: booking ${bookingId}, ${sessions.length} class(es) withdrawn, the first on ${first.startsAt.toISOString()}`;
    });
    const action = payload.to === 'DEACTIVATED' ? 'deactivated' : 'suspended';
    const ticket = await this.support.openTicket(tx, {
      requesterId: payload.actorId,
      category: payload.safeguarding ? 'CHILD_SAFETY' : 'BOOKING',
      priority: payload.safeguarding ? 'URGENT' : 'HIGH',
      subject: `${payload.safeguarding ? 'Safeguarding: ' : ''}Ustad ${teacher?.displayName ?? payload.teacherId} ${action}: ${affected.length} class(es) withdrawn`,
      body: [
        `The Ustad was ${action}${payload.reason ? `: ${payload.reason}` : '.'}`,
        `${cancelled.length} upcoming class(es) were cancelled and ${closed.length} open room(s) were closed for review.`,
        'Contact each family below to arrange a replacement Ustad, a credit or a refund.',
        '',
        ...lines,
      ].join('\n'),
      bookingId: bookingIds.length === 1 ? bookingIds[0] : null,
      internal: true,
    });
    await this.bus.publish(tx, 'teacher.sessions_withdrawn', {
      teacherId: payload.teacherId,
      bookings: bookingIds.map((bookingId) => ({
        bookingId,
        studentId: affected.find((session) => session.bookingId === bookingId)?.studentId ?? '',
      })),
      cancelledCount: cancelled.length + closed.length,
      ticketId: ticket.id,
    });
  }
}
