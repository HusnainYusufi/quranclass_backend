import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { FinanceModule } from '../finance/index.js';
import { IdentityModule } from '../identity/index.js';
import { SettingsModule } from '../settings/index.js';
import { StudentsModule } from '../students/index.js';
import { SupportModule, TICKET_SESSION_ACCESS } from '../support/index.js';
import { TeachersModule } from '../teachers/index.js';
import { AdminClassesController } from './api/admin-classes.controller.js';
import { AdminMonitoringController } from './api/admin-monitoring.controller.js';
import { ClassesController } from './api/classes.controller.js';
import { LiveKitWebhookController } from './api/livekit-webhook.controller.js';
import { RescheduleRequestsController } from './api/reschedule-requests.controller.js';
import { AdminSessionsUseCases } from './application/admin-sessions.use-cases.js';
import { AssessmentStatusProjection } from './application/assessment-status.projection.js';
import { AttendanceJob } from './application/attendance.job.js';
import { AttendanceReconciler } from './application/attendance-reconciler.js';
import { ChatUseCases } from './application/chat.use-cases.js';
import { JoinUseCase } from './application/join.use-case.js';
import { LiveClassUseCases } from './application/live-class.use-cases.js';
import { LiveKitWebhookUseCase } from './application/livekit-webhook.use-case.js';
import { ModerationUseCases } from './application/moderation.use-cases.js';
import { ParticipantQueries } from './application/participant.queries.js';
import { QualityUseCases } from './application/quality.use-cases.js';
import { RescheduleUseCases } from './application/reschedule.use-cases.js';
import { SessionAccess } from './application/session-access.js';
import { TicketSessionAccess } from './application/ticket-session-access.js';
import { StaffNames } from './application/staff-names.js';
import { TeacherStatusHandler } from './application/teacher-status.handler.js';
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
    FinanceModule,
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
    AttendanceReconciler,
    LiveClassUseCases,
    ChatUseCases,
    QualityUseCases,
    RescheduleUseCases,
    ModerationUseCases,
    AdminSessionsUseCases,
    AssessmentStatusProjection,
    TeacherStatusHandler,
    // Looked up by support when a ticket names a class; see TICKET_SESSION_ACCESS.
    { provide: TICKET_SESSION_ACCESS, useClass: TicketSessionAccess },
  ],
  exports: [ClassesFacade],
})
export class ClassesModule {}
