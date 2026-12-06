import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { CatalogModule } from '../catalog/index.js';
import { ClassesModule } from '../classes/index.js';
import { FinanceModule } from '../finance/index.js';
import { IdentityModule } from '../identity/index.js';
import { LearningModule } from '../learning/index.js';
import { SchedulingModule } from '../scheduling/index.js';
import { SettingsModule } from '../settings/index.js';
import { StudentsModule } from '../students/index.js';
import { TeachersModule } from '../teachers/index.js';
import {
  AdminBookingsController,
  AdminCancellationsController,
} from './api/admin-bookings.controller.js';
import {
  BookingCancellationsController,
  BookingRequestsController,
} from './api/booking-requests.controller.js';
import { BookingsController } from './api/bookings.controller.js';
import { TeacherLearnersController } from './api/teacher-learners.controller.js';
import { AgreementUseCases } from './application/agreement.use-cases.js';
import { BookingEventHandlers } from './application/booking-events.handlers.js';
import { BookingJobs } from './application/booking.jobs.js';
import { BookingQueries } from './application/booking.queries.js';
import { CancellationUseCases } from './application/cancellation.use-cases.js';
import { BookingLifecycle } from './application/lifecycle.service.js';
import { BookingParties } from './application/parties.js';
import { PricingService } from './application/pricing.service.js';
import { TeacherLearnersQueries } from './application/teacher-learners.queries.js';
import { RenewalService } from './application/renewal.service.js';
import { RequestUseCases } from './application/request.use-cases.js';
import { BookingViews } from './application/views.js';
import { BookingFacade } from './booking.facade.js';
import { BookingRepository } from './infrastructure/booking.repository.js';

@Module({
  imports: [
    TeachersModule,
    StudentsModule,
    IdentityModule,
    SettingsModule,
    AuditModule,
    SchedulingModule,
    CatalogModule,
    ClassesModule,
    FinanceModule,
    LearningModule,
  ],
  // Order matters: literal paths under /bookings must register before /bookings/:id.
  controllers: [
    BookingRequestsController,
    BookingCancellationsController,
    BookingsController,
    TeacherLearnersController,
    AdminBookingsController,
    AdminCancellationsController,
  ],
  providers: [
    BookingRepository,
    BookingParties,
    BookingViews,
    PricingService,
    BookingLifecycle,
    RequestUseCases,
    AgreementUseCases,
    CancellationUseCases,
    BookingQueries,
    RenewalService,
    BookingJobs,
    BookingEventHandlers,
    BookingFacade,
    TeacherLearnersQueries,
  ],
  exports: [BookingFacade],
})
export class BookingModule {}
