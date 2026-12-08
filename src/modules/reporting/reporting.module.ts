import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { IdentityModule } from '../identity/index.js';
import { AdminAuditLogsController } from './api/admin-audit-logs.controller.js';
import { AdminExportsController } from './api/admin-exports.controller.js';
import { AdminInsightsController } from './api/admin-insights.controller.js';
import { AdminReportsController } from './api/admin-reports.controller.js';
import { AdminTeacherQualityController } from './api/admin-teacher-quality.controller.js';
import { AuditLogQueries } from './application/audit-log.queries.js';
import { ExportsQueries } from './application/exports.queries.js';
import { InsightsQueries } from './application/insights.queries.js';
import { QualityScoreService } from './application/quality-score.service.js';
import { ReportsQueries } from './application/reports.queries.js';
import { TeacherQualityQueries } from './application/teacher-quality.queries.js';

/**
 * Admin reports and the audit trail (PRD §25, §28).
 *
 * Documented exception to module ownership: this module reads other modules'
 * tables directly (raw SQL for aggregates, Prisma for the audit log) because
 * reports join across bookings, sessions, the ledger and profiles. It never
 * writes, except its own teacher_quality_scores table: report queries run in
 * a READ ONLY transaction.
 */
@Module({
  imports: [IdentityModule, AuditModule],
  controllers: [
    AdminReportsController,
    AdminInsightsController,
    AdminExportsController,
    AdminAuditLogsController,
    AdminTeacherQualityController,
  ],
  providers: [
    ReportsQueries,
    InsightsQueries,
    ExportsQueries,
    QualityScoreService,
    AuditLogQueries,
    TeacherQualityQueries,
  ],
})
export class ReportingModule {}
