-- Migration 024: admin audit log
--
-- Every call to an /api/admin/* endpoint writes one row. Lets us answer
-- "who touched what, when, and did it succeed?" after the fact. Fire-and-
-- forget from the route handler so audit failures don't break ops.
--
-- Payload is stored as a hash (never raw) — audit trail integrity without
-- putting secret-laden bodies in the DB.
--
-- Apply manually in the Supabase SQL editor.

CREATE TABLE IF NOT EXISTS admin_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint TEXT NOT NULL,
  -- Best-effort attribution: what kind of secret was used if known.
  secret_type TEXT,              -- 'admin_api' | 'cron' | 'unknown' | null
  ip TEXT,
  user_agent TEXT,
  payload_hash TEXT,             -- sha-256 of the JSON body
  result_status INT NOT NULL,
  error TEXT,
  request_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Query pattern: "show me the last N admin calls" — index by created_at desc.
CREATE INDEX IF NOT EXISTS idx_admin_audit_log_created
  ON admin_audit_log (created_at DESC);

-- Query pattern: "show me all calls to a specific endpoint" — index by endpoint.
CREATE INDEX IF NOT EXISTS idx_admin_audit_log_endpoint
  ON admin_audit_log (endpoint, created_at DESC);

-- RLS: service role writes, no one else. No public reads.
ALTER TABLE admin_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_audit_service_only_write" ON admin_audit_log;
CREATE POLICY "admin_audit_service_only_write"
  ON admin_audit_log
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

COMMENT ON TABLE admin_audit_log IS
  'One row per /api/admin/* call. Payload stored as SHA-256 hash; never raw.';
