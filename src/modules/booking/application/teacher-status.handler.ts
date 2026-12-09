import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { EventPayload } from '../../../common/events/event-types.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import type { Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';

/** Reason the requester sees; deliberately says nothing about why. */
export const TEACHER_UNAVAILABLE_DECLINE =
  'This Ustad is no longer available. Please choose another Ustad.';

/**
 * Booking requests waiting for a suspended or deactivated Ustad are declined
 * at once, so families are not left waiting (PRD §20, no silent termination).
 * New requests are already refused: only ACTIVE Ustads are bookable.
 */
@Injectable()
export class BookingTeacherStatusHandler implements OnModuleInit {
  constructor(
    private readonly bus: EventBus,
    private readonly audit: AuditFacade,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('teacher.status_changed', 'booking.teacher-status-changed', (payload, tx) =>
      this.onStatusChanged(payload, tx),
    );
  }

  async onStatusChanged(payload: EventPayload<'teacher.status_changed'>, tx: Tx): Promise<void> {
    if (payload.to !== 'SUSPENDED' && payload.to !== 'DEACTIVATED') {
      return;
    }
    const declined = await tx.bookingRequest.updateManyAndReturn({
      where: { teacherId: payload.teacherId, status: 'PENDING' },
      data: {
        status: 'DECLINED',
        declineReason: TEACHER_UNAVAILABLE_DECLINE,
        respondedAt: new Date(),
      },
    });
    for (const request of declined) {
      await this.audit.record(
        {
          actorId: payload.actorId,
          action: 'booking_request.declined',
          entityType: 'booking_request',
          entityId: request.id,
          metadata: { reason: 'teacher-unavailable', teacherStatus: payload.to },
        },
        tx,
      );
      await this.bus.publish(tx, 'booking_request.declined', {
        requestId: request.id,
        requestedById: request.requestedById,
        teacherId: request.teacherId,
        reason: TEACHER_UNAVAILABLE_DECLINE,
      });
    }
  }
}
