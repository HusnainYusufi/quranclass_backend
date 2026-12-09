import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { IdentityModule } from '../identity/index.js';
import { SettingsModule } from '../settings/index.js';
import { StorageModule } from '../storage/index.js';
import { AdminChangeRequestsController } from './api/admin-change-requests.controller.js';
import { AdminInterviewScoringController } from './api/admin-interview-scoring.controller.js';
import { AdminInterviewsController } from './api/admin-interviews.controller.js';
import { AdminRateProposalsController } from './api/admin-rate-proposals.controller.js';
import { AdminTeacherApplicationsController } from './api/admin-teacher-applications.controller.js';
import { AdminTeacherDirectoryController } from './api/admin-teacher-directory.controller.js';
import { AdminTeacherLifecycleController } from './api/admin-teacher-lifecycle.controller.js';
import { AdminTeachersController } from './api/admin-teachers.controller.js';
import { InterviewsController } from './api/interviews.controller.js';
import { OwnChangeRequestsController } from './api/own-change-requests.controller.js';
import { OwnPayoutAccountsController } from './api/own-payout-accounts.controller.js';
import { OwnRateProposalsController } from './api/own-rate-proposals.controller.js';
import { OwnTeacherProfileController } from './api/own-teacher-profile.controller.js';
import { TeacherApplicationsController } from './api/teacher-applications.controller.js';
import { TeacherCatalogController } from './api/teacher-catalog.controller.js';
import { AdminQueries } from './application/admin.queries.js';
import { ApplicantUseCases } from './application/applicant.use-cases.js';
import { ApprovalUseCases } from './application/approval.use-cases.js';
import { CatalogQueries } from './application/catalog.queries.js';
import { ChangeRequestUseCases } from './application/change-requests.use-cases.js';
import { InterviewRoomUseCases } from './application/interview-room.use-cases.js';
import { LifecycleUseCases } from './application/lifecycle.use-cases.js';
import { PayoutAccountUseCases } from './application/payout-accounts.use-cases.js';
import { RateProposalUseCases } from './application/rate-proposal.use-cases.js';
import { ReviewUseCases } from './application/review.use-cases.js';
import { ApplicationRepository } from './infrastructure/application.repository.js';
import { RateProposalRepository } from './infrastructure/rate-proposal.repository.js';
import { TeacherRepository } from './infrastructure/teacher.repository.js';
import { TeachersFacade } from './teachers.facade.js';

@Module({
  imports: [AuditModule, IdentityModule, SettingsModule, StorageModule],
  controllers: [
    TeacherCatalogController,
    TeacherApplicationsController,
    OwnTeacherProfileController,
    OwnRateProposalsController,
    OwnPayoutAccountsController,
    AdminTeacherApplicationsController,
    AdminInterviewsController,
    AdminInterviewScoringController,
    AdminTeachersController,
    AdminTeacherDirectoryController,
    AdminRateProposalsController,
    AdminTeacherLifecycleController,
    AdminChangeRequestsController,
    OwnChangeRequestsController,
    InterviewsController,
  ],
  providers: [
    ApplicationRepository,
    TeacherRepository,
    RateProposalRepository,
    PayoutAccountUseCases,
    CatalogQueries,
    ApplicantUseCases,
    ReviewUseCases,
    ApprovalUseCases,
    RateProposalUseCases,
    AdminQueries,
    LifecycleUseCases,
    ChangeRequestUseCases,
    InterviewRoomUseCases,
    TeachersFacade,
  ],
  exports: [TeachersFacade],
})
export class TeachersModule {}
