import { z } from 'zod';
import { pageQuerySchema, pageSchema } from '../../common/http/pagination.js';
import { SECURITY_EVENT_TYPES } from '../../infrastructure/security/security-events.js';

export const securityEventQuerySchema = pageQuerySchema.extend({
  type: z.enum(SECURITY_EVENT_TYPES as [string, ...string[]]).optional(),
  userId: z.uuid().optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
});
export type SecurityEventQuery = z.infer<typeof securityEventQuerySchema>;

export const securityEventViewSchema = z.object({
  id: z.uuid(),
  type: z.string(),
  userId: z.uuid().nullable(),
  /** Null when no account is linked or the account has no name. */
  userName: z.string().nullable(),
  userEmail: z.string().nullable(),
  ipAddress: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.iso.datetime(),
});
export type SecurityEventView = z.infer<typeof securityEventViewSchema>;
export const securityEventPageSchema = pageSchema(securityEventViewSchema);

/** Counts of the last 24 hours, per event type, for the overview strip. */
export const securitySummarySchema = z.object({
  since: z.iso.datetime(),
  counts: z.record(z.string(), z.int()),
  alerts: z.int(),
});
export type SecuritySummary = z.infer<typeof securitySummarySchema>;

export const auditIntegritySchema = z.object({
  /** Null until the first check has run. */
  lastCheck: z
    .object({
      ok: z.boolean(),
      checkedAt: z.iso.datetime(),
      rows: z.int(),
      headHash: z.string(),
      firstBadSeq: z.int().nullable(),
      reason: z
        .enum([
          'prev-hash-mismatch',
          'audit-row-missing',
          'row-altered',
          'chain-truncated',
          'unlinked-rows',
        ])
        .nullable(),
      unlinkedRows: z.int(),
    })
    .nullable(),
});
export type AuditIntegrity = z.infer<typeof auditIntegritySchema>;
