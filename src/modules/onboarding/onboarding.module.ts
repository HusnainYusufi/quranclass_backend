import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { IdentityModule } from '../identity/index.js';
import { SettingsModule } from '../settings/index.js';
import { StudentsModule } from '../students/index.js';
import { OnboardingController } from './api/onboarding.controller.js';
import { OnboardUseCase } from './application/onboard.use-case.js';

/** Registration flow across identity and students. Owns no tables. */
@Module({
  imports: [AuditModule, IdentityModule, SettingsModule, StudentsModule],
  controllers: [OnboardingController],
  providers: [OnboardUseCase],
})
export class OnboardingModule {}
