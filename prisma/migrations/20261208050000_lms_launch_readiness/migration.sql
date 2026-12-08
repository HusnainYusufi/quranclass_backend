-- LMS launch readiness (PRD §13–§16): Qaida/Tajweed skills, revision tracks,
-- placement, Hifz exams, licensed Mushaf editions (text imported later, never
-- typed by hand), bookmarks, announcements, and lesson-program links.

-- CreateEnum
CREATE TYPE "AnnouncementAudience" AS ENUM ('EVERYONE', 'LEARNERS', 'PARENTS', 'USTADS');


-- CreateEnum
CREATE TYPE "AnnouncementStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');


-- CreateEnum
CREATE TYPE "SkillTrack" AS ENUM ('QAIDA', 'TAJWEED');


-- CreateEnum
CREATE TYPE "SkillStatus" AS ENUM ('PRACTISING', 'MASTERED');


-- CreateEnum
CREATE TYPE "RevisionScope" AS ENUM ('JUZ', 'SURAH');


-- CreateEnum
CREATE TYPE "RevisionCycle" AS ENUM ('SABQI', 'MANZIL', 'DOHRAI');


-- CreateEnum
CREATE TYPE "HifzExamKind" AS ENUM ('JUZ', 'COMPLETE');


-- CreateEnum
CREATE TYPE "HifzExamStatus" AS ENUM ('SCHEDULED', 'PASSED', 'FAILED', 'CANCELLED');


-- CreateEnum
CREATE TYPE "QuranScript" AS ENUM ('UTHMANI', 'INDO_PAK');


-- CreateEnum
CREATE TYPE "MushafStatus" AS ENUM ('IMPORTED', 'VERIFIED', 'WITHDRAWN');


-- AlterTable
ALTER TABLE "assessments" ADD COLUMN     "exercise" TEXT,
ADD COLUMN     "qaida_lesson" SMALLINT,
ADD COLUMN     "qaida_page" SMALLINT,
ADD COLUMN     "tajweed_topic" TEXT;


-- AlterTable
ALTER TABLE "certificates" ADD COLUMN     "hifz_exam_id" UUID;


-- AlterTable
ALTER TABLE "lesson_assignments" ADD COLUMN     "curriculum_id" UUID,
ADD COLUMN     "qaida_lesson" SMALLINT,
ADD COLUMN     "qaida_page" SMALLINT,
ADD COLUMN     "tajweed_topic" TEXT;


-- AlterTable
ALTER TABLE "lessons" ADD COLUMN     "completion_criteria" TEXT,
ADD COLUMN     "exercise" TEXT,
ADD COLUMN     "qaida_lesson" SMALLINT,
ADD COLUMN     "qaida_page" SMALLINT,
ADD COLUMN     "tajweed_topic" TEXT;


-- AlterTable
ALTER TABLE "progress_records" ADD COLUMN     "lesson_type" "LessonType";


-- CreateTable
CREATE TABLE "announcements" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "title_ur" TEXT,
    "body" TEXT NOT NULL,
    "body_ur" TEXT,
    "audience" "AnnouncementAudience" NOT NULL DEFAULT 'EVERYONE',
    "locale" TEXT,
    "status" "AnnouncementStatus" NOT NULL DEFAULT 'DRAFT',
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "published_at" TIMESTAMPTZ(3),
    "created_by_id" UUID NOT NULL,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);


-- CreateTable
CREATE TABLE "skill_records" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "assessment_id" UUID,
    "teacher_id" UUID,
    "track" "SkillTrack" NOT NULL,
    "unit" TEXT NOT NULL,
    "status" "SkillStatus" NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "skill_records_pkey" PRIMARY KEY ("id")
);


-- CreateTable
CREATE TABLE "revision_tracks" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "teacher_id" UUID,
    "scope" "RevisionScope" NOT NULL,
    "reference" SMALLINT NOT NULL,
    "cycle" "RevisionCycle" NOT NULL,
    "interval_days" SMALLINT NOT NULL,
    "last_revised_at" TIMESTAMPTZ(3),
    "next_due_on" DATE NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "revision_tracks_pkey" PRIMARY KEY ("id")
);


-- CreateTable
CREATE TABLE "placement_assessments" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "session_id" UUID,
    "assessed_by_id" UUID NOT NULL,
    "teacher_id" UUID,
    "specialization" "Specialization" NOT NULL,
    "level" "LearnerLevel" NOT NULL,
    "starting_point" TEXT,
    "qaida_lesson" SMALLINT,
    "surah_number" SMALLINT,
    "from_ayah" SMALLINT,
    "recommended_curriculum_id" UUID,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "placement_assessments_pkey" PRIMARY KEY ("id")
);


-- CreateTable
CREATE TABLE "hifz_exams" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "kind" "HifzExamKind" NOT NULL,
    "juz" SMALLINT[],
    "scheduled_for" TIMESTAMPTZ(3) NOT NULL,
    "examiner_id" UUID NOT NULL,
    "status" "HifzExamStatus" NOT NULL DEFAULT 'SCHEDULED',
    "results" JSONB,
    "coverage" JSONB,
    "notes" TEXT,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hifz_exams_pkey" PRIMARY KEY ("id")
);


-- CreateTable
CREATE TABLE "mushaf_editions" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_ur" TEXT,
    "script" "QuranScript" NOT NULL,
    "lines_per_page" SMALLINT,
    "page_count" SMALLINT NOT NULL,
    "source_name" TEXT NOT NULL,
    "licence" TEXT NOT NULL,
    "status" "MushafStatus" NOT NULL DEFAULT 'IMPORTED',
    "imported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verified_by_id" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "mushaf_editions_pkey" PRIMARY KEY ("id")
);


-- CreateTable
CREATE TABLE "mushaf_pages" (
    "edition_id" UUID NOT NULL,
    "page" SMALLINT NOT NULL,
    "start_surah" SMALLINT NOT NULL,
    "start_ayah" SMALLINT NOT NULL,
    "end_surah" SMALLINT NOT NULL,
    "end_ayah" SMALLINT NOT NULL,

    CONSTRAINT "mushaf_pages_pkey" PRIMARY KEY ("edition_id","page")
);


-- CreateTable
CREATE TABLE "ayah_texts" (
    "edition_id" UUID NOT NULL,
    "surah" SMALLINT NOT NULL,
    "ayah" SMALLINT NOT NULL,
    "text" TEXT NOT NULL,
    "page" SMALLINT NOT NULL,
    "juz" SMALLINT NOT NULL,
    "hizb" SMALLINT,

    CONSTRAINT "ayah_texts_pkey" PRIMARY KEY ("edition_id","surah","ayah")
);


-- CreateTable
CREATE TABLE "quran_bookmarks" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "surah_number" SMALLINT NOT NULL,
    "ayah_number" SMALLINT NOT NULL,
    "label" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quran_bookmarks_pkey" PRIMARY KEY ("id")
);


-- CreateIndex
CREATE INDEX "announcements_status_audience_idx" ON "announcements"("status", "audience");


-- CreateIndex
CREATE INDEX "skill_records_student_id_track_unit_idx" ON "skill_records"("student_id", "track", "unit");


-- CreateIndex
CREATE INDEX "skill_records_assessment_id_idx" ON "skill_records"("assessment_id");


-- CreateIndex
CREATE INDEX "revision_tracks_student_id_active_next_due_on_idx" ON "revision_tracks"("student_id", "active", "next_due_on");


-- CreateIndex
CREATE INDEX "revision_tracks_teacher_id_active_next_due_on_idx" ON "revision_tracks"("teacher_id", "active", "next_due_on");


-- CreateIndex
CREATE UNIQUE INDEX "revision_tracks_student_id_scope_reference_cycle_key" ON "revision_tracks"("student_id", "scope", "reference", "cycle");


-- CreateIndex
CREATE INDEX "placement_assessments_student_id_created_at_idx" ON "placement_assessments"("student_id", "created_at");


-- CreateIndex
CREATE INDEX "hifz_exams_student_id_status_idx" ON "hifz_exams"("student_id", "status");


-- CreateIndex
CREATE INDEX "hifz_exams_status_scheduled_for_idx" ON "hifz_exams"("status", "scheduled_for");


-- CreateIndex
CREATE UNIQUE INDEX "mushaf_editions_key_key" ON "mushaf_editions"("key");


-- CreateIndex
CREATE INDEX "ayah_texts_edition_id_page_idx" ON "ayah_texts"("edition_id", "page");


-- CreateIndex
CREATE INDEX "quran_bookmarks_student_id_created_at_idx" ON "quran_bookmarks"("student_id", "created_at");


-- CreateIndex
CREATE UNIQUE INDEX "quran_bookmarks_student_id_surah_number_ayah_number_key" ON "quran_bookmarks"("student_id", "surah_number", "ayah_number");


-- AddForeignKey
ALTER TABLE "lesson_assignments" ADD CONSTRAINT "lesson_assignments_curriculum_id_fkey" FOREIGN KEY ("curriculum_id") REFERENCES "curricula"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_hifz_exam_id_fkey" FOREIGN KEY ("hifz_exam_id") REFERENCES "hifz_exams"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- AddForeignKey
ALTER TABLE "skill_records" ADD CONSTRAINT "skill_records_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- AddForeignKey
ALTER TABLE "skill_records" ADD CONSTRAINT "skill_records_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- AddForeignKey
ALTER TABLE "revision_tracks" ADD CONSTRAINT "revision_tracks_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- AddForeignKey
ALTER TABLE "placement_assessments" ADD CONSTRAINT "placement_assessments_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- AddForeignKey
ALTER TABLE "hifz_exams" ADD CONSTRAINT "hifz_exams_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- AddForeignKey
ALTER TABLE "mushaf_pages" ADD CONSTRAINT "mushaf_pages_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "mushaf_editions"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- AddForeignKey
ALTER TABLE "ayah_texts" ADD CONSTRAINT "ayah_texts_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "mushaf_editions"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- AddForeignKey
ALTER TABLE "quran_bookmarks" ADD CONSTRAINT "quran_bookmarks_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Backfill: which lesson added each progress range (tells Sabqi from Manzil).
UPDATE "progress_records" AS p
SET "lesson_type" = a."lesson_type"
FROM "assessments" AS a
WHERE a."id" = p."assessment_id" AND p."lesson_type" IS NULL;

-- Backfill: assignments made from a curriculum lesson belong to its program.
UPDATE "lesson_assignments" AS la
SET "curriculum_id" = l."curriculum_id"
FROM "lessons" AS l
WHERE l."id" = la."lesson_id" AND la."curriculum_id" IS NULL;

