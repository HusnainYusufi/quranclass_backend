-- CreateEnum
CREATE TYPE "SessionAssessmentStatus" AS ENUM ('NONE', 'DRAFT', 'SUBMITTED', 'REVIEWED');

-- AlterTable
ALTER TABLE "class_sessions" ADD COLUMN     "assessment_status" "SessionAssessmentStatus" NOT NULL DEFAULT 'NONE';

-- Backfill the read model from existing assessments (learning owns them;
-- from now on the assessment.status_changed event keeps it current).
UPDATE "class_sessions" AS s
SET "assessment_status" = CASE
    WHEN a."status" = 'SUBMITTED' AND a."supervisor_notes" IS NOT NULL THEN 'REVIEWED'::"SessionAssessmentStatus"
    WHEN a."status" = 'SUBMITTED' THEN 'SUBMITTED'::"SessionAssessmentStatus"
    ELSE 'DRAFT'::"SessionAssessmentStatus"
  END
FROM "assessments" AS a
WHERE a."session_id" = s."id";
