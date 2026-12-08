-- Live classroom (PRD §10-§12, ARCHITECTURE §5.7): the Ustad's end of class,
-- the shared reading position, late-arrival notices, outcome disputes,
-- attendance reconciliation, in-class chat and join telemetry.

ALTER TABLE "class_sessions"
  ADD COLUMN "ended_by_id" UUID,
  ADD COLUMN "end_requested_at" TIMESTAMPTZ(3),
  ADD COLUMN "early_end_reason" TEXT,
  ADD COLUMN "early_end_note" TEXT,
  ADD COLUMN "reading_position" JSONB,
  ADD COLUMN "late_nudge_sent_at" TIMESTAMPTZ(3),
  ADD COLUMN "late_alert_sent_at" TIMESTAMPTZ(3),
  ADD COLUMN "disputed_at" TIMESTAMPTZ(3),
  ADD COLUMN "disputed_by_id" UUID,
  ADD COLUMN "dispute_reason" TEXT,
  ADD COLUMN "dispute_details" TEXT,
  ADD COLUMN "disputed_status" "SessionStatus",
  ADD COLUMN "dispute_ticket_id" UUID;

ALTER TABLE "connection_events" ADD COLUMN "participant_sid" TEXT;
CREATE UNIQUE INDEX "connection_events_participant_sid_type_key"
  ON "connection_events"("participant_sid", "type");

CREATE TABLE "class_presence_pings" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "ParticipantRole" NOT NULL,
    "participant_sid" TEXT NOT NULL,
    "first_seen_at" TIMESTAMPTZ(3) NOT NULL,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "class_presence_pings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "class_presence_pings_session_id_participant_sid_key"
  ON "class_presence_pings"("session_id", "participant_sid");
ALTER TABLE "class_presence_pings" ADD CONSTRAINT "class_presence_pings_session_id_fkey"
  FOREIGN KEY ("session_id") REFERENCES "class_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "class_chat_messages" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "sender_role" "ParticipantRole" NOT NULL,
    "client_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "sent_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "class_chat_messages_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "class_chat_messages_session_id_client_id_key"
  ON "class_chat_messages"("session_id", "client_id");
CREATE INDEX "class_chat_messages_session_id_sent_at_idx" ON "class_chat_messages"("session_id", "sent_at");
CREATE INDEX "class_chat_messages_sent_at_idx" ON "class_chat_messages"("sent_at");
ALTER TABLE "class_chat_messages" ADD CONSTRAINT "class_chat_messages_session_id_fkey"
  FOREIGN KEY ("session_id") REFERENCES "class_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "class_join_attempts" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "ParticipantRole" NOT NULL,
    "outcome" TEXT NOT NULL,
    "join_ms" INTEGER,
    "error_code" TEXT,
    "candidate_type" TEXT,
    "protocol" TEXT,
    "network_verdict" TEXT,
    "attempted_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "class_join_attempts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "class_join_attempts_session_id_idx" ON "class_join_attempts"("session_id");
CREATE INDEX "class_join_attempts_attempted_at_idx" ON "class_join_attempts"("attempted_at");
ALTER TABLE "class_join_attempts" ADD CONSTRAINT "class_join_attempts_session_id_fkey"
  FOREIGN KEY ("session_id") REFERENCES "class_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
