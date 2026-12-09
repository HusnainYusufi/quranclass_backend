-- Public Contact page messages (PRD §4, builder F).

-- CreateEnum
CREATE TYPE "ContactTopic" AS ENUM ('GENERAL', 'ADMISSIONS', 'PRICING', 'TEACHING', 'TECHNICAL', 'PARTNERSHIP', 'SAFEGUARDING');

-- CreateEnum
CREATE TYPE "ContactStatus" AS ENUM ('NEW', 'HANDLED', 'SPAM');

-- CreateTable
CREATE TABLE "contact_messages" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "topic" "ContactTopic" NOT NULL,
    "message" TEXT NOT NULL,
    "locale" "PreferredLanguage" NOT NULL,
    "status" "ContactStatus" NOT NULL DEFAULT 'NEW',
    "ip_hash" TEXT,
    "user_agent" TEXT,
    "handled_by_id" UUID,
    "handled_at" TIMESTAMPTZ(3),
    "staff_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contact_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "contact_messages_number_key" ON "contact_messages"("number");

-- CreateIndex
CREATE INDEX "contact_messages_status_created_at_idx" ON "contact_messages"("status", "created_at");

-- CreateIndex
CREATE INDEX "contact_messages_email_created_at_idx" ON "contact_messages"("email", "created_at");
