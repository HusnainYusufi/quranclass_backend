import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { BookingModule } from '../booking/index.js';
import { ClassesModule } from '../classes/index.js';
import { IdentityModule } from '../identity/index.js';
import { SettingsModule } from '../settings/index.js';
import { StudentsModule } from '../students/index.js';
import { TeachersModule } from '../teachers/index.js';
import { AdminReviewsController } from './api/admin-reviews.controller.js';
import { ReviewsController } from './api/reviews.controller.js';
import { ReviewsUseCases } from './application/reviews.use-cases.js';

/** Reviews and ratings of Ustads (PRD §21, P1, behind the `reviews` flag). */
@Module({
  imports: [
    BookingModule,
    TeachersModule,
    ClassesModule,
    IdentityModule,
    SettingsModule,
    AuditModule,
    StudentsModule,
  ],
  controllers: [ReviewsController, AdminReviewsController],
  providers: [ReviewsUseCases],
})
export class ReviewsModule {}
