import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import { AuditLogQueries } from '../application/audit-log.queries.js';
import {
  auditLogPageSchema,
  type AuditLogQuery,
  auditLogQuerySchema,
  type AuditLogView,
} from '../reporting.contracts.js';

/** Audit trail search (PRD §28), newest first. */
@ApiTags('admin: audit')
@ApiBearerAuth()
@RequirePermissions(Permission.AuditRead)
@Controller('admin/audit-logs')
export class AdminAuditLogsController {
  constructor(private readonly auditLogs: AuditLogQueries) {}

  @Get()
  @ApiZodResponse(200, auditLogPageSchema)
  list(@Query({ schema: auditLogQuerySchema }) query: AuditLogQuery): Promise<Page<AuditLogView>> {
    return this.auditLogs.list(query);
  }
}
