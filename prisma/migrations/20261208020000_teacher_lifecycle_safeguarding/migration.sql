-- Builder B: Ustad lifecycle and safeguarding (PRD §6, §17, §20, §28).

-- In-person interviews need a place.
ALTER TABLE "interviews" ADD COLUMN "location" TEXT;

-- Approved Ustads ask to change profile, qualification, media or identity data; staff approve.
CREATE TYPE "ChangeRequestKind" AS ENUM ('PROFILE_DETAILS', 'QUALIFICATION', 'PHOTO', 'INTRO_VIDEO', 'IDENTITY_DOCUMENTS');

CREATE TABLE "teacher_change_requests" (
    "id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "kind" "ChangeRequestKind" NOT NULL,
    "payload" JSONB NOT NULL,
    "file_ids" UUID[],
    "note" TEXT,
    "status" "ProposalStatus" NOT NULL DEFAULT 'PENDING',
    "decision_note" TEXT,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "teacher_change_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "teacher_change_requests_status_created_at_idx" ON "teacher_change_requests"("status", "created_at");
CREATE INDEX "teacher_change_requests_teacher_id_created_at_idx" ON "teacher_change_requests"("teacher_id", "created_at");

ALTER TABLE "teacher_change_requests" ADD CONSTRAINT "teacher_change_requests_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One pending request per kind, except qualifications (several may be added at once).
CREATE UNIQUE INDEX "teacher_change_requests_one_pending_per_kind"
    ON "teacher_change_requests"("teacher_id", "kind")
    WHERE "status" = 'PENDING' AND "kind" <> 'QUALIFICATION';
