-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE');

-- CreateEnum
CREATE TYPE "PreferredLanguage" AS ENUM ('en', 'ur');

-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('STUDENT', 'PARENT', 'USTAD_APPLICANT', 'CHILD', 'STAFF');

-- CreateEnum
CREATE TYPE "RoleKind" AS ENUM ('CUSTOMER', 'STAFF');

-- CreateEnum
CREATE TYPE "ConsentType" AS ENUM ('TERMS', 'PRIVACY', 'CLASS_MONITORING', 'GUARDIAN', 'TEACHER_AGREEMENT', 'CODE_OF_CONDUCT');

-- CreateEnum
CREATE TYPE "FilePurpose" AS ENUM ('AVATAR', 'TEACHER_DOCUMENT', 'PAYMENT_PROOF', 'TICKET_ATTACHMENT', 'CMS_MEDIA');

-- CreateEnum
CREATE TYPE "FileStatus" AS ENUM ('PENDING_UPLOAD', 'PENDING_SCAN', 'CLEAN', 'INFECTED', 'DELETED');

-- CreateEnum
CREATE TYPE "LearnerLevel" AS ENUM ('BEGINNER', 'ELEMENTARY', 'INTERMEDIATE', 'ADVANCED');

-- CreateEnum
CREATE TYPE "GenderPreference" AS ENUM ('MALE', 'FEMALE', 'ANY');

-- CreateEnum
CREATE TYPE "GuardianConsentStatus" AS ENUM ('NOT_REQUIRED', 'PENDING', 'GRANTED');

-- CreateEnum
CREATE TYPE "GuardianRelation" AS ENUM ('FATHER', 'MOTHER', 'SIBLING', 'GRANDPARENT', 'GUARDIAN', 'OTHER');

-- CreateEnum
CREATE TYPE "Specialization" AS ENUM ('QAIDA', 'NAZRA', 'TAJWEED', 'HIFZ', 'REVISION');

-- CreateEnum
CREATE TYPE "AgeGroup" AS ENUM ('CHILDREN', 'TEENS', 'ADULTS');

-- CreateEnum
CREATE TYPE "TeacherRank" AS ENUM ('NOT_QUALIFIED', 'CERTIFIED', 'ADVANCED', 'EXPERT');

-- CreateEnum
CREATE TYPE "TeacherStatus" AS ENUM ('APPLICANT', 'PENDING_AGREEMENT', 'ACTIVE', 'SUSPENDED', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'DOCUMENTS_REQUIRED', 'INTERVIEW_SCHEDULED', 'INTERVIEW_COMPLETED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "QualificationType" AS ENUM ('HAFIZ', 'QARI', 'ALIM', 'TAJWEED', 'IJAZAH', 'DEGREE', 'OTHER');

-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('PHOTO', 'CNIC_FRONT', 'CNIC_BACK', 'CERTIFICATE', 'INTRO_VIDEO', 'OTHER');

-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "VerificationType" AS ENUM ('IDENTITY', 'DOCUMENTS', 'QUALIFICATIONS', 'REFERENCES', 'SAFEGUARDING');

-- CreateEnum
CREATE TYPE "VerificationResult" AS ENUM ('PENDING', 'PASSED', 'FAILED');

-- CreateEnum
CREATE TYPE "InterviewMode" AS ENUM ('IN_PLATFORM', 'EXTERNAL_LINK', 'IN_PERSON');

-- CreateEnum
CREATE TYPE "InterviewStatus" AS ENUM ('SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "Recommendation" AS ENUM ('APPROVE', 'REJECT', 'REASSESS');

-- CreateEnum
CREATE TYPE "RankSource" AS ENUM ('INTERVIEW', 'QUALITY_REVIEW', 'ADMIN_OVERRIDE');

-- CreateEnum
CREATE TYPE "ProposalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "PayoutMethod" AS ENUM ('BANK_TRANSFER', 'JAZZCASH', 'EASYPAISA');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "keycloak_id" TEXT,
    "email" TEXT,
    "full_name" TEXT NOT NULL,
    "phone" TEXT,
    "phone_verified_at" TIMESTAMPTZ(3),
    "gender" "Gender",
    "date_of_birth" DATE,
    "country" CHAR(2),
    "city" TEXT,
    "preferred_language" "PreferredLanguage" NOT NULL DEFAULT 'en',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Karachi',
    "account_type" "AccountType",
    "onboarded_at" TIMESTAMPTZ(3),
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "kind" "RoleKind" NOT NULL,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "key" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" UUID NOT NULL,
    "permission_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_key")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "granted_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "phone_verifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "phone" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "phone_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_records" (
    "id" UUID NOT NULL,
    "subject_user_id" UUID NOT NULL,
    "granted_by_id" UUID NOT NULL,
    "type" "ConsentType" NOT NULL,
    "version" TEXT NOT NULL,
    "ip_address" INET,
    "user_agent" TEXT,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_events" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "type" TEXT NOT NULL,
    "metadata" JSONB,
    "ip_address" INET,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "feature_flags" (
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "feature_flags_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_id" UUID,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "metadata" JSONB,
    "ip_address" INET,
    "user_agent" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "actor_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "response_status" SMALLINT,
    "response_body" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("actor_id","key")
);

-- CreateTable
CREATE TABLE "webhook_receipts" (
    "provider" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_receipts_pkey" PRIMARY KEY ("provider","event_id")
);

-- CreateTable
CREATE TABLE "file_objects" (
    "id" UUID NOT NULL,
    "bucket" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "purpose" "FilePurpose" NOT NULL,
    "status" "FileStatus" NOT NULL DEFAULT 'PENDING_UPLOAD',
    "content_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "checksum_sha256" TEXT,
    "original_name" TEXT,
    "uploaded_by_id" UUID,
    "uploaded_at" TIMESTAMPTZ(3),
    "scanned_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "file_objects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "learning_objective" "Specialization" NOT NULL,
    "current_level" "LearnerLevel" NOT NULL,
    "gender_preference" "GenderPreference" NOT NULL DEFAULT 'ANY',
    "guardian_consent_status" "GuardianConsentStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "student_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guardian_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "full_name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "guardian_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guardian_students" (
    "guardian_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "relation" "GuardianRelation" NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guardian_students_pkey" PRIMARY KEY ("guardian_id","student_id")
);

-- CreateTable
CREATE TABLE "teacher_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "TeacherStatus" NOT NULL DEFAULT 'APPLICANT',
    "display_name" TEXT NOT NULL,
    "gender" "Gender" NOT NULL,
    "headline" TEXT,
    "bio" TEXT,
    "years_experience" SMALLINT NOT NULL DEFAULT 0,
    "languages" TEXT[],
    "specializations" "Specialization"[],
    "credentials" "QualificationType"[],
    "age_groups" "AgeGroup"[],
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Karachi',
    "photo_file_id" UUID,
    "intro_video_file_id" UUID,
    "rank" "TeacherRank",
    "hourly_rate_minor" INTEGER,
    "monthly_rate_minor" INTEGER,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "offers_trial" BOOLEAN NOT NULL DEFAULT true,
    "accepting_bookings" BOOLEAN NOT NULL DEFAULT true,
    "rating_sum" INTEGER NOT NULL DEFAULT 0,
    "rating_count" INTEGER NOT NULL DEFAULT 0,
    "completed_classes" INTEGER NOT NULL DEFAULT 0,
    "active_students" INTEGER NOT NULL DEFAULT 0,
    "status_reason" TEXT,
    "approved_at" TIMESTAMPTZ(3),
    "approved_by_id" UUID,
    "agreement_accepted_at" TIMESTAMPTZ(3),
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "teacher_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teacher_applications" (
    "id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "ApplicationStatus" NOT NULL DEFAULT 'DRAFT',
    "display_name" TEXT NOT NULL,
    "gender" "Gender" NOT NULL,
    "date_of_birth" DATE,
    "phone" TEXT,
    "city" TEXT,
    "country" CHAR(2),
    "cnic_ciphertext" TEXT,
    "cnic_last4" CHAR(4),
    "cnic_index" TEXT,
    "institute" TEXT,
    "years_experience" SMALLINT NOT NULL DEFAULT 0,
    "experience_summary" TEXT,
    "specializations" "Specialization"[],
    "languages" TEXT[],
    "age_groups" "AgeGroup"[],
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Karachi',
    "availability_note" TEXT,
    "expected_hourly_fee_minor" INTEGER,
    "expected_monthly_fee_minor" INTEGER,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "headline" TEXT,
    "bio" TEXT,
    "references" JSONB NOT NULL DEFAULT '[]',
    "agreement_version" TEXT,
    "submitted_at" TIMESTAMPTZ(3),
    "reviewer_id" UUID,
    "review_started_at" TIMESTAMPTZ(3),
    "documents_request_note" TEXT,
    "decision_reason" TEXT,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "teacher_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qualifications" (
    "id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "type" "QualificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "institution" TEXT,
    "year" SMALLINT,
    "document_id" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "verified_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "qualifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teacher_documents" (
    "id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "type" "DocumentType" NOT NULL,
    "file_id" UUID NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'PENDING',
    "review_note" TEXT,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teacher_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification_checks" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "type" "VerificationType" NOT NULL,
    "result" "VerificationResult" NOT NULL DEFAULT 'PENDING',
    "notes" TEXT,
    "checked_by_id" UUID,
    "checked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "verification_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interviews" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "interviewer_id" UUID NOT NULL,
    "scheduled_at" TIMESTAMPTZ(3) NOT NULL,
    "duration_minutes" SMALLINT NOT NULL DEFAULT 45,
    "mode" "InterviewMode" NOT NULL,
    "meeting_url" TEXT,
    "status" "InterviewStatus" NOT NULL DEFAULT 'SCHEDULED',
    "cancel_reason" TEXT,
    "invitation_sent_at" TIMESTAMPTZ(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "interviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interview_assessments" (
    "id" UUID NOT NULL,
    "interview_id" UUID NOT NULL,
    "recitation" SMALLINT NOT NULL,
    "tajweed" SMALLINT NOT NULL,
    "teaching" SMALLINT NOT NULL,
    "communication" SMALLINT NOT NULL,
    "experience" SMALLINT NOT NULL,
    "professionalism" SMALLINT NOT NULL,
    "technical" SMALLINT NOT NULL,
    "scoring" JSONB NOT NULL,
    "score_hundredths" INTEGER NOT NULL,
    "rank" "TeacherRank" NOT NULL,
    "safeguarding_passed" BOOLEAN NOT NULL,
    "critical_failure" BOOLEAN NOT NULL DEFAULT false,
    "critical_failure_note" TEXT,
    "recommendation" "Recommendation" NOT NULL,
    "notes" TEXT,
    "assessed_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interview_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teacher_ranks" (
    "id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "rank" "TeacherRank" NOT NULL,
    "score_hundredths" INTEGER,
    "source" "RankSource" NOT NULL,
    "reason" TEXT,
    "assigned_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teacher_ranks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_proposals" (
    "id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "hourly_rate_minor" INTEGER,
    "monthly_rate_minor" INTEGER,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "note" TEXT,
    "status" "ProposalStatus" NOT NULL DEFAULT 'PENDING',
    "decision_note" TEXT,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rate_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payout_accounts" (
    "id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "method" "PayoutMethod" NOT NULL,
    "account_title" TEXT NOT NULL,
    "account_number_ciphertext" TEXT NOT NULL,
    "account_last4" VARCHAR(4) NOT NULL,
    "bank_name" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payout_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_keycloak_id_key" ON "users"("keycloak_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "roles_key_key" ON "roles"("key");

-- CreateIndex
CREATE INDEX "user_roles_role_id_idx" ON "user_roles"("role_id");

-- CreateIndex
CREATE INDEX "phone_verifications_user_id_created_at_idx" ON "phone_verifications"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "consent_records_subject_user_id_type_idx" ON "consent_records"("subject_user_id", "type");

-- CreateIndex
CREATE INDEX "security_events_user_id_created_at_idx" ON "security_events"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "security_events_type_created_at_idx" ON "security_events"("type", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_idx" ON "audit_logs"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_created_at_idx" ON "audit_logs"("actor_id", "created_at");

-- CreateIndex
CREATE INDEX "idempotency_keys_expires_at_idx" ON "idempotency_keys"("expires_at");

-- CreateIndex
CREATE INDEX "file_objects_checksum_sha256_idx" ON "file_objects"("checksum_sha256");

-- CreateIndex
CREATE INDEX "file_objects_uploaded_by_id_created_at_idx" ON "file_objects"("uploaded_by_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "file_objects_bucket_key_key" ON "file_objects"("bucket", "key");

-- CreateIndex
CREATE UNIQUE INDEX "student_profiles_user_id_key" ON "student_profiles"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "guardian_profiles_user_id_key" ON "guardian_profiles"("user_id");

-- CreateIndex
CREATE INDEX "guardian_profiles_email_idx" ON "guardian_profiles"("email");

-- CreateIndex
CREATE INDEX "guardian_students_student_id_idx" ON "guardian_students"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "teacher_profiles_user_id_key" ON "teacher_profiles"("user_id");

-- CreateIndex
CREATE INDEX "teacher_profiles_status_gender_idx" ON "teacher_profiles"("status", "gender");

-- CreateIndex
CREATE INDEX "teacher_applications_status_submitted_at_idx" ON "teacher_applications"("status", "submitted_at");

-- CreateIndex
CREATE INDEX "teacher_applications_teacher_id_idx" ON "teacher_applications"("teacher_id");

-- CreateIndex
CREATE INDEX "teacher_applications_cnic_index_idx" ON "teacher_applications"("cnic_index");

-- CreateIndex
CREATE UNIQUE INDEX "qualifications_document_id_key" ON "qualifications"("document_id");

-- CreateIndex
CREATE INDEX "qualifications_teacher_id_idx" ON "qualifications"("teacher_id");

-- CreateIndex
CREATE UNIQUE INDEX "teacher_documents_file_id_key" ON "teacher_documents"("file_id");

-- CreateIndex
CREATE INDEX "teacher_documents_teacher_id_type_idx" ON "teacher_documents"("teacher_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "verification_checks_application_id_type_key" ON "verification_checks"("application_id", "type");

-- CreateIndex
CREATE INDEX "interviews_application_id_idx" ON "interviews"("application_id");

-- CreateIndex
CREATE INDEX "interviews_interviewer_id_scheduled_at_idx" ON "interviews"("interviewer_id", "scheduled_at");

-- CreateIndex
CREATE UNIQUE INDEX "interview_assessments_interview_id_key" ON "interview_assessments"("interview_id");

-- CreateIndex
CREATE INDEX "teacher_ranks_teacher_id_created_at_idx" ON "teacher_ranks"("teacher_id", "created_at");

-- CreateIndex
CREATE INDEX "rate_proposals_teacher_id_created_at_idx" ON "rate_proposals"("teacher_id", "created_at");

-- CreateIndex
CREATE INDEX "payout_accounts_teacher_id_idx" ON "payout_accounts"("teacher_id");

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_key_fkey" FOREIGN KEY ("permission_key") REFERENCES "permissions"("key") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "phone_verifications" ADD CONSTRAINT "phone_verifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_subject_user_id_fkey" FOREIGN KEY ("subject_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_profiles" ADD CONSTRAINT "student_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_profiles" ADD CONSTRAINT "guardian_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_students" ADD CONSTRAINT "guardian_students_guardian_id_fkey" FOREIGN KEY ("guardian_id") REFERENCES "guardian_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_students" ADD CONSTRAINT "guardian_students_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_profiles" ADD CONSTRAINT "teacher_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_applications" ADD CONSTRAINT "teacher_applications_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_applications" ADD CONSTRAINT "teacher_applications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qualifications" ADD CONSTRAINT "qualifications_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qualifications" ADD CONSTRAINT "qualifications_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "teacher_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_documents" ADD CONSTRAINT "teacher_documents_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_documents" ADD CONSTRAINT "teacher_documents_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "file_objects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_checks" ADD CONSTRAINT "verification_checks_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "teacher_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "teacher_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_assessments" ADD CONSTRAINT "interview_assessments_interview_id_fkey" FOREIGN KEY ("interview_id") REFERENCES "interviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_ranks" ADD CONSTRAINT "teacher_ranks_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rate_proposals" ADD CONSTRAINT "rate_proposals_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payout_accounts" ADD CONSTRAINT "payout_accounts_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ─────────────────────────────────────────────────────────────────────────────
-- Rules Prisma cannot express. See docs/ARCHITECTURE.md, section 7.
-- ─────────────────────────────────────────────────────────────────────────────

-- identity
ALTER TABLE "users"
  ADD CONSTRAINT "users_email_lowercase" CHECK ("email" = lower("email")),
  ADD CONSTRAINT "users_phone_e164" CHECK ("phone" ~ '^\+[1-9][0-9]{6,14}$'),
  ADD CONSTRAINT "users_country_iso" CHECK ("country" ~ '^[A-Z]{2}$');

ALTER TABLE "phone_verifications"
  ADD CONSTRAINT "phone_verifications_attempts" CHECK ("attempts" >= 0);

-- students
ALTER TABLE "guardian_profiles"
  ADD CONSTRAINT "guardian_profiles_email_lowercase" CHECK ("email" = lower("email"));

CREATE UNIQUE INDEX "guardian_students_one_primary"
  ON "guardian_students" ("student_id") WHERE "is_primary";

-- teachers
ALTER TABLE "teacher_profiles"
  ADD CONSTRAINT "teacher_profiles_rank_qualified" CHECK ("rank" IS DISTINCT FROM 'NOT_QUALIFIED'),
  ADD CONSTRAINT "teacher_profiles_approved_has_rank" CHECK (
    "status" IN ('APPLICANT', 'DEACTIVATED') OR ("rank" IS NOT NULL AND "approved_at" IS NOT NULL)
  ),
  ADD CONSTRAINT "teacher_profiles_active_published" CHECK (
    "status" <> 'ACTIVE' OR ("agreement_accepted_at" IS NOT NULL AND "published_at" IS NOT NULL)
  ),
  ADD CONSTRAINT "teacher_profiles_rates" CHECK (
    coalesce("hourly_rate_minor", 0) >= 0 AND coalesce("monthly_rate_minor", 0) >= 0
  ),
  ADD CONSTRAINT "teacher_profiles_counters" CHECK (
    "years_experience" BETWEEN 0 AND 80 AND "rating_sum" >= 0 AND "rating_count" >= 0
    AND "rating_sum" <= "rating_count" * 5 AND "completed_classes" >= 0 AND "active_students" >= 0
  );

-- One open application per teacher.
CREATE UNIQUE INDEX "teacher_applications_one_open"
  ON "teacher_applications" ("teacher_id") WHERE "status" NOT IN ('APPROVED', 'REJECTED');

ALTER TABLE "teacher_applications"
  ADD CONSTRAINT "teacher_applications_fees" CHECK (
    coalesce("expected_hourly_fee_minor", 0) >= 0 AND coalesce("expected_monthly_fee_minor", 0) >= 0
  ),
  ADD CONSTRAINT "teacher_applications_years" CHECK ("years_experience" BETWEEN 0 AND 80),
  ADD CONSTRAINT "teacher_applications_references_array" CHECK (jsonb_typeof("references") = 'array');

ALTER TABLE "qualifications"
  ADD CONSTRAINT "qualifications_year" CHECK ("year" IS NULL OR "year" BETWEEN 1900 AND 2200);

-- One scheduled interview per application at a time.
CREATE UNIQUE INDEX "interviews_one_scheduled"
  ON "interviews" ("application_id") WHERE "status" = 'SCHEDULED';

ALTER TABLE "interviews"
  ADD CONSTRAINT "interviews_duration" CHECK ("duration_minutes" BETWEEN 10 AND 240);

ALTER TABLE "interview_assessments"
  ADD CONSTRAINT "interview_assessments_scores" CHECK (
    "recitation" BETWEEN 0 AND 100 AND "tajweed" BETWEEN 0 AND 100
    AND "teaching" BETWEEN 0 AND 100 AND "communication" BETWEEN 0 AND 100
    AND "experience" BETWEEN 0 AND 100 AND "professionalism" BETWEEN 0 AND 100
    AND "technical" BETWEEN 0 AND 100 AND "score_hundredths" BETWEEN 0 AND 10000
  );

CREATE UNIQUE INDEX "rate_proposals_one_pending"
  ON "rate_proposals" ("teacher_id") WHERE "status" = 'PENDING';

ALTER TABLE "rate_proposals"
  ADD CONSTRAINT "rate_proposals_has_rate" CHECK (
    "hourly_rate_minor" IS NOT NULL OR "monthly_rate_minor" IS NOT NULL
  ),
  ADD CONSTRAINT "rate_proposals_rates" CHECK (
    coalesce("hourly_rate_minor", 0) >= 0 AND coalesce("monthly_rate_minor", 0) >= 0
  );

CREATE UNIQUE INDEX "payout_accounts_one_default"
  ON "payout_accounts" ("teacher_id") WHERE "is_default";

-- storage
ALTER TABLE "file_objects"
  ADD CONSTRAINT "file_objects_size" CHECK ("size_bytes" > 0),
  ADD CONSTRAINT "file_objects_checksum" CHECK ("checksum_sha256" ~ '^[0-9a-f]{64}$');

-- platform: audit rows are append-only (PRD §28).
CREATE FUNCTION "reject_audit_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only' USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER "audit_logs_append_only"
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "audit_logs"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_audit_change"();
