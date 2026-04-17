-- Track on-chain settlement status on barter offers so failed settlements are
-- visible (rather than log-and-swallow) and can be retried out-of-band.
--
-- The DB swap (`execute_barter_swap`) is authoritative for gameplay, but the
-- on-chain NFT transfers are best-effort today. With these columns we can
-- surface failures to the frontend, run an admin retry, and audit sync drift.

ALTER TABLE open_barter_offers
  ADD COLUMN IF NOT EXISTS on_chain_status TEXT
    CHECK (on_chain_status IS NULL OR on_chain_status IN ('pending', 'settled', 'failed')),
  ADD COLUMN IF NOT EXISTS on_chain_tx_hashes TEXT[],
  ADD COLUMN IF NOT EXISTS on_chain_error TEXT,
  ADD COLUMN IF NOT EXISTS on_chain_settled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS on_chain_attempt_count INTEGER NOT NULL DEFAULT 0;

-- Partial index so the retry sweeper can find failed settlements cheaply.
CREATE INDEX IF NOT EXISTS idx_open_barter_on_chain_failed
  ON open_barter_offers(on_chain_status)
  WHERE on_chain_status = 'failed';
