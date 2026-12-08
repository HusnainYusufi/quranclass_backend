-- Finance controls (builder C): ledger adjustments (maker-checker), class
-- credit, payment disputes, reconciliation accounts, verification SLA,
-- settlement cycles and the delivered share of refunds.

-- Enums
ALTER TYPE "JournalKind" ADD VALUE IF NOT EXISTS 'CREDIT_ISSUED';
ALTER TYPE "JournalKind" ADD VALUE IF NOT EXISTS 'CREDIT_APPLIED';
ALTER TYPE "LedgerAccount" ADD VALUE IF NOT EXISTS 'CUSTOMER_CREDIT';

CREATE TYPE "EarningKind" AS ENUM ('SESSION', 'ADJUSTMENT');
CREATE TYPE "AdjustmentKind" AS ENUM ('TEACHER_CLAWBACK', 'TEACHER_CREDIT', 'PAYER_CREDIT', 'CORRECTION');
CREATE TYPE "AdjustmentStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED');
CREATE TYPE "CreditEntryKind" AS ENUM ('CANCELLATION', 'SESSION_NOT_DELIVERED', 'LATE_VERIFICATION', 'PAID_AFTER_RELEASE', 'GOODWILL', 'APPLIED');
CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'RESOLVED');
CREATE TYPE "DisputeResolution" AS ENUM ('NO_ACTION', 'REFUND', 'CREDIT');

-- Invoices: class credit used and returned
ALTER TABLE "invoices"
  ADD COLUMN "credit_applied_minor" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "credit_returned_minor" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_credit" CHECK (
    "credit_applied_minor" BETWEEN 0 AND "total_minor"
    AND "credit_returned_minor" >= 0
    AND "refunded_minor" + "credit_returned_minor" <= "total_minor"
  );

-- Payments: receiving account and SLA escalation
ALTER TABLE "payments"
  ADD COLUMN "payment_account_id" UUID,
  ADD COLUMN "escalated_at" TIMESTAMPTZ(3);
ALTER TABLE "payments" ADD CONSTRAINT "payments_payment_account_id_fkey"
  FOREIGN KEY ("payment_account_id") REFERENCES "payment_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "payments_payment_account_id_idx" ON "payments"("payment_account_id");

-- Earnings: adjustment rows and dispute holds
ALTER TABLE "teacher_earnings"
  ADD COLUMN "kind" "EarningKind" NOT NULL DEFAULT 'SESSION',
  ADD COLUMN "adjustment_id" UUID,
  ADD COLUMN "held_by_dispute_id" UUID,
  ALTER COLUMN "session_id" DROP NOT NULL,
  ALTER COLUMN "booking_id" DROP NOT NULL;
CREATE UNIQUE INDEX "teacher_earnings_adjustment_id_key" ON "teacher_earnings"("adjustment_id");
CREATE INDEX "teacher_earnings_booking_id_idx" ON "teacher_earnings"("booking_id");
ALTER TABLE "teacher_earnings" DROP CONSTRAINT "teacher_earnings_money";
ALTER TABLE "teacher_earnings"
  ADD CONSTRAINT "teacher_earnings_money" CHECK (
    "net_minor" = "gross_minor" - "commission_minor"
    AND "commission_basis_points" BETWEEN 0 AND 10000
    AND (
      ("kind" = 'SESSION' AND "gross_minor" >= 0 AND "commission_minor" >= 0
        AND "session_id" IS NOT NULL AND "booking_id" IS NOT NULL AND "adjustment_id" IS NULL)
      OR
      ("kind" = 'ADJUSTMENT' AND "commission_minor" = 0 AND "net_minor" <> 0
        AND "adjustment_id" IS NOT NULL AND "session_id" IS NULL)
    )
  );

-- Payouts: settlement cycle and paying account
ALTER TABLE "payouts"
  ADD COLUMN "cycle_key" TEXT,
  ADD COLUMN "paid_from_account_id" UUID;
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_paid_from_account_id_fkey"
  FOREIGN KEY ("paid_from_account_id") REFERENCES "payment_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "payouts_cycle_key_status_idx" ON "payouts"("cycle_key", "status");

-- Refunds: paying account and delivered share
ALTER TABLE "refunds"
  ADD COLUMN "paid_from_account_id" UUID,
  ADD COLUMN "delivered_minor" INTEGER;
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_paid_from_account_id_fkey"
  FOREIGN KEY ("paid_from_account_id") REFERENCES "payment_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "refunds"
  ADD CONSTRAINT "refunds_delivered" CHECK ("delivered_minor" IS NULL OR ("delivered_minor" >= 0 AND "delivered_minor" <= "amount_minor"));

-- Ledger adjustments
CREATE TABLE "ledger_adjustments" (
    "id" UUID NOT NULL,
    "kind" "AdjustmentKind" NOT NULL,
    "status" "AdjustmentStatus" NOT NULL DEFAULT 'REQUESTED',
    "teacher_id" UUID,
    "payer_id" UUID,
    "amount_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "lines" JSONB,
    "reason" TEXT NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "decision_note" TEXT,
    "journal_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ledger_adjustments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ledger_adjustments_status_created_at_idx" ON "ledger_adjustments"("status", "created_at");
CREATE INDEX "ledger_adjustments_teacher_id_idx" ON "ledger_adjustments"("teacher_id");
CREATE INDEX "ledger_adjustments_payer_id_idx" ON "ledger_adjustments"("payer_id");
ALTER TABLE "ledger_adjustments"
  ADD CONSTRAINT "ledger_adjustments_amount" CHECK ("amount_minor" > 0),
  ADD CONSTRAINT "ledger_adjustments_target" CHECK (
    ("kind" IN ('TEACHER_CLAWBACK', 'TEACHER_CREDIT') AND "teacher_id" IS NOT NULL AND "payer_id" IS NULL AND "lines" IS NULL) OR
    ("kind" = 'PAYER_CREDIT' AND "payer_id" IS NOT NULL AND "teacher_id" IS NULL AND "lines" IS NULL) OR
    ("kind" = 'CORRECTION' AND "lines" IS NOT NULL AND "teacher_id" IS NULL AND "payer_id" IS NULL)
  ),
  -- Maker-checker: the approver is never the requester.
  ADD CONSTRAINT "ledger_adjustments_four_eyes" CHECK ("status" <> 'APPROVED' OR ("decided_by_id" IS NOT NULL AND "decided_by_id" <> "requested_by_id" AND "journal_id" IS NOT NULL));

-- Class credit (append-only)
CREATE TABLE "credit_entries" (
    "id" UUID NOT NULL,
    "payer_id" UUID NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "kind" "CreditEntryKind" NOT NULL,
    "reference_key" TEXT NOT NULL,
    "invoice_id" UUID,
    "session_id" UUID,
    "cancellation_request_id" UUID,
    "adjustment_id" UUID,
    "note" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_entries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "credit_entries_reference_key_key" ON "credit_entries"("reference_key");
CREATE INDEX "credit_entries_payer_id_created_at_idx" ON "credit_entries"("payer_id", "created_at");
CREATE INDEX "credit_entries_invoice_id_idx" ON "credit_entries"("invoice_id");
ALTER TABLE "credit_entries"
  ADD CONSTRAINT "credit_entries_sign" CHECK (("kind" = 'APPLIED' AND "amount_minor" < 0) OR ("kind" <> 'APPLIED' AND "amount_minor" > 0));
CREATE TRIGGER "credit_entries_append_only"
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "credit_entries"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_ledger_change"();

-- Payment disputes
CREATE TABLE "payment_disputes" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "payment_id" UUID,
    "status" "DisputeStatus" NOT NULL DEFAULT 'OPEN',
    "reason" TEXT NOT NULL,
    "previous_status" "InvoiceStatus" NOT NULL,
    "opened_by_id" UUID NOT NULL,
    "resolution" "DisputeResolution",
    "resolution_note" TEXT,
    "resolved_by_id" UUID,
    "resolved_at" TIMESTAMPTZ(3),
    "refund_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payment_disputes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "payment_disputes_status_created_at_idx" ON "payment_disputes"("status", "created_at");
CREATE INDEX "payment_disputes_invoice_id_idx" ON "payment_disputes"("invoice_id");
ALTER TABLE "payment_disputes" ADD CONSTRAINT "payment_disputes_invoice_id_fkey"
  FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- One open dispute per invoice.
CREATE UNIQUE INDEX "payment_disputes_one_open" ON "payment_disputes" ("invoice_id") WHERE "status" = 'OPEN';
ALTER TABLE "payment_disputes"
  ADD CONSTRAINT "payment_disputes_resolved" CHECK ("status" = 'OPEN' OR ("resolution" IS NOT NULL AND "resolved_at" IS NOT NULL AND "resolved_by_id" IS NOT NULL));
