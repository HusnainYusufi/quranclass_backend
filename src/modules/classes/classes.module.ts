import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { IdentityModule } from '../identity/index.js';
import { SettingsModule } from '../settings/index.js';
import { StudentsModule } from '../students/index.js';
import { SupportModule } from '../support/index.js';
import { TeachersModule } from '../teachers/index.js';
import { AdminClassesController } from './api/admin-classes.controller.js';
import { AdminMonitoringController } from './api/admin-monitoring.controller.js';
import { ClassesController } from './api/classes.controller.js';
import { LiveKitWebhookController } from './api/livekit-webhook.controller.js';
import { RescheduleRequestsController } from './api/reschedule-requests.controller.js';
import { AdminSessionsUseCases } from './application/admin-sessions.use-cases.js';
import { AssessmentStatusProjection } from './application/assessment-status.projection.js';
import { AttendanceJob } from './application/attendance.job.js';
import { JoinUseCase } from './application/join.use-case.js';
import { LiveKitWebhookUseCase } from './application/livekit-webhook.use-case.js';
import { ModerationUseCases } from './application/moderation.use-cases.js';
import { ParticipantQueries } from './application/participant.queries.js';
import { QualityUseCases } from './application/quality.use-cases.js';
import { RescheduleUseCases } from './application/reschedule.use-cases.js';
import { SessionAccess } from './application/session-access.js';
import { StaffNames } from './application/staff-names.js';
import { ClassesFacade } from './classes.facade.js';
import { SessionRepository } from './infrastructure/session.repository.js';

@Module({
  imports: [
    TeachersModule,
    StudentsModule,
    IdentityModule,
    SettingsModule,
    AuditModule,
    SupportModule,
  ],
  controllers: [
    ClassesController,
    RescheduleRequestsController,
    LiveKitWebhookController,
    AdminClassesController,
    AdminMonitoringController,
  ],
  providers: [
    ClassesFacade,
    SessionRepository,
    SessionAccess,
    StaffNames,
    ParticipantQueries,
    JoinUseCase,
    LiveKitWebhookUseCase,
    AttendanceJob,
    QualityUseCases,
    RescheduleUseCases,
    ModerationUseCases,
    AdminSessionsUseCases,
    AssessmentStatusProjection,
  ],
  exports: [ClassesFacade],
})
export class ClassesModule {}
