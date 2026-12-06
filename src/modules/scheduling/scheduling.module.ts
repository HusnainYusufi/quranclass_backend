import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { ClassesModule } from '../classes/index.js';
import { SettingsModule } from '../settings/index.js';
import { TeachersModule } from '../teachers/index.js';
import { AdminHolidaysController } from './api/admin-holidays.controller.js';
import { OwnAvailabilityController } from './api/own-availability.controller.js';
import {
  PublicHolidaysController,
  TeacherAvailabilityController,
} from './api/teacher-availability.controller.js';
import { AvailabilityUseCases } from './application/availability.use-cases.js';
import { Calendar } from './application/calendar.js';
import { FreeSlotsQueryService } from './application/free-slots.query.js';
import { HolidaysUseCases } from './application/holidays.use-cases.js';
import { SchedulingRepository } from './infrastructure/scheduling.repository.js';
import { SchedulingFacade } from './scheduling.facade.js';

@Module({
  imports: [TeachersModule, ClassesModule, AuditModule, SettingsModule],
  controllers: [
    OwnAvailabilityController,
    TeacherAvailabilityController,
    PublicHolidaysController,
    AdminHolidaysController,
  ],
  providers: [
    SchedulingRepository,
    Calendar,
    AvailabilityUseCases,
    HolidaysUseCases,
    FreeSlotsQueryService,
    SchedulingFacade,
  ],
  exports: [SchedulingFacade],
})
export class SchedulingModule {}
