import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { isIP } from 'node:net';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';

/**
 * Security event types (PRD §28: monitoring of suspicious activity). Stored in
 * `security_events`; the alert job (modules/security) raises staff alerts
 * when rules match, and staff browse them under Admin → Audit → Security.
 */
export const SecurityEventType = {
  /** A wrong phone code. metadata: attemptsLeft. */
  OtpFailed: 'otp.failed',
  /** Too many wrong codes for one phone code. */
  OtpLocked: 'otp.locked',
  /** The daily phone-code limit was reached. */
  OtpDailyLimit: 'otp.daily_limit',
  /** A staff action refused because the login had no second factor. */
  MfaRefused: 'mfa.refused',
  /** A 403 for a missing role or permission. metadata: code, route. */
  AccessDenied: 'access.denied',
  /** An Ustad application used a CNIC already on another application. */
  CnicDuplicate: 'cnic.duplicate',
  /** A failed Keycloak login (pulled from Keycloak's event store). */
  LoginFailed: 'login.failed',
  /** Keycloak temporarily locked an account after repeated failures. */
  LoginLocked: 'login.locked',
  /** A webhook arrived with a bad signature. metadata: source. */
  WebhookSignatureInvalid: 'webhook.signature_invalid',
  /** The malware scanner found a threat in an upload. metadata: fileId, signature. */
  FileInfected: 'file.infected',
  /** An upload could not be scanned (scanner down, too large). */
  FileScanFailed: 'file.scan_failed',
  /** The audit hash chain was verified. metadata: rows, ok, headHash. */
  AuditChainVerified: 'audit.chain_verified',
  /** The audit hash chain did not verify. metadata: firstBadSeq, reason. */
  AuditChainBroken: 'audit.chain_broken',
  /** An alert rule matched and staff were notified. metadata: rule, count. */
  AlertRaised: 'alert.raised',
  /** The retention job removed or scrubbed data. metadata: per-policy counts. */
  RetentionApplied: 'retention.applied',
} as const;

export type SecurityEventType = (typeof SecurityEventType)[keyof typeof SecurityEventType];

export const SECURITY_EVENT_TYPES: readonly SecurityEventType[] = Object.values(SecurityEventType);

export interface SecurityEventInput {
  readonly type: SecurityEventType;
  /** The account concerned, when known. */
  readonly userId?: string | null;
  readonly ipAddress?: string | null;
  readonly metadata?: Prisma.InputJsonObject;
}

/**
 * Writes security events. Recording never breaks the request that triggered
 * it: failures are logged and swallowed, except inside a caller's
 * transaction, where the caller decides.
 */
@Injectable()
export class SecurityEvents {
  private readonly logger = new Logger(SecurityEvents.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Best effort, outside any transaction. */
  async record(event: SecurityEventInput): Promise<void> {
    try {
      await this.prisma.securityEvent.create({ data: toRow(event) });
    } catch (error) {
      this.logger.error({ err: error, type: event.type }, 'Could not record a security event');
    }
  }

  /** Inside the caller's transaction: commits or rolls back with it. */
  async recordIn(tx: Tx, event: SecurityEventInput): Promise<void> {
    await tx.securityEvent.create({ data: toRow(event) });
  }
}

function toRow(event: SecurityEventInput): Prisma.SecurityEventUncheckedCreateInput {
  const ip = event.ipAddress?.replace(/^::ffff:/, '') ?? null;
  return {
    type: event.type,
    userId: event.userId ?? null,
    ipAddress: ip && isIP(ip) ? ip : null,
    ...(event.metadata ? { metadata: event.metadata } : {}),
  };
}

/** Global so guards and use cases anywhere can record events. */
@Global()
@Module({ providers: [SecurityEvents], exports: [SecurityEvents] })
export class SecurityEventsModule {}
