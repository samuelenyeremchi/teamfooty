-- Migration 016: Atomic barter swap + burn cleanup + trades FK cascade

-- ======================================
-- 1. ATOMIC BARTER SWAP
-- Transfers multiple cards between two parties in a single transaction.
-- Used by accept-open-barter and accept-counter actions.
-- ======================================

CREATE OR REPLACE FUNCTION execute_barter_swap(
  p_give_card_ids   text[],    -- card IDs moving from giver to receiver
  p_receive_card_ids text[],   -- card IDs moving from receiver to giver
  p_giver_id        text,      -- user giving p_give_card_ids
  p_receiver_id     text,      -- user giving p_receive_card_ids
  p_offer_id        text       -- barter offer to mark as accepted
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card record;
  cid text;
BEGIN
  -- Verify giver owns all give cards
  FOR cid IN SELECT unnest(p_give_card_ids) LOOP
    SELECT id, owner_id INTO v_card FROM player_cards WHERE id = cid::uuid FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', format('Card %s not found', cid), 'code', 'CARD_NOT_FOUND');
    END IF;
    IF v_card.owner_id <> p_giver_id THEN
      RETURN jsonb_build_object('error', format('Card %s not owned by giver', cid), 'code', 'NOT_OWNER');
    END IF;
  END LOOP;

  -- Verify receiver owns all receive cards
  FOR cid IN SELECT unnest(p_receive_card_ids) LOOP
    SELECT id, owner_id INTO v_card FROM player_cards WHERE id = cid::uuid FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', format('Card %s not found', cid), 'code', 'CARD_NOT_FOUND');
    END IF;
    IF v_card.owner_id <> p_receiver_id THEN
      RETURN jsonb_build_object('error', format('Card %s not owned by receiver', cid), 'code', 'NOT_OWNER');
    END IF;
  END LOOP;

  -- Transfer give cards → receiver
  UPDATE player_cards
     SET owner_id = p_receiver_id, acquired_at = now(), is_listed = false, list_price = null
   WHERE id = ANY(SELECT unnest(p_give_card_ids)::uuid);

  -- Transfer receive cards → giver
  UPDATE player_cards
     SET owner_id = p_giver_id, acquired_at = now(), is_listed = false, list_price = null
   WHERE id = ANY(SELECT unnest(p_receive_card_ids)::uuid);

  -- Mark barter as accepted
  UPDATE open_barter_offers SET status = 'accepted' WHERE id = p_offer_id::uuid;

  RETURN jsonb_build_object('success', true);
END;
$$;

-- ======================================
-- 2. ATOMIC BURN CLEANUP
-- Clears all FK references to a set of card IDs before deletion.
-- ======================================

CREATE OR REPLACE FUNCTION cleanup_card_refs(p_card_ids text[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  cid uuid;
  col text;
  slot_columns text[] := ARRAY[
    'gk_card_id','def1_card_id','def2_card_id','def3_card_id','def4_card_id',
    'mid1_card_id','mid2_card_id','mid3_card_id','mid4_card_id',
    'fwd1_card_id','fwd2_card_id','fwd3_card_id',
    'bench1_card_id','bench2_card_id','bench3_card_id','captain_card_id'
  ];
BEGIN
  FOREACH cid IN ARRAY (SELECT array_agg(unnest::uuid) FROM unnest(p_card_ids)) LOOP
    -- Clear squad slot references
    FOREACH col IN ARRAY slot_columns LOOP
      EXECUTE format('UPDATE squads SET %I = NULL WHERE %I = $1', col, col) USING cid;
    END LOOP;

    -- Delete trade references
    DELETE FROM trades WHERE card_id = cid;

    -- Delete offer references (may not exist)
    DELETE FROM offers WHERE card_id = cid;

    -- Delete legacy barter offer cards
    BEGIN
      DELETE FROM barter_offer_cards WHERE card_id = cid;
    EXCEPTION WHEN undefined_table THEN
      -- Table may not exist in all environments
    END;
  END LOOP;
END;
$$;

-- ======================================
-- 3. ADD ON DELETE CASCADE TO TRADES FKs
-- Prevents orphaned trade records when users/cards are deleted.
-- ======================================

-- Drop existing constraints and re-add with CASCADE
DO $$
BEGIN
  -- trades.card_id
  IF EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'trades_card_id_fkey') THEN
    ALTER TABLE trades DROP CONSTRAINT trades_card_id_fkey;
  END IF;
  ALTER TABLE trades ADD CONSTRAINT trades_card_id_fkey
    FOREIGN KEY (card_id) REFERENCES player_cards(id) ON DELETE CASCADE;

  -- trades.seller_id
  IF EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'trades_seller_id_fkey') THEN
    ALTER TABLE trades DROP CONSTRAINT trades_seller_id_fkey;
  END IF;
  ALTER TABLE trades ADD CONSTRAINT trades_seller_id_fkey
    FOREIGN KEY (seller_id) REFERENCES users(id) ON DELETE CASCADE;

  -- trades.buyer_id
  IF EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'trades_buyer_id_fkey') THEN
    ALTER TABLE trades DROP CONSTRAINT trades_buyer_id_fkey;
  END IF;
  ALTER TABLE trades ADD CONSTRAINT trades_buyer_id_fkey
    FOREIGN KEY (buyer_id) REFERENCES users(id) ON DELETE CASCADE;
END $$;

-- Grant execute
REVOKE EXECUTE ON FUNCTION execute_barter_swap FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION cleanup_card_refs FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_barter_swap TO service_role;
GRANT EXECUTE ON FUNCTION cleanup_card_refs TO service_role;
