import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { CatalogModule } from '../catalog/index.js';
import { CmsModule } from '../cms/index.js';
import { CLASS_SCHEDULE_GUARD, ClassesModule } from '../classes/index.js';
import { FinanceModule } from '../finance/index.js';
import { IdentityModule } from '../identity/index.js';
import { SupportModule, TICKET_BOOKING_ACCESS } from '../support/index.js';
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
import { AdminAgreementsController } from './api/admin-agreements.controller.js';
import { BookingScheduleController } from './api/booking-schedule.controller.js';
import { BookingsController } from './api/bookings.controller.js';
import { TeacherLearnersController } from './api/teacher-learners.controller.js';
import { AgreementPreviewUseCases } from './application/agreement-preview.use-cases.js';
import { AgreementTermsService } from './application/agreement-terms.service.js';
import { AgreementUseCases } from './application/agreement.use-cases.js';
import { BookingEventHandlers } from './application/booking-events.handlers.js';
import { BookingTeacherStatusHandler } from './application/teacher-status.handler.js';
import { BookingJobs } from './application/booking.jobs.js';
import { AgreementsRegisterQueries } from './application/agreements-register.queries.js';
import { BookingQueries } from './application/booking.queries.js';
import { BookingAccountStatusHandler } from './application/account-status.handler.js';
import { CancellationUseCases } from './application/cancellation.use-cases.js';
import { BookingClassScheduleGuard } from './application/class-schedule-guard.js';
import { BookingLifecycle } from './application/lifecycle.service.js';
import { BookingParties } from './application/parties.js';
import { TicketBookingAccess } from './application/ticket-booking-access.js';
import { PricingService } from './application/pricing.service.js';
import { TeacherLearnersQueries } from './application/teacher-learners.queries.js';
import { RenewalService } from './application/renewal.service.js';
import { BookingReservations } from './application/reservations.service.js';
import { RequestUseCases } from './application/request.use-cases.js';
import { ScheduleChangeUseCases } from './application/schedule-change.use-cases.js';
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
    CmsModule,
    ClassesModule,
    FinanceModule,
    LearningModule,
    SupportModule,
  ],
  // Order matters: literal paths under /bookings must register before /bookings/:id.
  controllers: [
    BookingRequestsController,
    BookingCancellationsController,
    BookingScheduleController,
    BookingsController,
    TeacherLearnersController,
    AdminBookingsController,
    AdminCancellationsController,
    AdminAgreementsController,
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
    AgreementsRegisterQueries,
    BookingAccountStatusHandler,
    RenewalService,
    BookingJobs,
    BookingEventHandlers,
    BookingTeacherStatusHandler,
    BookingFacade,
    TeacherLearnersQueries,
    AgreementTermsService,
    BookingReservations,
    ScheduleChangeUseCases,
    AgreementPreviewUseCases,
    // Looked up by classes when a class is moved; see CLASS_SCHEDULE_GUARD.
    { provide: CLASS_SCHEDULE_GUARD, useClass: BookingClassScheduleGuard },
    // Looked up by support when a ticket names a booking; see TICKET_BOOKING_ACCESS.
    { provide: TICKET_BOOKING_ACCESS, useClass: TicketBookingAccess },
  ],
  exports: [BookingFacade],
})
export class BookingModule {}
