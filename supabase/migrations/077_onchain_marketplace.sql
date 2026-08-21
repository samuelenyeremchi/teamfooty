-- Migration 077: settle marketplace trades from the chain, not into it
--
-- ── The inversion ──
--
-- Buying used to be database-first: `execute_card_purchase` moved
-- ownership and debited a balance, then a backend job made the chain
-- agree by calling owner-only `adminTransfer` on the cards contract.
--
-- That function is gone. It could move any holder's cards without
-- their approval, which is not a power a game should have over
-- something it tells people they own. Its removal took with it the
-- only mechanism by which the server could move a card at all.
--
-- So the order flips. The buyer signs `TeamFootyMarket.buy`, which
-- moves the card and splits the USDG atomically, and the database
-- records what happened. This is the better arrangement regardless:
-- under the old scheme the DB could commit a trade the chain then
-- refused, and the two sat out of step until someone noticed. Now
-- there is one event and one record of it.
--
-- ── What this migration adds ──
--
--   player_cards.chain_listing_id   which on-chain listing a card is
--                                   offered under
--   trades.settlement_tx_hash       the sale, claimed exactly once
--   settle_onchain_purchase()       record a verified sale
--
-- Apply manually in the Supabase SQL editor, after 076.

-- =====================================================================
-- 1. Listings carry their on-chain id
-- =====================================================================
--
-- `is_listed` and `list_price` describe the app's view of an offer.
-- The contract has its own listing ids, and settlement needs to know
-- which one a card is offered under — the `Sold` event identifies the
-- sale by listing id and nothing else.
--
-- NULL means "listed in the app but not on-chain", which is the state
-- every pre-existing listing is in. Those cannot be bought under the
-- new flow, and that is correct: there is nothing on-chain to buy.

ALTER TABLE player_cards ADD COLUMN IF NOT EXISTS chain_listing_id BIGINT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_player_cards_chain_listing
  ON player_cards (chain_listing_id)
  WHERE chain_listing_id IS NOT NULL;

COMMENT ON COLUMN player_cards.chain_listing_id IS
  'TeamFootyMarket listing id backing this offer. NULL = listed in the app only, which cannot be bought — there is nothing on-chain to fill. Unique: one listing id backs one card.';

-- =====================================================================
-- 2. One sale, one settlement
-- =====================================================================
--
-- The same reasoning as pack payments (076). A settlement transaction
-- is a genuinely valid sale every time its receipt is read; only our
-- own records can say it has already been counted. Without this, a
-- replayed hash moves the card again — this time from whoever owns it
-- now.

ALTER TABLE trades ADD COLUMN IF NOT EXISTS settlement_tx_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_trades_settlement_tx_once
  ON trades (settlement_tx_hash)
  WHERE settlement_tx_hash IS NOT NULL;

COMMENT ON COLUMN trades.settlement_tx_hash IS
  'The TeamFootyMarket.buy transaction that settled this trade. Globally unique: a sale is recorded once.';

-- =====================================================================
-- 3. settle_onchain_purchase
-- =====================================================================
--
-- Called only after the caller has verified the `Sold` event on-chain
-- (src/lib/chain-market.ts). This does the database half: move the
-- card, clear the listing, write the trade.
--
-- Deliberately NOT a copy of execute_card_purchase. That function also
-- debited an in-app balance and checked the buyer could afford it —
-- both meaningless now. The money moved on-chain, under the buyer's own
-- signature, before this function was reached. Re-checking affordability
-- here could only produce a state where the buyer has paid and does not
-- have the card.
--
-- What it DOES still check is that the card is where we thought it was.
-- If the seller in our record isn't the seller the chain sold for, our
-- record is stale and writing to it would corrupt it.

CREATE OR REPLACE FUNCTION settle_onchain_purchase(
  p_buyer_id     UUID,
  p_card_id      UUID,
  p_listing_id   BIGINT,
  p_price        NUMERIC,
  p_tx_hash      TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_card      player_cards%ROWTYPE;
  v_trade_id  UUID;
BEGIN
  SELECT * INTO v_card
    FROM player_cards
   WHERE id = p_card_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'CARD_NOT_FOUND');
  END IF;

  -- Already settled by a concurrent request, or by a retry of this one.
  -- Reported as success with a flag rather than as an error: the buyer's
  -- desired state has been reached, and a retry should not look broken.
  IF v_card.owner_id = p_buyer_id THEN
    SELECT id INTO v_trade_id
      FROM trades
     WHERE settlement_tx_hash = p_tx_hash
     LIMIT 1;
    RETURN jsonb_build_object(
      'success', true, 'already_settled', true, 'trade_id', v_trade_id
    );
  END IF;

  IF v_card.chain_listing_id IS DISTINCT FROM p_listing_id THEN
    RETURN jsonb_build_object(
      'success', false, 'code', 'LISTING_MISMATCH',
      'expected', v_card.chain_listing_id, 'got', p_listing_id
    );
  END IF;

  -- Write the trade first. Its unique index on the tx hash is what makes
  -- two concurrent settlements of the same sale resolve to one — and
  -- doing it before the ownership move means the loser of that race
  -- fails before touching the card.
  BEGIN
    INSERT INTO trades (card_id, seller_id, buyer_id, price, traded_at, on_chain_status, settlement_tx_hash)
    VALUES (p_card_id, v_card.owner_id, p_buyer_id, p_price, NOW(), 'settled', p_tx_hash)
    RETURNING id INTO v_trade_id;
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('success', false, 'code', 'TX_ALREADY_SETTLED');
  END;

  UPDATE player_cards
     SET owner_id           = p_buyer_id,
         is_listed          = FALSE,
         list_price         = NULL,
         list_expires_at    = NULL,
         chain_listing_id   = NULL,
         acquisition_price  = p_price,
         acquired_at        = NOW()
   WHERE id = p_card_id;

  RETURN jsonb_build_object(
    'success', true,
    'already_settled', false,
    'trade_id', v_trade_id,
    'seller_id', v_card.owner_id,
    'player_id', v_card.player_id
  );
END $$;

COMMENT ON FUNCTION settle_onchain_purchase(UUID, UUID, BIGINT, NUMERIC, TEXT) IS
  'Record a marketplace sale that already happened on-chain. Does not check affordability — the buyer paid under their own signature before this ran, and refusing here could only strand a paid-for card. Idempotent: a retry of an already-settled sale reports success.';

REVOKE EXECUTE ON FUNCTION settle_onchain_purchase(UUID, UUID, BIGINT, NUMERIC, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION settle_onchain_purchase(UUID, UUID, BIGINT, NUMERIC, TEXT) FROM anon;
REVOKE EXECUTE ON FUNCTION settle_onchain_purchase(UUID, UUID, BIGINT, NUMERIC, TEXT) FROM authenticated;
GRANT  EXECUTE ON FUNCTION settle_onchain_purchase(UUID, UUID, BIGINT, NUMERIC, TEXT) TO service_role;

-- =====================================================================
-- 4. Retire the stranded listings
-- =====================================================================
--
-- Listings created under the old flow have no chain_listing_id, so
-- nothing on-chain backs them and no buyer can fill them. Left
-- standing they are shopfront for cards that cannot be sold.
--
-- Un-listed rather than deleted: the card is untouched and its owner
-- can re-list it through the new flow, which will actually work.

UPDATE player_cards
   SET is_listed = FALSE, list_price = NULL, list_expires_at = NULL
 WHERE is_listed = TRUE AND chain_listing_id IS NULL;

-- =====================================================================
-- 5. on_chain_status vocabulary
-- =====================================================================
--
-- 'pending_escrow' (074) marked trades committed in the database while
-- the chain leg was impossible. 'settled' is the new normal: the chain
-- leg happened first and the database is recording it.

COMMENT ON COLUMN trades.on_chain_status IS
  'settled = the sale happened on-chain and this row records it (the current flow). pending_escrow = a legacy trade committed in the DB while no on-chain path existed; those are ahead of the chain and cannot be reconciled automatically. pending/failed are from the retired admin-transfer era.';
