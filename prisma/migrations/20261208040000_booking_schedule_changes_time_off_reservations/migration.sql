-- Booking & scheduling (PRD §8): weekly schedule changes for recurring
-- bookings, learner time off, and next-period slot reservations.

-- CreateEnum
CREATE TYPE "ScheduleChangeStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED');

-- CreateTable
CREATE TABLE "schedule_change_requests" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "weekly_slots" JSONB NOT NULL,
    "effective_from" DATE NOT NULL,
    "reason" TEXT,
    "status" "ScheduleChangeStatus" NOT NULL DEFAULT 'PENDING',
    "moved_count" SMALLINT,
    "responded_by_id" UUID,
    "responded_at" TIMESTAMPTZ(3),
    "decline_reason" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "schedule_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learner_time_off" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "timezone" TEXT NOT NULL,
    "reason" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "learner_time_off_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "learner_time_off_dates" CHECK ("ends_on" >= "starts_on")
);

-- CreateTable
CREATE TABLE "slot_reservations" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "slot_reservations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "slot_reservations_range" CHECK ("ends_at" > "starts_at")
);

-- CreateIndex
CREATE INDEX "schedule_change_requests_booking_id_created_at_idx" ON "schedule_change_requests"("booking_id", "created_at");
CREATE INDEX "schedule_change_requests_status_expires_at_idx" ON "schedule_change_requests"("status", "expires_at");
CREATE INDEX "learner_time_off_student_id_starts_on_idx" ON "learner_time_off"("student_id", "starts_on");
CREATE INDEX "slot_reservations_teacher_id_starts_at_idx" ON "slot_reservations"("teacher_id", "starts_at");
CREATE INDEX "slot_reservations_student_id_starts_at_idx" ON "slot_reservations"("student_id", "starts_at");
CREATE INDEX "slot_reservations_booking_id_idx" ON "slot_reservations"("booking_id");

-- One open schedule change per booking.
CREATE UNIQUE INDEX "schedule_change_requests_one_pending" ON "schedule_change_requests" ("booking_id") WHERE "status" = 'PENDING';

-- AddForeignKey
ALTER TABLE "schedule_change_requests" ADD CONSTRAINT "schedule_change_requests_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "learner_time_off" ADD CONSTRAINT "learner_time_off_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "slot_reservations" ADD CONSTRAINT "slot_reservations_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
