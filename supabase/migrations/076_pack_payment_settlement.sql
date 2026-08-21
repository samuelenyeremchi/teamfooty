-- Migration 076: settle pack purchases against a real payment
--
-- 073 built the reservation side: pack_purchases, the once-per-account
-- and once-per-week partial indexes, and the row-locked booster slot.
-- What it left open is the half that touches money — proving a payment
-- happened, and making sure one payment buys one pack.
--
-- ── The three holes 073 left ──
--
-- 1. payment_tx_hash had no uniqueness. A buyer who paid once could
--    quote the same hash at every SKU and take the whole shop for five
--    dollars. Verification alone cannot catch this: the transaction is
--    genuinely valid every time it is checked. Only the database can
--    say "that payment is already spent."
--
-- 2. A pending purchase blocked its own retry. The once-per-account
--    index excludes only 'refunded', so a buyer who opened a checkout
--    and closed the tab held their starter-pack slot forever. Now
--    'expired' and 'failed' free the slot too, and a stale pending row
--    can be expired on a timer.
--
-- 3. Nothing moved a row from pending to paid atomically. Verifying the
--    payment and then updating in a second statement leaves a window
--    where two concurrent claims both verify and both mint.
--
-- Apply manually in the Supabase SQL editor, after 075.
--
-- Every COMMENT / REVOKE / GRANT names its argument list. An
-- unqualified function name is ambiguous the moment a second overload
-- exists, which is how 071 broke on first run.

-- =====================================================================
-- 1. Status vocabulary
-- =====================================================================
--
-- 'expired' joins the set: a checkout that was opened and abandoned is
-- neither a failure nor a refund, and conflating it with either loses
-- the ability to tell an abandoned cart from a broken payment.

ALTER TABLE pack_purchases DROP CONSTRAINT IF EXISTS pack_purchases_status_check;
ALTER TABLE pack_purchases
  ADD CONSTRAINT pack_purchases_status_check
  CHECK (status IN ('pending', 'paid', 'minted', 'failed', 'refunded', 'expired'));

COMMENT ON COLUMN pack_purchases.status IS
  'pending → paid → minted is the happy path. failed = payment attempted and rejected; expired = checkout abandoned; refunded = money returned. The last three all free the user''s slot for this SKU.';

-- =====================================================================
-- 2. One payment, one pack
-- =====================================================================
--
-- The single most important constraint in the file. Without it,
-- verification passes on a replayed hash every time — the transaction
-- really did happen, it really did pay the treasury, and it really was
-- sent by this buyer. Spent-ness is a fact about our records, not
-- about the chain.

CREATE UNIQUE INDEX IF NOT EXISTS idx_pack_purchases_tx_once
  ON pack_purchases (payment_tx_hash)
  WHERE payment_tx_hash IS NOT NULL;

COMMENT ON COLUMN pack_purchases.payment_tx_hash IS
  'The USDG transfer that paid for this pack. Globally unique: a payment can be spent once. Set only by settle_pack_purchase, which claims it and flips the status in the same statement.';

-- =====================================================================
-- 3. Slot-freeing statuses
-- =====================================================================
--
-- Rebuilt to exclude every terminal-but-unsuccessful status, so an
-- abandoned or failed checkout doesn't cost the buyer their one
-- Starter Pack forever.

DROP INDEX IF EXISTS idx_pack_purchases_once_per_user;
CREATE UNIQUE INDEX idx_pack_purchases_once_per_user
  ON pack_purchases (user_id, sku)
  WHERE sku IN ('starter', 'ucl')
    AND status NOT IN ('refunded', 'failed', 'expired');

DROP INDEX IF EXISTS idx_pack_purchases_booster_per_week;
CREATE UNIQUE INDEX idx_pack_purchases_booster_per_week
  ON pack_purchases (user_id, week_key)
  WHERE sku = 'transfer'
    AND status NOT IN ('refunded', 'failed', 'expired');

-- =====================================================================
-- 4. reserve_pack_purchase
-- =====================================================================
--
-- Issues a quote. Idempotent on purpose: a buyer who reloads the
-- checkout gets the SAME pending row back rather than a unique
-- violation. Anything else means the second page load looks like
-- "you already own this pack".

CREATE OR REPLACE FUNCTION reserve_pack_purchase(
  p_user_id UUID,
  p_sku     TEXT,
  p_price   NUMERIC
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing pack_purchases%ROWTYPE;
  v_id       UUID;
BEGIN
  IF p_sku NOT IN ('starter', 'ucl') THEN
    -- The Transfer Booster is capped and goes through
    -- claim_booster_slot, which has to lock the week's supply row.
    RETURN jsonb_build_object('ok', false, 'code', 'WRONG_RESERVATION_PATH');
  END IF;

  SELECT * INTO v_existing
    FROM pack_purchases
   WHERE user_id = p_user_id
     AND sku = p_sku
     AND status NOT IN ('refunded', 'failed', 'expired')
   ORDER BY created_at DESC
   LIMIT 1
     FOR UPDATE;

  IF FOUND THEN
    IF v_existing.status = 'pending' THEN
      -- Same checkout, resumed. Re-quote at the current price so a
      -- price change isn't dodged by leaving a tab open.
      UPDATE pack_purchases SET price_usdg = p_price WHERE id = v_existing.id;
      RETURN jsonb_build_object(
        'ok', true, 'purchaseId', v_existing.id, 'resumed', true, 'price', p_price
      );
    END IF;
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_OWNED', 'status', v_existing.status);
  END IF;

  BEGIN
    INSERT INTO pack_purchases (user_id, sku, price_usdg, status)
    VALUES (p_user_id, p_sku, p_price, 'pending')
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    -- Lost a race with a concurrent reservation. The other one won and
    -- its row is the buyer's quote.
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_OWNED');
  END;

  RETURN jsonb_build_object('ok', true, 'purchaseId', v_id, 'resumed', false, 'price', p_price);
END $$;

COMMENT ON FUNCTION reserve_pack_purchase(UUID, TEXT, NUMERIC) IS
  'Quote a once-per-account pack. Returns the existing pending row if the buyer already has one, so reloading a checkout is not an error. Capped SKUs go through claim_booster_slot instead.';

REVOKE EXECUTE ON FUNCTION reserve_pack_purchase(UUID, TEXT, NUMERIC) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION reserve_pack_purchase(UUID, TEXT, NUMERIC) FROM anon;
REVOKE EXECUTE ON FUNCTION reserve_pack_purchase(UUID, TEXT, NUMERIC) FROM authenticated;
GRANT  EXECUTE ON FUNCTION reserve_pack_purchase(UUID, TEXT, NUMERIC) TO service_role;

-- =====================================================================
-- 5. settle_pack_purchase
-- =====================================================================
--
-- Claims the payment hash and flips pending → paid in one statement.
--
-- The caller has already verified the transaction on-chain. That check
-- is necessary and not sufficient: two concurrent claims quoting the
-- same hash both pass it, because the chain says yes both times. The
-- unique index below is what makes the second one lose.
--
-- Note the WHERE status = 'pending'. A purchase already settled cannot
-- be settled again, so a retried request returns ALREADY_SETTLED rather
-- than minting a second pack.

CREATE OR REPLACE FUNCTION settle_pack_purchase(
  p_purchase_id UUID,
  p_tx_hash     TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status TEXT;
  v_owner  UUID;
BEGIN
  SELECT status, user_id INTO v_status, v_owner
    FROM pack_purchases
   WHERE id = p_purchase_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;

  IF v_status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_SETTLED', 'status', v_status);
  END IF;

  BEGIN
    UPDATE pack_purchases
       SET status = 'paid',
           payment_tx_hash = p_tx_hash
     WHERE id = p_purchase_id
       AND status = 'pending';
  EXCEPTION WHEN unique_violation THEN
    -- That payment already bought something. Verification could not
    -- have caught this: the transaction is genuinely valid.
    RETURN jsonb_build_object('ok', false, 'code', 'TX_ALREADY_SPENT');
  END;

  RETURN jsonb_build_object('ok', true, 'userId', v_owner);
END $$;

COMMENT ON FUNCTION settle_pack_purchase(UUID, TEXT) IS
  'Claim a verified payment hash and mark the purchase paid, atomically. Returns TX_ALREADY_SPENT when the hash has bought a pack before — the one replay the on-chain check cannot detect.';

REVOKE EXECUTE ON FUNCTION settle_pack_purchase(UUID, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION settle_pack_purchase(UUID, TEXT) FROM anon;
REVOKE EXECUTE ON FUNCTION settle_pack_purchase(UUID, TEXT) FROM authenticated;
GRANT  EXECUTE ON FUNCTION settle_pack_purchase(UUID, TEXT) TO service_role;

-- =====================================================================
-- 6. mark_pack_minted
-- =====================================================================

CREATE OR REPLACE FUNCTION mark_pack_minted(
  p_purchase_id UUID,
  p_mint_tx     TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE pack_purchases
     SET status = 'minted', mint_tx_hash = p_mint_tx
   WHERE id = p_purchase_id AND status = 'paid';
  RETURN FOUND;
END $$;

COMMENT ON FUNCTION mark_pack_minted(UUID, TEXT) IS
  'Close out a paid purchase once its cards exist. Only moves paid → minted, so it cannot resurrect a refunded or failed row.';

REVOKE EXECUTE ON FUNCTION mark_pack_minted(UUID, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION mark_pack_minted(UUID, TEXT) FROM anon;
REVOKE EXECUTE ON FUNCTION mark_pack_minted(UUID, TEXT) FROM authenticated;
GRANT  EXECUTE ON FUNCTION mark_pack_minted(UUID, TEXT) TO service_role;

-- =====================================================================
-- 7. expire_stale_pack_purchases
-- =====================================================================
--
-- Sweeps abandoned checkouts. Two things depend on it: a buyer getting
-- their once-per-account slot back, and the Transfer Booster's weekly
-- supply not leaking to people who opened a checkout and wandered off.
--
-- Booster slots are returned to the week here rather than left to
-- release_booster_slot, which only handles one purchase at a time.

CREATE OR REPLACE FUNCTION expire_stale_pack_purchases(p_older_than INTERVAL DEFAULT '30 minutes')
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row   RECORD;
  v_count INTEGER := 0;
BEGIN
  FOR v_row IN
    SELECT id, week_key
      FROM pack_purchases
     WHERE status = 'pending'
       AND created_at < NOW() - p_older_than
       FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE pack_purchases SET status = 'expired' WHERE id = v_row.id;

    IF v_row.week_key IS NOT NULL THEN
      UPDATE booster_weeks
         SET claimed = GREATEST(0, claimed - 1)
       WHERE week_key = v_row.week_key;
    END IF;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END $$;

COMMENT ON FUNCTION expire_stale_pack_purchases(INTERVAL) IS
  'Expire abandoned checkouts and return any booster slots they held. SKIP LOCKED so a sweep never blocks a live checkout.';

REVOKE EXECUTE ON FUNCTION expire_stale_pack_purchases(INTERVAL) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION expire_stale_pack_purchases(INTERVAL) FROM anon;
REVOKE EXECUTE ON FUNCTION expire_stale_pack_purchases(INTERVAL) FROM authenticated;
GRANT  EXECUTE ON FUNCTION expire_stale_pack_purchases(INTERVAL) TO service_role;

-- =====================================================================
-- 8. has_claimed_pack is no longer the gate
-- =====================================================================
--
-- The free-pack era used users.has_claimed_pack as the one-per-account
-- check. Entitlement now lives in pack_purchases, where it is per-SKU
-- and enforced by an index. The column stays — it records that a user
-- came through the free-claim era — but nothing should read it as
-- permission to issue a pack.

COMMENT ON COLUMN users.has_claimed_pack IS
  'Historical: true for accounts that took a free pack before packs were sold. NOT an entitlement check — pack ownership is pack_purchases, gated by idx_pack_purchases_once_per_user.';
