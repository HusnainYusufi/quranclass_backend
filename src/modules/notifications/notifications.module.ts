import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { ClassesModule } from '../classes/index.js';
import { IdentityModule } from '../identity/index.js';
import { SettingsModule } from '../settings/index.js';
import { StudentsModule } from '../students/index.js';
import { StorageModule } from '../storage/index.js';
import { SupportModule } from '../support/index.js';
import { TeachersModule } from '../teachers/index.js';
import {
  NotificationPreferencesController,
  NotificationsController,
} from './api/notifications.controller.js';
import {
  AdminIntegrationsController,
  AdminNotificationsController,
} from './api/admin-notifications.controller.js';
import { PushController } from './api/push.controller.js';
import { SmsStatusWebhookController } from './api/sms-status-webhook.controller.js';
import { AdminNotificationsUseCases } from './application/admin-notifications.use-cases.js';
import { IntegrationsUseCases } from './application/integrations.use-cases.js';
import { PushUseCases } from './application/push.use-cases.js';
import { TemplateOverridesService } from './application/template-overrides.service.js';
import { PushSender } from './infrastructure/push-sender.js';
import { WhatsAppSender } from './infrastructure/whatsapp-sender.js';
import { AccountNotifications } from './application/account-notifications.js';
import { DeliveryJob } from './application/delivery.job.js';
import { EventNotifications } from './application/event-notifications.js';
import { InboxUseCases } from './application/inbox.use-cases.js';
import { NotificationWriter } from './application/notification-writer.js';
import { Recipients } from './application/recipients.js';
import { RemindersJob } from './application/reminders.job.js';
import { TeacherLifecycleNotifications } from './application/teacher-lifecycle-notifications.js';
import { SmsStatusUseCase } from './application/sms-status.use-case.js';
import { NotificationsFacade } from './notifications.facade.js';

@Module({
  imports: [
    IdentityModule,
    StudentsModule,
    TeachersModule,
    SettingsModule,
    ClassesModule,
    SupportModule,
    AuditModule,
    StorageModule,
  ],
  controllers: [
    NotificationsController,
    NotificationPreferencesController,
    SmsStatusWebhookController,
    PushController,
    AdminNotificationsController,
    AdminIntegrationsController,
  ],
  providers: [
    NotificationWriter,
    Recipients,
    EventNotifications,
    TeacherLifecycleNotifications,
    AccountNotifications,
    DeliveryJob,
    RemindersJob,
    SmsStatusUseCase,
    InboxUseCases,
    NotificationsFacade,
    TemplateOverridesService,
    PushSender,
    WhatsAppSender,
    PushUseCases,
    AdminNotificationsUseCases,
    IntegrationsUseCases,
  ],
  exports: [NotificationsFacade],
})
export class NotificationsModule {}
