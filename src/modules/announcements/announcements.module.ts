import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { AdminAnnouncementsController } from './api/admin-announcements.controller.js';
import { AnnouncementsController } from './api/announcements.controller.js';
import { AnnouncementUseCases } from './application/announcement.use-cases.js';

/** Dashboard announcements by audience and language (PRD §16). */
@Module({
  imports: [AuditModule],
  controllers: [AnnouncementsController, AdminAnnouncementsController],
  providers: [AnnouncementUseCases],
})
export class AnnouncementsModule {}
