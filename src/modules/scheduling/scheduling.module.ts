import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { ClassesModule } from '../classes/index.js';
import { IdentityModule } from '../identity/index.js';
import { SettingsModule } from '../settings/index.js';
import { StudentsModule } from '../students/index.js';
import { TeachersModule } from '../teachers/index.js';
import { AdminHolidaysController } from './api/admin-holidays.controller.js';
import { LearnerTimeOffController } from './api/learner-time-off.controller.js';
import { OwnAvailabilityController } from './api/own-availability.controller.js';
import {
  PublicHolidaysController,
  TeacherAvailabilityController,
} from './api/teacher-availability.controller.js';
import { AvailabilityUseCases } from './application/availability.use-cases.js';
import { Calendar } from './application/calendar.js';
import { ConflictFinder } from './application/conflicts.js';
import { FreeSlotsQueryService } from './application/free-slots.query.js';
import { HolidaysUseCases } from './application/holidays.use-cases.js';
import { LearnerTimeOffUseCases } from './application/learner-time-off.use-cases.js';
import { SchedulingRepository } from './infrastructure/scheduling.repository.js';
import { SchedulingFacade } from './scheduling.facade.js';

@Module({
  imports: [
    TeachersModule,
    ClassesModule,
    AuditModule,
    SettingsModule,
    StudentsModule,
    IdentityModule,
  ],
  controllers: [
    OwnAvailabilityController,
    TeacherAvailabilityController,
    PublicHolidaysController,
    AdminHolidaysController,
    LearnerTimeOffController,
  ],
  providers: [
    SchedulingRepository,
    Calendar,
    AvailabilityUseCases,
    HolidaysUseCases,
    LearnerTimeOffUseCases,
    ConflictFinder,
    FreeSlotsQueryService,
    SchedulingFacade,
  ],
  exports: [SchedulingFacade],
})
export class SchedulingModule {}
