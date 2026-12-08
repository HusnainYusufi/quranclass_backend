-- Range checks for the review sub-ratings and the moderator evaluation.
-- The columns, the ComplaintOutcome type and teacher_quality_scores were
-- created by 20261208090000_notification_templates_push, whose diff picked
-- up these schema changes while both were in progress.
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_sub_ratings_range" CHECK (
  ("teaching_quality" IS NULL OR "teaching_quality" BETWEEN 1 AND 5)
  AND ("quran_knowledge" IS NULL OR "quran_knowledge" BETWEEN 1 AND 5)
  AND ("communication" IS NULL OR "communication" BETWEEN 1 AND 5)
  AND ("punctuality" IS NULL OR "punctuality" BETWEEN 1 AND 5)
  AND ("professionalism" IS NULL OR "professionalism" BETWEEN 1 AND 5)
);
ALTER TABLE "monitoring_logs" ADD CONSTRAINT "monitoring_logs_evaluation_range"
  CHECK ("evaluation_score" IS NULL OR "evaluation_score" BETWEEN 1 AND 5);
