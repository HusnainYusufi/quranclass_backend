-- Staff template overrides (versioned) and Web Push subscriptions (PRD §18, §19).
-- CreateEnum
CREATE TYPE "ComplaintOutcome" AS ENUM ('VERIFIED', 'NOT_VERIFIED');

-- AlterTable
ALTER TABLE "monitoring_logs" ADD COLUMN     "evaluation_score" SMALLINT;

-- AlterTable
ALTER TABLE "reviews" ADD COLUMN     "communication" SMALLINT,
ADD COLUMN     "professionalism" SMALLINT,
ADD COLUMN     "punctuality" SMALLINT,
ADD COLUMN     "quran_knowledge" SMALLINT,
ADD COLUMN     "teaching_quality" SMALLINT;

-- AlterTable
ALTER TABLE "tickets" ADD COLUMN     "complaint_outcome" "ComplaintOutcome",
ADD COLUMN     "complaint_outcome_at" TIMESTAMPTZ(3),
ADD COLUMN     "complaint_outcome_by_id" UUID,
ADD COLUMN     "complaint_outcome_note" TEXT;

-- CreateTable
CREATE TABLE "notification_template_overrides" (
    "id" UUID NOT NULL,
    "template_key" TEXT NOT NULL,
    "locale" "PreferredLanguage" NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT,
    "body" TEXT,
    "reset" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_template_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_subscriptions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "user_agent" TEXT,
    "expires_at" TIMESTAMPTZ(3),
    "failures" SMALLINT NOT NULL DEFAULT 0,
    "last_success_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teacher_quality_scores" (
    "teacher_id" UUID NOT NULL,
    "score" SMALLINT,
    "components" JSONB NOT NULL,
    "window_days" SMALLINT NOT NULL,
    "sample_size" INTEGER NOT NULL,
    "computed_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "teacher_quality_scores_pkey" PRIMARY KEY ("teacher_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "notification_template_overrides_template_key_locale_version_key" ON "notification_template_overrides"("template_key", "locale", "version");

-- CreateIndex
CREATE UNIQUE INDEX "push_subscriptions_endpoint_key" ON "push_subscriptions"("endpoint");

-- CreateIndex
CREATE INDEX "push_subscriptions_user_id_idx" ON "push_subscriptions"("user_id");

-- CreateIndex
CREATE INDEX "teacher_quality_scores_score_idx" ON "teacher_quality_scores"("score");

