import { Injectable, type OnModuleInit } from '@nestjs/common';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { statusesBefore } from '../domain/assessment-status.js';

/**
 * Keeps class_sessions.assessment_status in step with learning's assessments,
 * so class lists can show it without classes depending on learning. The
 * handler name is stable: do not rename.
 */
@Injectable()
export class AssessmentStatusProjection implements OnModuleInit {
  constructor(private readonly bus: EventBus) {}

  onModuleInit(): void {
    this.bus.subscribe(
      'assessment.status_changed',
      'classes.assessment-status',
      async (payload, tx) => {
        await tx.classSession.updateMany({
          where: {
            id: payload.sessionId,
            assessmentStatus: { in: statusesBefore(payload.status) },
          },
          data: { assessmentStatus: payload.status },
        });
      },
    );
  }
}
