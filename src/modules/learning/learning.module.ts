import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { ClassesModule } from '../classes/index.js';
import { IdentityModule } from '../identity/index.js';
import { SettingsModule } from '../settings/index.js';
import { StudentsModule } from '../students/index.js';
import { TeachersModule } from '../teachers/index.js';
import { AdminAssessmentsController } from './api/admin-assessments.controller.js';
import {
  AdminCertificatesController,
  CertificatesController,
} from './api/certificates.controller.js';
import { ClassLearningController } from './api/class-learning.controller.js';
import {
  AdminCurriculaController,
  CurriculaController,
  CurriculumReviewController,
} from './api/curricula.controller.js';
import {
  AdminHifzExamsController,
  AdminMushafController,
  HifzExamsController,
  RevisionController,
  StudentLmsController,
} from './api/lms.controller.js';
import { QuranController } from './api/quran.controller.js';
import {
  AssignmentsController,
  StudentLearningController,
} from './api/student-learning.controller.js';
import { LearningNames } from './application/learning-names.js';
import { AssessmentUseCases } from './application/assessment.use-cases.js';
import { AssignmentUseCases } from './application/assignment.use-cases.js';
import { CertificateUseCases } from './application/certificate.use-cases.js';
import { CurriculumUseCases } from './application/curriculum.use-cases.js';
import { HifzExamUseCases } from './application/hifz-exam.use-cases.js';
import { LearnerInsights } from './application/learner-insights.js';
import { LearningAccess } from './application/learning-access.js';
import { PlacementUseCases } from './application/placement.use-cases.js';
import { QuranReaderUseCases } from './application/quran-reader.use-cases.js';
import { RevisionUseCases } from './application/revision.use-cases.js';
import { StudentInsightsQueries } from './application/student-insights.queries.js';
import { ProgressQueries } from './application/progress.queries.js';
import { QuranService } from './application/quran.service.js';
import { LearningRepository } from './infrastructure/learning.repository.js';
import { LearningFacade } from './learning.facade.js';

@Module({
  imports: [
    TeachersModule,
    StudentsModule,
    ClassesModule,
    SettingsModule,
    AuditModule,
    IdentityModule,
  ],
  controllers: [
    QuranController,
    CurriculaController,
    AdminCurriculaController,
    CurriculumReviewController,
    ClassLearningController,
    StudentLearningController,
    AssignmentsController,
    CertificatesController,
    AdminCertificatesController,
    AdminAssessmentsController,
    StudentLmsController,
    RevisionController,
    HifzExamsController,
    AdminHifzExamsController,
    AdminMushafController,
  ],
  providers: [
    LearningRepository,
    LearningAccess,
    LearningNames,
    QuranService,
    CurriculumUseCases,
    AssignmentUseCases,
    AssessmentUseCases,
    ProgressQueries,
    CertificateUseCases,
    LearnerInsights,
    StudentInsightsQueries,
    RevisionUseCases,
    PlacementUseCases,
    HifzExamUseCases,
    QuranReaderUseCases,
    LearningFacade,
  ],
  exports: [LearningFacade],
})
export class LearningModule {}
