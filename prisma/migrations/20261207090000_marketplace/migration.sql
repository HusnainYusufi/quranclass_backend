-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('AWAITING_PAYMENT', 'CONFIRMED', 'PAST_DUE', 'COMPLETED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "PeriodStatus" AS ENUM ('PENDING_PAYMENT', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AgreementParty" AS ENUM ('PAYER', 'USTAD');

-- CreateEnum
CREATE TYPE "CancellationReason" AS ENUM ('SCHEDULE_CONFLICT', 'TEACHER_ISSUE', 'STUDENT_ISSUE', 'FINANCIAL', 'QUALITY', 'TECHNICAL', 'SAFEGUARDING', 'OTHER');

-- CreateEnum
CREATE TYPE "CancellationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "BookingType" AS ENUM ('HOURLY', 'MONTHLY', 'TRIAL', 'CUSTOM', 'REVISION');

-- CreateEnum
CREATE TYPE "SessionKind" AS ENUM ('REGULAR', 'TRIAL', 'REPLACEMENT', 'REVISION');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('TENTATIVE', 'SCHEDULED', 'WAITING_FOR_USTAD', 'WAITING_FOR_STUDENT', 'IN_PROGRESS', 'COMPLETED', 'STUDENT_NO_SHOW', 'USTAD_NO_SHOW', 'BOTH_ABSENT', 'INTERRUPTED', 'RESCHEDULED', 'CANCELLED', 'UNDER_REVIEW');

-- CreateEnum
CREATE TYPE "ParticipantRole" AS ENUM ('USTAD', 'STUDENT', 'GUARDIAN', 'OBSERVER');

-- CreateEnum
CREATE TYPE "ConnectionType" AS ENUM ('JOINED', 'LEFT');

-- CreateEnum
CREATE TYPE "RescheduleStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ContentStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('BANK_TRANSFER', 'JAZZCASH', 'EASYPAISA', 'RAAST', 'OTHER');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('UNPAID', 'PENDING_VERIFICATION', 'PAID', 'OVERDUE', 'PARTIALLY_REFUNDED', 'REFUNDED', 'DISPUTED', 'VOID');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING_VERIFICATION', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "JournalKind" AS ENUM ('PAYMENT_RECEIVED', 'SESSION_EARNED', 'REFUND_PAID', 'PAYOUT_PAID', 'EARNING_REVERSED', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "LedgerAccount" AS ENUM ('PLATFORM_CASH', 'DEFERRED_REVENUE', 'TEACHER_PAYABLE', 'PLATFORM_REVENUE', 'REFUNDS_PAYABLE');

-- CreateEnum
CREATE TYPE "CommissionScope" AS ENUM ('TEACHER_PACKAGE', 'TEACHER', 'RANK', 'PACKAGE');

-- CreateEnum
CREATE TYPE "EarningStatus" AS ENUM ('PENDING', 'AVAILABLE', 'IN_PAYOUT', 'PAID', 'ON_HOLD', 'REVERSED');

-- CreateEnum
CREATE TYPE "PayoutStatus" AS ENUM ('REQUESTED', 'APPROVED', 'PAID', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CouponKind" AS ENUM ('PERCENT', 'FIXED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('PENDING', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RevelationPlace" AS ENUM ('MECCAN', 'MEDINAN');

-- CreateEnum
CREATE TYPE "CurriculumStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "LessonType" AS ENUM ('SABAQ', 'SABQI', 'MANZIL', 'QAIDA_LESSON', 'NAZRA', 'TAJWEED', 'REVISION');

-- CreateEnum
CREATE TYPE "AssignmentStatus" AS ENUM ('ASSIGNED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AssessmentStatus" AS ENUM ('DRAFT', 'SUBMITTED');

-- CreateEnum
CREATE TYPE "AssessmentResult" AS ENUM ('PASSED', 'REPEAT_PARTIAL', 'REPEAT_COMPLETE', 'ADDITIONAL_ASSESSMENT');

-- CreateEnum
CREATE TYPE "MistakeKind" AS ENUM ('RECITATION', 'TAJWEED', 'HESITATION', 'PROMPT');

-- CreateEnum
CREATE TYPE "ProgressKind" AS ENUM ('MEMORIZATION', 'REVISION', 'NAZRA');

-- CreateEnum
CREATE TYPE "CertificateKind" AS ENUM ('QAIDA_COMPLETION', 'NAZRA_COMPLETION', 'TAJWEED_COMPLETION', 'HIFZ_JUZ', 'HIFZ_COMPLETE', 'COURSE_COMPLETION');

-- CreateEnum
CREATE TYPE "CertificateStatus" AS ENUM ('PENDING_APPROVAL', 'ISSUED', 'REJECTED', 'REVOKED');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('IN_APP', 'EMAIL', 'SMS', 'PUSH', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('QUEUED', 'SENT', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('PUBLISHED', 'HIDDEN');

-- CreateEnum
CREATE TYPE "ExceptionKind" AS ENUM ('LEAVE', 'BREAK', 'BLOCKED');

-- CreateEnum
CREATE TYPE "TicketCategory" AS ENUM ('PAYMENT', 'BOOKING', 'TEACHER_COMPLAINT', 'STUDENT_COMPLAINT', 'TECHNICAL', 'VERIFICATION', 'REFUND', 'CHILD_SAFETY', 'GENERAL');

-- CreateEnum
CREATE TYPE "TicketPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "TicketStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'WAITING_ON_REQUESTER', 'RESOLVED', 'CLOSED');

-- CreateTable
CREATE TABLE "booking_requests" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "type" "BookingType" NOT NULL,
    "specialization" "Specialization" NOT NULL,
    "level" "LearnerLevel" NOT NULL,
    "duration_minutes" SMALLINT NOT NULL,
    "weekly_slots" JSONB NOT NULL,
    "session_starts" TIMESTAMPTZ(3)[],
    "timezone" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "subtotal_minor" INTEGER NOT NULL,
    "discount_minor" INTEGER NOT NULL DEFAULT 0,
    "total_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "pricing" JSONB NOT NULL,
    "coupon_code" TEXT,
    "message" TEXT,
    "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
    "decline_reason" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "responded_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "booking_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "payer_id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "type" "BookingType" NOT NULL,
    "specialization" "Specialization" NOT NULL,
    "level" "LearnerLevel" NOT NULL,
    "duration_minutes" SMALLINT NOT NULL,
    "sessions_per_week" SMALLINT NOT NULL,
    "weekly_slots" JSONB NOT NULL,
    "timezone" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'AWAITING_PAYMENT',
    "hold_expires_at" TIMESTAMPTZ(3),
    "confirmed_at" TIMESTAMPTZ(3),
    "auto_renew" BOOLEAN NOT NULL DEFAULT false,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_periods" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "sequence" SMALLINT NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "session_count" SMALLINT NOT NULL,
    "price_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "status" "PeriodStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "booking_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agreements" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "template_version" TEXT NOT NULL,
    "terms" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agreements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agreement_acceptances" (
    "id" UUID NOT NULL,
    "agreement_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "party" "AgreementParty" NOT NULL,
    "version" TEXT NOT NULL,
    "ip_address" INET,
    "user_agent" TEXT,
    "accepted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agreement_acceptances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cancellation_requests" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "reason_category" "CancellationReason" NOT NULL,
    "details" TEXT NOT NULL,
    "status" "CancellationStatus" NOT NULL DEFAULT 'PENDING',
    "outcome" JSONB,
    "refund_minor" INTEGER,
    "decision_note" TEXT,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cancellation_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "packages" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_ur" TEXT,
    "description" TEXT,
    "description_ur" TEXT,
    "type" "BookingType" NOT NULL,
    "sessions_per_week" SMALLINT NOT NULL,
    "duration_minutes" SMALLINT NOT NULL,
    "session_count" SMALLINT NOT NULL DEFAULT 1,
    "fixed_price_minor" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "packages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_sessions" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "period_id" UUID,
    "teacher_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "kind" "SessionKind" NOT NULL DEFAULT 'REGULAR',
    "status" "SessionStatus" NOT NULL DEFAULT 'TENTATIVE',
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "duration_minutes" SMALLINT NOT NULL,
    "replaces_session_id" UUID,
    "hold_expires_at" TIMESTAMPTZ(3),
    "teacher_joined_at" TIMESTAMPTZ(3),
    "student_joined_at" TIMESTAMPTZ(3),
    "teacher_late_seconds" INTEGER,
    "student_late_seconds" INTEGER,
    "overlap_seconds" INTEGER,
    "interruptions" SMALLINT NOT NULL DEFAULT 0,
    "started_at" TIMESTAMPTZ(3),
    "ended_at" TIMESTAMPTZ(3),
    "end_reason" TEXT,
    "finalized_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by_id" UUID,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "class_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connection_events" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "ParticipantRole" NOT NULL,
    "type" "ConnectionType" NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "provider_event_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "connection_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "monitoring_logs" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "moderator_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "notes" TEXT,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(3),
    "terminated" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "monitoring_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reschedule_requests" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "proposed_starts_at" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT,
    "status" "RescheduleStatus" NOT NULL DEFAULT 'PENDING',
    "responded_by_id" UUID,
    "responded_at" TIMESTAMPTZ(3),
    "new_session_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reschedule_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quality_samples" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "sampled_at" TIMESTAMPTZ(3) NOT NULL,
    "rtt_ms" INTEGER,
    "jitter_ms" INTEGER,
    "packet_loss_bp" INTEGER,
    "audio_bitrate_kbps" INTEGER,
    "video_bitrate_kbps" INTEGER,
    "quality" TEXT,
    "audio_only" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quality_samples_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cms_pages" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "locale" "PreferredLanguage" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "seo_title" TEXT,
    "seo_description" TEXT,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "published_at" TIMESTAMPTZ(3),
    "updated_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cms_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blog_posts" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "locale" "PreferredLanguage" NOT NULL,
    "title" TEXT NOT NULL,
    "excerpt" TEXT,
    "body" TEXT NOT NULL,
    "cover_file_id" UUID,
    "author_name" TEXT NOT NULL,
    "tags" TEXT[],
    "seo_title" TEXT,
    "seo_description" TEXT,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "published_at" TIMESTAMPTZ(3),
    "updated_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "blog_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "faqs" (
    "id" UUID NOT NULL,
    "locale" "PreferredLanguage" NOT NULL,
    "category" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "faqs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "testimonials" (
    "id" UUID NOT NULL,
    "locale" "PreferredLanguage" NOT NULL,
    "author_name" TEXT NOT NULL,
    "author_role" TEXT,
    "quote" TEXT NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "testimonials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_accounts" (
    "id" UUID NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "title" TEXT NOT NULL,
    "account_name" TEXT NOT NULL,
    "account_number" TEXT NOT NULL,
    "iban" TEXT,
    "bank_name" TEXT,
    "instructions" TEXT,
    "instructions_ur" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payment_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "payer_id" UUID NOT NULL,
    "booking_id" UUID,
    "period_id" UUID,
    "teacher_id" UUID,
    "description" TEXT NOT NULL,
    "subtotal_minor" INTEGER NOT NULL,
    "discount_minor" INTEGER NOT NULL DEFAULT 0,
    "total_minor" INTEGER NOT NULL,
    "refunded_minor" INTEGER NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "coupon_id" UUID,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'UNPAID',
    "due_at" TIMESTAMPTZ(3) NOT NULL,
    "paid_at" TIMESTAMPTZ(3),
    "voided_at" TIMESTAMPTZ(3),
    "void_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "payer_id" UUID NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "transaction_ref" TEXT NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "paid_at" TIMESTAMPTZ(3) NOT NULL,
    "proof_file_id" UUID NOT NULL,
    "duplicate_proof_of" UUID[],
    "payer_note" TEXT,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "received_amount_minor" INTEGER,
    "statement_ref" TEXT,
    "rejection_reason" TEXT,
    "verified_by_id" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_journals" (
    "id" UUID NOT NULL,
    "kind" "JournalKind" NOT NULL,
    "reference_type" TEXT NOT NULL,
    "reference_id" UUID NOT NULL,
    "memo" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_journals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_entries" (
    "id" UUID NOT NULL,
    "journal_id" UUID NOT NULL,
    "account" "LedgerAccount" NOT NULL,
    "teacher_id" UUID,
    "amount_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_rules" (
    "id" UUID NOT NULL,
    "scope" "CommissionScope" NOT NULL,
    "teacher_id" UUID,
    "package_id" UUID,
    "rank" "TeacherRank",
    "basis_points" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "commission_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teacher_earnings" (
    "id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "gross_minor" INTEGER NOT NULL,
    "commission_basis_points" INTEGER NOT NULL,
    "commission_minor" INTEGER NOT NULL,
    "net_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "status" "EarningStatus" NOT NULL DEFAULT 'PENDING',
    "available_at" TIMESTAMPTZ(3) NOT NULL,
    "payout_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "teacher_earnings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payouts" (
    "id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "payout_account_id" UUID NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "status" "PayoutStatus" NOT NULL DEFAULT 'REQUESTED',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "paid_by_id" UUID,
    "paid_at" TIMESTAMPTZ(3),
    "reference" TEXT,
    "proof_file_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupons" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "kind" "CouponKind" NOT NULL,
    "percent_basis_points" INTEGER,
    "amount_minor" INTEGER,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "booking_types" "BookingType"[],
    "max_redemptions" INTEGER,
    "per_user_limit" SMALLINT NOT NULL DEFAULT 1,
    "redeemed_count" INTEGER NOT NULL DEFAULT 0,
    "valid_from" TIMESTAMPTZ(3),
    "valid_until" TIMESTAMPTZ(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "coupons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon_redemptions" (
    "id" UUID NOT NULL,
    "coupon_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "discount_minor" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "cancellation_request_id" UUID,
    "amount_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "reason" TEXT NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'PENDING',
    "method" "PaymentMethod",
    "reference" TEXT,
    "paid_by_id" UUID,
    "paid_at" TIMESTAMPTZ(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "surahs" (
    "number" SMALLINT NOT NULL,
    "name_arabic" TEXT NOT NULL,
    "name_english" TEXT NOT NULL,
    "transliteration" TEXT NOT NULL,
    "ayah_count" SMALLINT NOT NULL,
    "revelation" "RevelationPlace" NOT NULL,

    CONSTRAINT "surahs_pkey" PRIMARY KEY ("number")
);

-- CreateTable
CREATE TABLE "juz" (
    "number" SMALLINT NOT NULL,
    "start_surah" SMALLINT NOT NULL,
    "start_ayah" SMALLINT NOT NULL,

    CONSTRAINT "juz_pkey" PRIMARY KEY ("number")
);

-- CreateTable
CREATE TABLE "curricula" (
    "id" UUID NOT NULL,
    "specialization" "Specialization" NOT NULL,
    "level" "LearnerLevel" NOT NULL,
    "title" TEXT NOT NULL,
    "title_ur" TEXT,
    "description" TEXT,
    "status" "CurriculumStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_id" UUID NOT NULL,
    "reviewed_by_id" UUID,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "curricula_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lessons" (
    "id" UUID NOT NULL,
    "curriculum_id" UUID NOT NULL,
    "sequence" SMALLINT NOT NULL,
    "title" TEXT NOT NULL,
    "title_ur" TEXT,
    "objectives" TEXT,
    "content" TEXT,
    "lesson_type" "LessonType" NOT NULL,
    "surah_number" SMALLINT,
    "from_ayah" SMALLINT,
    "to_ayah" SMALLINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lessons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lesson_assignments" (
    "id" UUID NOT NULL,
    "session_id" UUID,
    "student_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "lesson_id" UUID,
    "lesson_type" "LessonType" NOT NULL,
    "juz" SMALLINT,
    "surah_number" SMALLINT,
    "from_ayah" SMALLINT,
    "to_ayah" SMALLINT,
    "page" SMALLINT,
    "previous_revision" TEXT,
    "instructions" TEXT,
    "assigned_for" DATE NOT NULL,
    "status" "AssignmentStatus" NOT NULL DEFAULT 'ASSIGNED',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lesson_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessments" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "assignment_id" UUID,
    "student_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "status" "AssessmentStatus" NOT NULL DEFAULT 'DRAFT',
    "recitation_mistakes" SMALLINT NOT NULL DEFAULT 0,
    "hesitations" SMALLINT NOT NULL DEFAULT 0,
    "tajweed_mistakes" SMALLINT NOT NULL DEFAULT 0,
    "teacher_prompts" SMALLINT NOT NULL DEFAULT 0,
    "fluency" SMALLINT,
    "pronunciation" SMALLINT,
    "memorization_accuracy" SMALLINT,
    "preparation" SMALLINT,
    "lesson_type" "LessonType",
    "completed_surah" SMALLINT,
    "completed_from_ayah" SMALLINT,
    "completed_to_ayah" SMALLINT,
    "result" "AssessmentResult",
    "homework" TEXT,
    "next_lesson" TEXT,
    "notes" TEXT,
    "supervisor_notes" TEXT,
    "revision" SMALLINT NOT NULL DEFAULT 0,
    "submitted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment_revisions" (
    "id" UUID NOT NULL,
    "assessment_id" UUID NOT NULL,
    "revision" SMALLINT NOT NULL,
    "previous" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "edited_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assessment_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mistake_records" (
    "id" UUID NOT NULL,
    "assessment_id" UUID NOT NULL,
    "surah_number" SMALLINT NOT NULL,
    "ayah_number" SMALLINT NOT NULL,
    "kind" "MistakeKind" NOT NULL,
    "note" TEXT,

    CONSTRAINT "mistake_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "progress_records" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "assessment_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "kind" "ProgressKind" NOT NULL,
    "surah_number" SMALLINT NOT NULL,
    "from_ayah" SMALLINT NOT NULL,
    "to_ayah" SMALLINT NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "progress_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certificates" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "verification_code" TEXT NOT NULL,
    "student_id" UUID NOT NULL,
    "teacher_id" UUID,
    "kind" "CertificateKind" NOT NULL,
    "title" TEXT NOT NULL,
    "details" JSONB,
    "status" "CertificateStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "requested_by_id" UUID NOT NULL,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "issued_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "revoke_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "certificates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "link" TEXT,
    "data" JSONB,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "user_id" UUID NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("user_id","channel")
);

-- CreateTable
CREATE TABLE "delivery_logs" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "template_key" TEXT NOT NULL,
    "locale" "PreferredLanguage" NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "payload" JSONB,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "delivery_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "available_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_handlings" (
    "event_id" UUID NOT NULL,
    "handler" TEXT NOT NULL,
    "processed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_handlings_pkey" PRIMARY KEY ("event_id","handler")
);

-- CreateTable
CREATE TABLE "number_sequences" (
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "number_sequences_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "reviews" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "rating" SMALLINT NOT NULL,
    "comment" TEXT,
    "status" "ReviewStatus" NOT NULL DEFAULT 'PUBLISHED',
    "moderated_by_id" UUID,
    "moderation_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "availability_rules" (
    "id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "weekday" SMALLINT NOT NULL,
    "start_minute" SMALLINT NOT NULL,
    "end_minute" SMALLINT NOT NULL,
    "timezone" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "availability_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "availability_exceptions" (
    "id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "kind" "ExceptionKind" NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "availability_exceptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_ur" TEXT,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tickets" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "requester_id" UUID NOT NULL,
    "category" "TicketCategory" NOT NULL,
    "priority" "TicketPriority" NOT NULL DEFAULT 'NORMAL',
    "status" "TicketStatus" NOT NULL DEFAULT 'OPEN',
    "subject" TEXT NOT NULL,
    "assignee_id" UUID,
    "session_id" UUID,
    "booking_id" UUID,
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_messages" (
    "id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "internal" BOOLEAN NOT NULL DEFAULT false,
    "attachment_ids" UUID[],
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "booking_requests_teacher_id_status_created_at_idx" ON "booking_requests"("teacher_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "booking_requests_student_id_created_at_idx" ON "booking_requests"("student_id", "created_at");

-- CreateIndex
CREATE INDEX "booking_requests_requested_by_id_created_at_idx" ON "booking_requests"("requested_by_id", "created_at");

-- CreateIndex
CREATE INDEX "booking_requests_status_expires_at_idx" ON "booking_requests"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_request_id_key" ON "bookings"("request_id");

-- CreateIndex
CREATE INDEX "bookings_teacher_id_status_idx" ON "bookings"("teacher_id", "status");

-- CreateIndex
CREATE INDEX "bookings_student_id_status_idx" ON "bookings"("student_id", "status");

-- CreateIndex
CREATE INDEX "bookings_payer_id_created_at_idx" ON "bookings"("payer_id", "created_at");

-- CreateIndex
CREATE INDEX "bookings_status_hold_expires_at_idx" ON "bookings"("status", "hold_expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "booking_periods_booking_id_sequence_key" ON "booking_periods"("booking_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "agreements_booking_id_key" ON "agreements"("booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "agreement_acceptances_agreement_id_party_key" ON "agreement_acceptances"("agreement_id", "party");

-- CreateIndex
CREATE INDEX "cancellation_requests_status_created_at_idx" ON "cancellation_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "cancellation_requests_booking_id_idx" ON "cancellation_requests"("booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "packages_key_key" ON "packages"("key");

-- CreateIndex
CREATE UNIQUE INDEX "class_sessions_replaces_session_id_key" ON "class_sessions"("replaces_session_id");

-- CreateIndex
CREATE INDEX "class_sessions_teacher_id_starts_at_idx" ON "class_sessions"("teacher_id", "starts_at");

-- CreateIndex
CREATE INDEX "class_sessions_student_id_starts_at_idx" ON "class_sessions"("student_id", "starts_at");

-- CreateIndex
CREATE INDEX "class_sessions_booking_id_starts_at_idx" ON "class_sessions"("booking_id", "starts_at");

-- CreateIndex
CREATE INDEX "class_sessions_status_starts_at_idx" ON "class_sessions"("status", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "connection_events_provider_event_id_key" ON "connection_events"("provider_event_id");

-- CreateIndex
CREATE INDEX "connection_events_session_id_occurred_at_idx" ON "connection_events"("session_id", "occurred_at");

-- CreateIndex
CREATE INDEX "monitoring_logs_session_id_idx" ON "monitoring_logs"("session_id");

-- CreateIndex
CREATE INDEX "monitoring_logs_moderator_id_started_at_idx" ON "monitoring_logs"("moderator_id", "started_at");

-- CreateIndex
CREATE INDEX "reschedule_requests_session_id_status_idx" ON "reschedule_requests"("session_id", "status");

-- CreateIndex
CREATE INDEX "quality_samples_session_id_sampled_at_idx" ON "quality_samples"("session_id", "sampled_at");

-- CreateIndex
CREATE UNIQUE INDEX "cms_pages_slug_locale_key" ON "cms_pages"("slug", "locale");

-- CreateIndex
CREATE INDEX "blog_posts_status_published_at_idx" ON "blog_posts"("status", "published_at");

-- CreateIndex
CREATE UNIQUE INDEX "blog_posts_slug_locale_key" ON "blog_posts"("slug", "locale");

-- CreateIndex
CREATE INDEX "faqs_locale_published_sort_order_idx" ON "faqs"("locale", "published", "sort_order");

-- CreateIndex
CREATE INDEX "testimonials_locale_published_sort_order_idx" ON "testimonials"("locale", "published", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_number_key" ON "invoices"("number");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_period_id_key" ON "invoices"("period_id");

-- CreateIndex
CREATE INDEX "invoices_payer_id_created_at_idx" ON "invoices"("payer_id", "created_at");

-- CreateIndex
CREATE INDEX "invoices_status_due_at_idx" ON "invoices"("status", "due_at");

-- CreateIndex
CREATE INDEX "invoices_booking_id_idx" ON "invoices"("booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_proof_file_id_key" ON "payments"("proof_file_id");

-- CreateIndex
CREATE INDEX "payments_status_created_at_idx" ON "payments"("status", "created_at");

-- CreateIndex
CREATE INDEX "payments_invoice_id_idx" ON "payments"("invoice_id");

-- CreateIndex
CREATE INDEX "ledger_journals_created_at_idx" ON "ledger_journals"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_journals_kind_reference_type_reference_id_key" ON "ledger_journals"("kind", "reference_type", "reference_id");

-- CreateIndex
CREATE INDEX "ledger_entries_account_created_at_idx" ON "ledger_entries"("account", "created_at");

-- CreateIndex
CREATE INDEX "ledger_entries_teacher_id_created_at_idx" ON "ledger_entries"("teacher_id", "created_at");

-- CreateIndex
CREATE INDEX "ledger_entries_journal_id_idx" ON "ledger_entries"("journal_id");

-- CreateIndex
CREATE INDEX "commission_rules_scope_active_idx" ON "commission_rules"("scope", "active");

-- CreateIndex
CREATE UNIQUE INDEX "teacher_earnings_session_id_key" ON "teacher_earnings"("session_id");

-- CreateIndex
CREATE INDEX "teacher_earnings_teacher_id_status_idx" ON "teacher_earnings"("teacher_id", "status");

-- CreateIndex
CREATE INDEX "teacher_earnings_status_available_at_idx" ON "teacher_earnings"("status", "available_at");

-- CreateIndex
CREATE INDEX "payouts_teacher_id_created_at_idx" ON "payouts"("teacher_id", "created_at");

-- CreateIndex
CREATE INDEX "payouts_status_created_at_idx" ON "payouts"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "coupons_code_key" ON "coupons"("code");

-- CreateIndex
CREATE UNIQUE INDEX "coupon_redemptions_invoice_id_key" ON "coupon_redemptions"("invoice_id");

-- CreateIndex
CREATE INDEX "coupon_redemptions_coupon_id_user_id_idx" ON "coupon_redemptions"("coupon_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_cancellation_request_id_key" ON "refunds"("cancellation_request_id");

-- CreateIndex
CREATE INDEX "refunds_status_created_at_idx" ON "refunds"("status", "created_at");

-- CreateIndex
CREATE INDEX "curricula_specialization_status_idx" ON "curricula"("specialization", "status");

-- CreateIndex
CREATE UNIQUE INDEX "lessons_curriculum_id_sequence_key" ON "lessons"("curriculum_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_assignments_session_id_key" ON "lesson_assignments"("session_id");

-- CreateIndex
CREATE INDEX "lesson_assignments_student_id_assigned_for_idx" ON "lesson_assignments"("student_id", "assigned_for");

-- CreateIndex
CREATE INDEX "lesson_assignments_teacher_id_assigned_for_idx" ON "lesson_assignments"("teacher_id", "assigned_for");

-- CreateIndex
CREATE UNIQUE INDEX "assessments_session_id_key" ON "assessments"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "assessments_assignment_id_key" ON "assessments"("assignment_id");

-- CreateIndex
CREATE INDEX "assessments_student_id_created_at_idx" ON "assessments"("student_id", "created_at");

-- CreateIndex
CREATE INDEX "assessments_teacher_id_created_at_idx" ON "assessments"("teacher_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_revisions_assessment_id_revision_key" ON "assessment_revisions"("assessment_id", "revision");

-- CreateIndex
CREATE INDEX "mistake_records_assessment_id_idx" ON "mistake_records"("assessment_id");

-- CreateIndex
CREATE INDEX "progress_records_student_id_kind_surah_number_idx" ON "progress_records"("student_id", "kind", "surah_number");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_number_key" ON "certificates"("number");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_verification_code_key" ON "certificates"("verification_code");

-- CreateIndex
CREATE INDEX "certificates_student_id_idx" ON "certificates"("student_id");

-- CreateIndex
CREATE INDEX "certificates_status_created_at_idx" ON "certificates"("status", "created_at");

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "notifications_user_id_read_at_idx" ON "notifications"("user_id", "read_at");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_logs_dedupe_key_key" ON "delivery_logs"("dedupe_key");

-- CreateIndex
CREATE INDEX "delivery_logs_status_next_attempt_at_idx" ON "delivery_logs"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "delivery_logs_user_id_created_at_idx" ON "delivery_logs"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "outbox_events_processed_at_available_at_idx" ON "outbox_events"("processed_at", "available_at");

-- CreateIndex
CREATE INDEX "reviews_teacher_id_status_created_at_idx" ON "reviews"("teacher_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "reviews_booking_id_author_id_key" ON "reviews"("booking_id", "author_id");

-- CreateIndex
CREATE INDEX "availability_rules_teacher_id_weekday_idx" ON "availability_rules"("teacher_id", "weekday");

-- CreateIndex
CREATE INDEX "availability_exceptions_teacher_id_starts_at_idx" ON "availability_exceptions"("teacher_id", "starts_at");

-- CreateIndex
CREATE INDEX "holidays_starts_on_idx" ON "holidays"("starts_on");

-- CreateIndex
CREATE UNIQUE INDEX "tickets_number_key" ON "tickets"("number");

-- CreateIndex
CREATE INDEX "tickets_requester_id_created_at_idx" ON "tickets"("requester_id", "created_at");

-- CreateIndex
CREATE INDEX "tickets_status_priority_created_at_idx" ON "tickets"("status", "priority", "created_at");

-- CreateIndex
CREATE INDEX "tickets_category_status_idx" ON "tickets"("category", "status");

-- CreateIndex
CREATE INDEX "ticket_messages_ticket_id_created_at_idx" ON "ticket_messages"("ticket_id", "created_at");

-- AddForeignKey
ALTER TABLE "booking_requests" ADD CONSTRAINT "booking_requests_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_requests" ADD CONSTRAINT "booking_requests_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_requests" ADD CONSTRAINT "booking_requests_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_requests" ADD CONSTRAINT "booking_requests_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "booking_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_payer_id_fkey" FOREIGN KEY ("payer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_periods" ADD CONSTRAINT "booking_periods_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agreement_acceptances" ADD CONSTRAINT "agreement_acceptances_agreement_id_fkey" FOREIGN KEY ("agreement_id") REFERENCES "agreements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cancellation_requests" ADD CONSTRAINT "cancellation_requests_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "booking_periods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_replaces_session_id_fkey" FOREIGN KEY ("replaces_session_id") REFERENCES "class_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connection_events" ADD CONSTRAINT "connection_events_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "class_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monitoring_logs" ADD CONSTRAINT "monitoring_logs_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "class_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reschedule_requests" ADD CONSTRAINT "reschedule_requests_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "class_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_samples" ADD CONSTRAINT "quality_samples_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "class_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_payer_id_fkey" FOREIGN KEY ("payer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "booking_periods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_payer_id_fkey" FOREIGN KEY ("payer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_proof_file_id_fkey" FOREIGN KEY ("proof_file_id") REFERENCES "file_objects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_journal_id_fkey" FOREIGN KEY ("journal_id") REFERENCES "ledger_journals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_earnings" ADD CONSTRAINT "teacher_earnings_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_earnings" ADD CONSTRAINT "teacher_earnings_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "class_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_earnings" ADD CONSTRAINT "teacher_earnings_payout_id_fkey" FOREIGN KEY ("payout_id") REFERENCES "payouts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_payout_account_id_fkey" FOREIGN KEY ("payout_account_id") REFERENCES "payout_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_curriculum_id_fkey" FOREIGN KEY ("curriculum_id") REFERENCES "curricula"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_assignments" ADD CONSTRAINT "lesson_assignments_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "class_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_assignments" ADD CONSTRAINT "lesson_assignments_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_assignments" ADD CONSTRAINT "lesson_assignments_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "class_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "lesson_assignments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_revisions" ADD CONSTRAINT "assessment_revisions_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mistake_records" ADD CONSTRAINT "mistake_records_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "progress_records" ADD CONSTRAINT "progress_records_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "progress_records" ADD CONSTRAINT "progress_records_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_handlings" ADD CONSTRAINT "event_handlings_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "outbox_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "availability_rules" ADD CONSTRAINT "availability_rules_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "availability_exceptions" ADD CONSTRAINT "availability_exceptions_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_messages" ADD CONSTRAINT "ticket_messages_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ─────────────────────────────────────────────────────────────────────────────
-- Rules Prisma cannot express. See docs/ARCHITECTURE.md, section 7.
-- ─────────────────────────────────────────────────────────────────────────────

-- scheduling
ALTER TABLE "availability_rules"
  ADD CONSTRAINT "availability_rules_weekday" CHECK ("weekday" BETWEEN 1 AND 7),
  ADD CONSTRAINT "availability_rules_window" CHECK ("start_minute" >= 0 AND "end_minute" <= 1440 AND "start_minute" < "end_minute");
ALTER TABLE "availability_exceptions"
  ADD CONSTRAINT "availability_exceptions_range" CHECK ("ends_at" > "starts_at");
ALTER TABLE "holidays"
  ADD CONSTRAINT "holidays_range" CHECK ("ends_on" >= "starts_on");

-- catalog
ALTER TABLE "packages"
  ADD CONSTRAINT "packages_shape" CHECK ("sessions_per_week" BETWEEN 0 AND 7 AND "duration_minutes" BETWEEN 10 AND 180 AND "session_count" BETWEEN 1 AND 60),
  ADD CONSTRAINT "packages_recurring" CHECK (("type" = 'MONTHLY') = ("sessions_per_week" > 0)),
  ADD CONSTRAINT "packages_fixed_price" CHECK ("fixed_price_minor" IS NULL OR "fixed_price_minor" >= 0),
  ADD CONSTRAINT "packages_custom_priced" CHECK ("type" <> 'CUSTOM' OR "fixed_price_minor" IS NOT NULL);

-- booking
ALTER TABLE "booking_requests"
  ADD CONSTRAINT "booking_requests_money" CHECK ("subtotal_minor" >= 0 AND "discount_minor" >= 0 AND "total_minor" = "subtotal_minor" - "discount_minor" AND "total_minor" >= 0),
  ADD CONSTRAINT "booking_requests_duration" CHECK ("duration_minutes" BETWEEN 10 AND 180);
-- One open request per student and Ustad.
CREATE UNIQUE INDEX "booking_requests_one_pending" ON "booking_requests" ("student_id", "teacher_id") WHERE "status" = 'PENDING';
ALTER TABLE "booking_periods"
  ADD CONSTRAINT "booking_periods_range" CHECK ("ends_on" >= "starts_on"),
  ADD CONSTRAINT "booking_periods_money" CHECK ("price_minor" >= 0 AND "session_count" >= 1);
CREATE UNIQUE INDEX "cancellation_requests_one_pending" ON "cancellation_requests" ("booking_id") WHERE "status" = 'PENDING';

-- classes: no double booking of an Ustad or a student (AC-10). Tentative
-- (held) sessions take part, so two students cannot hold the same slot.
CREATE EXTENSION IF NOT EXISTS "btree_gist";
ALTER TABLE "class_sessions"
  ADD CONSTRAINT "class_sessions_range" CHECK ("ends_at" > "starts_at"),
  ADD CONSTRAINT "class_sessions_teacher_no_overlap" EXCLUDE USING gist (
    "teacher_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&
  ) WHERE ("status" NOT IN ('CANCELLED', 'RESCHEDULED')),
  ADD CONSTRAINT "class_sessions_student_no_overlap" EXCLUDE USING gist (
    "student_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&
  ) WHERE ("status" NOT IN ('CANCELLED', 'RESCHEDULED'));
CREATE UNIQUE INDEX "reschedule_requests_one_pending" ON "reschedule_requests" ("session_id") WHERE "status" = 'PENDING';
ALTER TABLE "quality_samples"
  ADD CONSTRAINT "quality_samples_loss" CHECK ("packet_loss_bp" IS NULL OR "packet_loss_bp" BETWEEN 0 AND 10000);

-- finance
ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_money" CHECK ("subtotal_minor" >= 0 AND "discount_minor" >= 0 AND "total_minor" = "subtotal_minor" - "discount_minor" AND "refunded_minor" BETWEEN 0 AND "total_minor");
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amount" CHECK ("amount_minor" > 0),
  ADD CONSTRAINT "payments_received" CHECK ("received_amount_minor" IS NULL OR "received_amount_minor" >= 0);
-- A transaction ID can back only one live payment per method (PRD §9).
CREATE UNIQUE INDEX "payments_unique_transaction" ON "payments" ("method", lower("transaction_ref")) WHERE "status" <> 'REJECTED';
-- At most one payment awaiting verification per invoice.
CREATE UNIQUE INDEX "payments_one_pending_per_invoice" ON "payments" ("invoice_id") WHERE "status" = 'PENDING_VERIFICATION';
ALTER TABLE "commission_rules"
  ADD CONSTRAINT "commission_rules_bp" CHECK ("basis_points" BETWEEN 0 AND 10000),
  ADD CONSTRAINT "commission_rules_scope" CHECK (
    ("scope" = 'TEACHER_PACKAGE' AND "teacher_id" IS NOT NULL AND "package_id" IS NOT NULL AND "rank" IS NULL) OR
    ("scope" = 'TEACHER' AND "teacher_id" IS NOT NULL AND "package_id" IS NULL AND "rank" IS NULL) OR
    ("scope" = 'RANK' AND "rank" IS NOT NULL AND "teacher_id" IS NULL AND "package_id" IS NULL) OR
    ("scope" = 'PACKAGE' AND "package_id" IS NOT NULL AND "teacher_id" IS NULL AND "rank" IS NULL)
  );
ALTER TABLE "teacher_earnings"
  ADD CONSTRAINT "teacher_earnings_money" CHECK ("gross_minor" >= 0 AND "commission_minor" >= 0 AND "net_minor" = "gross_minor" - "commission_minor" AND "commission_basis_points" BETWEEN 0 AND 10000);
ALTER TABLE "payouts"
  ADD CONSTRAINT "payouts_amount" CHECK ("amount_minor" > 0);
ALTER TABLE "coupons"
  ADD CONSTRAINT "coupons_code_upper" CHECK ("code" = upper("code")),
  ADD CONSTRAINT "coupons_value" CHECK (
    ("kind" = 'PERCENT' AND "percent_basis_points" BETWEEN 1 AND 10000 AND "amount_minor" IS NULL) OR
    ("kind" = 'FIXED' AND "amount_minor" > 0 AND "percent_basis_points" IS NULL)
  ),
  ADD CONSTRAINT "coupons_limits" CHECK ("redeemed_count" >= 0 AND ("max_redemptions" IS NULL OR "redeemed_count" <= "max_redemptions") AND "per_user_limit" >= 1);
ALTER TABLE "refunds"
  ADD CONSTRAINT "refunds_amount" CHECK ("amount_minor" > 0);

-- Ledger rows are append-only; a correction is a reversing journal (§26).
CREATE FUNCTION "reject_ledger_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END;
$$;
CREATE TRIGGER "ledger_journals_append_only"
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "ledger_journals"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_ledger_change"();
CREATE TRIGGER "ledger_entries_append_only"
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "ledger_entries"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_ledger_change"();

-- Every journal balances per currency, checked at commit.
CREATE FUNCTION "check_journal_balanced"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "ledger_entries" WHERE "journal_id" = NEW."journal_id"
    GROUP BY "currency" HAVING SUM("amount_minor") <> 0
  ) THEN
    RAISE EXCEPTION 'ledger journal % does not balance', NEW."journal_id" USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER "ledger_entries_balanced"
  AFTER INSERT ON "ledger_entries" DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "check_journal_balanced"();
ALTER TABLE "ledger_entries"
  ADD CONSTRAINT "ledger_entries_nonzero" CHECK ("amount_minor" <> 0),
  ADD CONSTRAINT "ledger_entries_teacher" CHECK (("account" = 'TEACHER_PAYABLE') = ("teacher_id" IS NOT NULL));

-- learning
ALTER TABLE "surahs"
  ADD CONSTRAINT "surahs_number" CHECK ("number" BETWEEN 1 AND 114),
  ADD CONSTRAINT "surahs_ayahs" CHECK ("ayah_count" BETWEEN 3 AND 286);
ALTER TABLE "juz"
  ADD CONSTRAINT "juz_number" CHECK ("number" BETWEEN 1 AND 30);
ALTER TABLE "lesson_assignments"
  ADD CONSTRAINT "lesson_assignments_range" CHECK ("from_ayah" IS NULL OR "to_ayah" IS NULL OR "from_ayah" <= "to_ayah"),
  ADD CONSTRAINT "lesson_assignments_page" CHECK ("page" IS NULL OR "page" BETWEEN 1 AND 604),
  ADD CONSTRAINT "lesson_assignments_juz" CHECK ("juz" IS NULL OR "juz" BETWEEN 1 AND 30);
ALTER TABLE "assessments"
  ADD CONSTRAINT "assessments_counters" CHECK ("recitation_mistakes" >= 0 AND "hesitations" >= 0 AND "tajweed_mistakes" >= 0 AND "teacher_prompts" >= 0),
  ADD CONSTRAINT "assessments_ratings" CHECK (
    ("fluency" IS NULL OR "fluency" BETWEEN 1 AND 5) AND ("pronunciation" IS NULL OR "pronunciation" BETWEEN 1 AND 5) AND
    ("memorization_accuracy" IS NULL OR "memorization_accuracy" BETWEEN 1 AND 5) AND ("preparation" IS NULL OR "preparation" BETWEEN 1 AND 5)
  ),
  ADD CONSTRAINT "assessments_range" CHECK ("completed_from_ayah" IS NULL OR "completed_to_ayah" IS NULL OR "completed_from_ayah" <= "completed_to_ayah"),
  ADD CONSTRAINT "assessments_submitted" CHECK ("status" = 'DRAFT' OR ("submitted_at" IS NOT NULL AND "result" IS NOT NULL));
ALTER TABLE "progress_records"
  ADD CONSTRAINT "progress_records_range" CHECK ("from_ayah" >= 1 AND "from_ayah" <= "to_ayah" AND "surah_number" BETWEEN 1 AND 114);
ALTER TABLE "certificates"
  ADD CONSTRAINT "certificates_issued" CHECK ("status" <> 'ISSUED' OR ("issued_at" IS NOT NULL AND "approved_by_id" IS NOT NULL));

-- reviews
ALTER TABLE "reviews"
  ADD CONSTRAINT "reviews_rating" CHECK ("rating" BETWEEN 1 AND 5);
