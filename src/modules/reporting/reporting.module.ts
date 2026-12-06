import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { AdminAuditLogsController } from './api/admin-audit-logs.controller.js';
import { AdminReportsController } from './api/admin-reports.controller.js';
import { AuditLogQueries } from './application/audit-log.queries.js';
import { ReportsQueries } from './application/reports.queries.js';

/**
 * Admin reports and the audit trail (PRD §25, §28).
 *
 * Documented exception to module ownership: this module reads other modules'
 * tables directly (raw SQL for aggregates, Prisma for the audit log) because
 * reports join across bookings, sessions, the ledger and profiles. It never
 * writes: report queries run in a READ ONLY transaction.
 */
@Module({
  imports: [IdentityModule],
  controllers: [AdminReportsController, AdminAuditLogsController],
  providers: [ReportsQueries, AuditLogQueries],
})
export class ReportingModule {}
