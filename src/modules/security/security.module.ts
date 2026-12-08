import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { IdentityModule } from '../identity/index.js';
import { SettingsModule } from '../settings/index.js';
import { StorageModule } from '../storage/index.js';
import { AdminSecurityController } from './api/admin-security.controller.js';
import { KeycloakEventsJob } from './application/keycloak-events.job.js';
import { RetentionJob } from './application/retention.job.js';
import { SecurityAlertsJob } from './application/security-alerts.job.js';
import { SecurityEventQueries } from './application/security-events.queries.js';

/**
 * Security monitoring (PRD §28): staff alerts from security events, failed
 * sign-ins pulled from Keycloak, data retention, and the security log with
 * the audit-chain status. Events themselves are written through the global
 * SecurityEvents service (infrastructure/security).
 */
@Module({
  imports: [AuditModule, IdentityModule, SettingsModule, StorageModule],
  controllers: [AdminSecurityController],
  providers: [SecurityAlertsJob, KeycloakEventsJob, RetentionJob, SecurityEventQueries],
})
export class SecurityModule {}
