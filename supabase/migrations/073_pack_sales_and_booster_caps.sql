-- Migration 073: pack purchases, weekly booster supply, player releases
--
-- Three related things the all-paid economy needs, all of which have to
-- be safe under concurrency because they now guard real money.
--
--   1. pack_purchases   — one row per pack sold. Enforces
--                         once-per-account SKUs and gives the weekly
--                         cap something to count.
--   2. booster_weeks    — per-week supply for the Thursday Transfer
--                         Booster drop, decremented atomically.
--   3. player_releases  — which players are in circulation, so pack
--                         pools can be filtered by release wave.
--
-- ── Why the cap needs a row lock ──
--
-- The Transfer Booster is capped at roughly 10% of active users and
-- drops at a known moment. If the cap is 340 and 2,000 people press buy
-- in the same second, a naive check-then-insert oversells. That used to
-- mean adjusting a number; with USDG it means refunding strangers.
--
-- `claim_booster_slot` takes the week's row FOR UPDATE, so concurrent
-- buyers serialise on it and the 341st caller is told there is nothing
-- left rather than being sold a pack that doesn't exist.
--
-- Apply manually in the Supabase SQL editor, after 072.
--
-- Every COMMENT / REVOKE / GRANT below names its argument list. An
-- unqualified function name is ambiguous the moment a second overload
-- exists, which is how 071 broke on first run.

-- =====================================================================
-- 1. pack_purchases
-- =====================================================================

CREATE TABLE IF NOT EXISTS pack_purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sku TEXT NOT NULL CHECK (sku IN ('starter', 'ucl', 'transfer')),
  -- Price paid, in USDG. Recorded per purchase rather than read from
  -- config at settlement time: prices change, and a receipt should say
  -- what was actually charged.
  price_usdg NUMERIC(12, 2) NOT NULL CHECK (price_usdg >= 0),
  -- ISO week key ('2026-W34') for capped SKUs; NULL for uncapped ones.
  week_key TEXT,
  -- On-chain payment reference. NULL while the purchase is pending.
  payment_tx_hash TEXT,
  -- Mint reference for the cards issued. NULL until the mint lands.
  mint_tx_hash TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'minted', 'failed', 'refunded')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pack_purchases_user ON pack_purchases (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pack_purchases_week ON pack_purchases (week_key) WHERE week_key IS NOT NULL;

-- Once-per-account SKUs, enforced in the database rather than by an
-- application check. A partial unique index is the only version of this
-- rule that survives two concurrent requests.
--
-- Refunded purchases are excluded so a refund genuinely frees the slot.
CREATE UNIQUE INDEX IF NOT EXISTS idx_pack_purchases_once_per_user
  ON pack_purchases (user_id, sku)
  WHERE sku IN ('starter', 'ucl') AND status <> 'refunded';

-- One Transfer Booster per user per week, same reasoning.
CREATE UNIQUE INDEX IF NOT EXISTS idx_pack_purchases_booster_per_week
  ON pack_purchases (user_id, week_key)
  WHERE sku = 'transfer' AND status <> 'refunded';

COMMENT ON TABLE pack_purchases IS
  'One row per pack sold. Uniqueness rules live in partial indexes so they hold under concurrency; application-level checks would not.';

-- =====================================================================
-- 2. booster_weeks
-- =====================================================================

CREATE TABLE IF NOT EXISTS booster_weeks (
  -- ISO week key, e.g. '2026-W34'.
  week_key TEXT PRIMARY KEY,
  -- Supply for this week, fixed when the drop opens.
  total_supply INTEGER NOT NULL CHECK (total_supply >= 0),
  claimed INTEGER NOT NULL DEFAULT 0 CHECK (claimed >= 0),
  -- Active-user count the supply was derived from. Kept for auditing a
  -- week's cap after the fact.
  active_users_snapshot INTEGER,
  opens_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT booster_weeks_not_oversold CHECK (claimed <= total_supply)
);

COMMENT ON TABLE booster_weeks IS
  'Per-week Transfer Booster supply. claimed is only ever moved by claim_booster_slot, which holds a row lock — see the CHECK that makes overselling a constraint violation rather than a silent overshoot.';

-- =====================================================================
-- 3. player_releases
-- =====================================================================

CREATE TABLE IF NOT EXISTS player_releases (
  -- Matches Player.id in the TS seed.
  player_id TEXT PRIMARY KEY,
  -- Wave 0 is the launch pool; later waves enter via Transfer Boosters.
  wave INTEGER NOT NULL DEFAULT 0 CHECK (wave >= 0),
  released_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_player_releases_wave ON player_releases (wave);

COMMENT ON TABLE player_releases IS
  'Players currently in circulation. An EMPTY table means release tracking is not configured, and the pack generator treats everything as released — see filterPoolForSku. Once any row exists, only listed players can appear in packs.';

-- =====================================================================
-- 4. claim_booster_slot
-- =====================================================================

CREATE OR REPLACE FUNCTION claim_booster_slot(
  p_user_id  UUID,
  p_week_key TEXT,
  p_price    NUMERIC
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total     INTEGER;
  v_claimed   INTEGER;
  v_purchase  UUID;
BEGIN
  -- Lock the week first. Every concurrent buyer queues here, which is
  -- the whole point — the alternative is two requests both reading
  -- "339 claimed" and both selling the 340th pack.
  SELECT total_supply, claimed
    INTO v_total, v_claimed
    FROM booster_weeks
   WHERE week_key = p_week_key
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'WEEK_NOT_OPEN');
  END IF;

  IF v_claimed >= v_total THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SOLD_OUT',
                              'total', v_total, 'claimed', v_claimed);
  END IF;

  -- Insert first: the partial unique index is what enforces one booster
  -- per user per week, and letting it raise here means we haven't
  -- consumed a slot for a purchase that was never going to be allowed.
  BEGIN
    INSERT INTO pack_purchases (user_id, sku, price_usdg, week_key, status)
    VALUES (p_user_id, 'transfer', p_price, p_week_key, 'pending')
    RETURNING id INTO v_purchase;
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_CLAIMED_THIS_WEEK');
  END;

  UPDATE booster_weeks
     SET claimed = claimed + 1
   WHERE week_key = p_week_key;

  RETURN jsonb_build_object(
    'ok', true,
    'purchaseId', v_purchase,
    'remaining', v_total - v_claimed - 1
  );
END $$;

COMMENT ON FUNCTION claim_booster_slot(UUID, TEXT, NUMERIC) IS
  'Reserve one Transfer Booster slot for a user in a given week. Row-locks the week so concurrent buyers cannot oversell. Returns a pending pack_purchases row; the caller settles payment and flips status.';

REVOKE EXECUTE ON FUNCTION claim_booster_slot(UUID, TEXT, NUMERIC) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION claim_booster_slot(UUID, TEXT, NUMERIC) FROM anon;
REVOKE EXECUTE ON FUNCTION claim_booster_slot(UUID, TEXT, NUMERIC) FROM authenticated;
GRANT  EXECUTE ON FUNCTION claim_booster_slot(UUID, TEXT, NUMERIC) TO service_role;

-- =====================================================================
-- 5. release_booster_slot
-- =====================================================================
--
-- Payment can fail after a slot is reserved. Without this the slot is
-- lost for the week — the cap is scarce by design, so leaking slots to
-- abandoned checkouts would shrink a drop for no reason.

CREATE OR REPLACE FUNCTION release_booster_slot(p_purchase_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_week TEXT;
BEGIN
  SELECT week_key INTO v_week
    FROM pack_purchases
   WHERE id = p_purchase_id AND status = 'pending'
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  UPDATE pack_purchases SET status = 'failed' WHERE id = p_purchase_id;

  IF v_week IS NOT NULL THEN
    UPDATE booster_weeks
       SET claimed = GREATEST(0, claimed - 1)
     WHERE week_key = v_week;
  END IF;

  RETURN TRUE;
END $$;

COMMENT ON FUNCTION release_booster_slot(UUID) IS
  'Return an unpaid booster slot to the pool. Called when payment fails or a checkout is abandoned.';

REVOKE EXECUTE ON FUNCTION release_booster_slot(UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION release_booster_slot(UUID) FROM anon;
REVOKE EXECUTE ON FUNCTION release_booster_slot(UUID) FROM authenticated;
GRANT  EXECUTE ON FUNCTION release_booster_slot(UUID) TO service_role;

-- =====================================================================
-- 6. RLS
-- =====================================================================

ALTER TABLE pack_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE booster_weeks  ENABLE ROW LEVEL SECURITY;
ALTER TABLE player_releases ENABLE ROW LEVEL SECURITY;

-- Booster supply and the release list are public information — showing
-- "142 of 340 left" is the point of a scarce drop.
DROP POLICY IF EXISTS "booster weeks are public" ON booster_weeks;
CREATE POLICY "booster weeks are public" ON booster_weeks FOR SELECT USING (true);

DROP POLICY IF EXISTS "releases are public" ON player_releases;
CREATE POLICY "releases are public" ON player_releases FOR SELECT USING (true);

-- Purchases are not. No policy is created, so only the service role
-- reaches them.
