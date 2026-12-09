import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { IdentityModule } from '../identity/index.js';
import { SettingsModule } from '../settings/index.js';
import { ChildrenController } from './api/children.controller.js';
import {
  GuardianLinkController,
  GuardianRequestsController,
  MyGuardianController,
} from './api/guardian-consent.controller.js';
import { ChildrenUseCases } from './application/children.use-cases.js';
import { GuardianConsentUseCases } from './application/guardian-consent.use-cases.js';
import { StudentRepository } from './infrastructure/student.repository.js';
import { StudentsFacade } from './students.facade.js';

@Module({
  imports: [AuditModule, IdentityModule, SettingsModule],
  controllers: [
    ChildrenController,
    MyGuardianController,
    GuardianRequestsController,
    GuardianLinkController,
  ],
  providers: [StudentRepository, StudentsFacade, ChildrenUseCases, GuardianConsentUseCases],
  exports: [StudentsFacade],
})
export class StudentsModule {}
