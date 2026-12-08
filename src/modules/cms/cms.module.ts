import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { StorageModule } from '../storage/index.js';
import { AdminCmsController } from './api/admin-cms.controller.js';
import { CmsController } from './api/cms.controller.js';
import { CmsAdminUseCases } from './application/cms-admin.use-cases.js';
import { CmsQueries } from './application/cms.queries.js';
import { FaqSeeder } from './application/faq-seeder.js';
import { CmsFacade } from './cms.facade.js';

/** Website content: pages, blog, FAQs and testimonials in English and Urdu (PRD §4). */
@Module({
  imports: [AuditModule, StorageModule],
  controllers: [CmsController, AdminCmsController],
  providers: [CmsQueries, CmsAdminUseCases, FaqSeeder, CmsFacade],
  exports: [CmsFacade],
})
export class CmsModule {}
