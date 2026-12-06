import { Module } from '@nestjs/common';
import { ClassesModule } from '../classes/index.js';
import { IdentityModule } from '../identity/index.js';
import { SettingsModule } from '../settings/index.js';
import { StudentsModule } from '../students/index.js';
import { SupportModule } from '../support/index.js';
import { TeachersModule } from '../teachers/index.js';
import {
  NotificationPreferencesController,
  NotificationsController,
} from './api/notifications.controller.js';
import { DeliveryJob } from './application/delivery.job.js';
import { EventNotifications } from './application/event-notifications.js';
import { InboxUseCases } from './application/inbox.use-cases.js';
import { NotificationWriter } from './application/notification-writer.js';
import { Recipients } from './application/recipients.js';
import { RemindersJob } from './application/reminders.job.js';
import { NotificationsFacade } from './notifications.facade.js';

@Module({
  imports: [
    IdentityModule,
    StudentsModule,
    TeachersModule,
    SettingsModule,
    ClassesModule,
    SupportModule,
  ],
  controllers: [NotificationsController, NotificationPreferencesController],
  providers: [
    NotificationWriter,
    Recipients,
    EventNotifications,
    DeliveryJob,
    RemindersJob,
    InboxUseCases,
    NotificationsFacade,
  ],
  exports: [NotificationsFacade],
})
export class NotificationsModule {}
