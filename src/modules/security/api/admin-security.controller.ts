import { Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Permission, RequirePermissions } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import type { Page } from '../../../common/http/pagination.js';
import { SecurityEventQueries } from '../application/security-events.queries.js';
import {
  type AuditIntegrity,
  auditIntegritySchema,
  securityEventPageSchema,
  type SecurityEventQuery,
  securityEventQuerySchema,
  type SecurityEventView,
  type SecuritySummary,
  securitySummarySchema,
} from '../security.contracts.js';

/** Security monitoring for staff with audit.read (PRD §28), newest first. */
@ApiTags('admin: security')
@ApiBearerAuth()
@RequirePermissions(Permission.AuditRead)
@Controller('admin/security')
export class AdminSecurityController {
  constructor(private readonly queries: SecurityEventQueries) {}

  @Get('events')
  @ApiZodResponse(200, securityEventPageSchema)
  events(
    @Query({ schema: securityEventQuerySchema }) query: SecurityEventQuery,
  ): Promise<Page<SecurityEventView>> {
    return this.queries.list(query);
  }

  /** Event counts for the last 24 hours. */
  @Get('summary')
  @ApiZodResponse(200, securitySummarySchema)
  summary(): Promise<SecuritySummary> {
    return this.queries.summary();
  }

  /** The last audit hash-chain check. */
  @Get('audit-integrity')
  @ApiZodResponse(200, auditIntegritySchema)
  integrity(): Promise<AuditIntegrity> {
    return this.queries.integrity();
  }

  /** Walks the whole audit chain now. Heavy: limited to a few calls a minute. */
  @Post('audit-integrity/verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @ApiZodResponse(200, auditIntegritySchema)
  verify(): Promise<AuditIntegrity> {
    return this.queries.verifyNow();
  }
}
