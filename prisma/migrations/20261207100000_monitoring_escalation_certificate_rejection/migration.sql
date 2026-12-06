-- AlterTable
ALTER TABLE "certificates" ADD COLUMN     "rejection_reason" TEXT;

-- AlterTable
ALTER TABLE "monitoring_logs" ADD COLUMN     "escalated_at" TIMESTAMPTZ(3),
ADD COLUMN     "escalation_ticket_id" UUID;

-- Backfill: rejection reasons were kept only in certificates.details.
UPDATE "certificates"
SET "rejection_reason" = "details" ->> 'rejectionReason'
WHERE "status" = 'REJECTED'
  AND "rejection_reason" IS NULL
  AND jsonb_typeof("details" -> 'rejectionReason') = 'string';

-- Backfill: escalations were recorded only in the audit trail.
UPDATE "monitoring_logs" AS m
SET "escalated_at" = e."created_at",
    "escalation_ticket_id" = e."ticket_id"
FROM (
  SELECT DISTINCT ON ("metadata" ->> 'monitoringLogId')
    ("metadata" ->> 'monitoringLogId')::uuid AS "log_id",
    ("metadata" ->> 'ticketId')::uuid AS "ticket_id",
    "created_at"
  FROM "audit_logs"
  WHERE "action" = 'class.escalated'
    AND "metadata" ->> 'monitoringLogId' ~ '^[0-9a-fA-F-]{36}$'
    AND "metadata" ->> 'ticketId' ~ '^[0-9a-fA-F-]{36}$'
  ORDER BY "metadata" ->> 'monitoringLogId', "created_at"
) AS e
WHERE m."id" = e."log_id" AND m."escalated_at" IS NULL;

