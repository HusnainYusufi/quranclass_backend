-- Platform security hardening (builder A): SMS delivery receipts, malware
-- scanning leases, and a hash chain over audit_logs (PRD §19, §28).

-- notifications: provider receipts for SMS delivery-status callbacks
ALTER TABLE "delivery_logs" ADD COLUMN     "delivered_at" TIMESTAMPTZ(3),
ADD COLUMN     "provider_ref" TEXT,
ADD COLUMN     "provider_status" TEXT;

CREATE INDEX "delivery_logs_provider_ref_idx" ON "delivery_logs"("provider_ref");

-- storage: scanner leases and results
ALTER TABLE "file_objects" ADD COLUMN     "scan_attempts" SMALLINT NOT NULL DEFAULT 0,
ADD COLUMN     "scan_lease_until" TIMESTAMPTZ(3),
ADD COLUMN     "scan_result" TEXT;

-- The scanner claims pending files oldest first.
CREATE INDEX "file_objects_pending_scan_idx"
  ON "file_objects" ("uploaded_at") WHERE "status" = 'PENDING_SCAN';

-- platform: audit hash chain
CREATE TABLE "audit_chain" (
    "seq" BIGSERIAL NOT NULL,
    "audit_log_id" UUID NOT NULL,
    "prev_hash" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "chained_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_chain_pkey" PRIMARY KEY ("seq")
);

CREATE UNIQUE INDEX "audit_chain_audit_log_id_key" ON "audit_chain"("audit_log_id");

ALTER TABLE "audit_chain" ADD CONSTRAINT "audit_chain_audit_log_id_fkey" FOREIGN KEY ("audit_log_id") REFERENCES "audit_logs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "audit_chain"
  ADD CONSTRAINT "audit_chain_hash_hex" CHECK ("hash" ~ '^[0-9a-f]{64}$' AND "prev_hash" ~ '^[0-9a-f]{64}$');

-- Links are append-only, like the audit rows they cover.
CREATE FUNCTION "reject_audit_chain_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_chain is append-only' USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER "audit_chain_append_only"
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "audit_chain"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_audit_chain_change"();

-- Canonical digest of one audit row chained to the previous hash. Every
-- column takes part; times are UTC with milliseconds; JSON uses jsonb's
-- normalised text form. Changing this function invalidates existing chains.
CREATE FUNCTION "audit_row_digest"(prev TEXT, a "audit_logs") RETURNS TEXT
LANGUAGE sql STABLE AS $$
  SELECT encode(sha256(convert_to(
    prev || E'\n' ||
    a.id::text || E'\n' ||
    coalesce(a.actor_id::text, '') || E'\n' ||
    a.action || E'\n' ||
    a.entity_type || E'\n' ||
    a.entity_id || E'\n' ||
    coalesce(a.metadata::text, '') || E'\n' ||
    coalesce(host(a.ip_address), '') || E'\n' ||
    coalesce(a.user_agent, '') || E'\n' ||
    to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'UTF8')), 'hex')
$$;

-- Links up to max_rows committed, not-yet-linked audit rows in (created_at,
-- id) order and returns how many it linked. One caller at a time (advisory
-- lock); others return 0. Rows younger than 5 seconds wait for the next run,
-- and the look-back window catches rows whose transaction committed late.
CREATE FUNCTION "audit_chain_extend"(max_rows INTEGER) RETURNS INTEGER
LANGUAGE plpgsql AS $$
DECLARE
  head_hash TEXT;
  head_created TIMESTAMPTZ;
  prev TEXT;
  r "audit_logs";
  linked INTEGER := 0;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtext('audit_chain_extend')) THEN
    RETURN 0;
  END IF;
  SELECT c.hash, a.created_at INTO head_hash, head_created
  FROM "audit_chain" c JOIN "audit_logs" a ON a.id = c.audit_log_id
  ORDER BY c.seq DESC LIMIT 1;
  head_hash := coalesce(head_hash, repeat('0', 64));
  FOR r IN
    SELECT a.* FROM "audit_logs" a
    WHERE a.created_at >= coalesce(head_created - interval '1 day', '-infinity'::timestamptz)
      AND a.created_at < now() - interval '5 seconds'
      AND NOT EXISTS (SELECT 1 FROM "audit_chain" c WHERE c.audit_log_id = a.id)
    ORDER BY a.created_at, a.id
    LIMIT max_rows
  LOOP
    prev := head_hash;
    head_hash := "audit_row_digest"(prev, r);
    INSERT INTO "audit_chain" ("audit_log_id", "prev_hash", "hash") VALUES (r.id, prev, head_hash);
    linked := linked + 1;
  END LOOP;
  RETURN linked;
END;
$$;

-- Walks the whole chain. Returns one row: links checked, the first bad link
-- (null when intact) with a reason, and the head hash.
CREATE FUNCTION "audit_chain_verify"()
RETURNS TABLE (rows_checked BIGINT, first_bad_seq BIGINT, reason TEXT, head_hash TEXT)
LANGUAGE plpgsql STABLE AS $$
DECLARE
  prev TEXT := repeat('0', 64);
  link RECORD;
  row_data "audit_logs";
  checked BIGINT := 0;
BEGIN
  FOR link IN SELECT * FROM "audit_chain" ORDER BY seq LOOP
    checked := checked + 1;
    IF link.prev_hash <> prev THEN
      RETURN QUERY SELECT checked, link.seq, 'prev-hash-mismatch'::text, prev;
      RETURN;
    END IF;
    SELECT * INTO row_data FROM "audit_logs" WHERE id = link.audit_log_id;
    IF NOT FOUND THEN
      RETURN QUERY SELECT checked, link.seq, 'audit-row-missing'::text, prev;
      RETURN;
    END IF;
    IF "audit_row_digest"(prev, row_data) <> link.hash THEN
      RETURN QUERY SELECT checked, link.seq, 'row-altered'::text, prev;
      RETURN;
    END IF;
    prev := link.hash;
  END LOOP;
  RETURN QUERY SELECT checked, NULL::bigint, NULL::text, prev;
END;
$$;
