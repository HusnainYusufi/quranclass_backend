-- Accounts: guardian confirmation for self-registered minors, account status
-- reasons, profile photos and archived child profiles (PRD §5, §28).

-- AlterEnum
ALTER TYPE "GuardianConsentStatus" ADD VALUE 'DECLINED';

-- CreateEnum
CREATE TYPE "GuardianConsentRequestStatus" AS ENUM ('PENDING', 'CONFIRMED', 'DECLINED', 'SUPERSEDED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "status_reason" TEXT,
ADD COLUMN     "status_changed_at" TIMESTAMPTZ(3),
ADD COLUMN     "avatar_file_id" UUID;

-- AlterTable
ALTER TABLE "student_profiles" ADD COLUMN     "archived_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "guardian_consent_requests" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "guardian_id" UUID NOT NULL,
    "status" "GuardianConsentRequestStatus" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "sent_count" SMALLINT NOT NULL DEFAULT 0,
    "last_sent_at" TIMESTAMPTZ(3),
    "decided_at" TIMESTAMPTZ(3),
    "decided_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "guardian_consent_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guardian_consent_requests_student_id_created_at_idx" ON "guardian_consent_requests"("student_id", "created_at");

-- CreateIndex
CREATE INDEX "guardian_consent_requests_guardian_id_idx" ON "guardian_consent_requests"("guardian_id");

-- One open request per learner (not expressible in the Prisma schema).
CREATE UNIQUE INDEX "guardian_consent_requests_one_pending_key" ON "guardian_consent_requests"("student_id") WHERE "status" = 'PENDING';

-- AddForeignKey
ALTER TABLE "guardian_consent_requests" ADD CONSTRAINT "guardian_consent_requests_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_consent_requests" ADD CONSTRAINT "guardian_consent_requests_guardian_id_fkey" FOREIGN KEY ("guardian_id") REFERENCES "guardian_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: minors who signed up before this change waited without any
-- request. Give each an already-expired request, so the portal offers to send
-- the guardian a link instead of sending one unannounced.
INSERT INTO "guardian_consent_requests" ("id", "student_id", "guardian_id", "status", "expires_at", "updated_at")
SELECT uuidv7(), sp."id", gs."guardian_id", 'PENDING', now(), now()
FROM "student_profiles" sp
JOIN "guardian_students" gs ON gs."student_id" = sp."id" AND gs."is_primary"
WHERE sp."guardian_consent_status" = 'PENDING';
