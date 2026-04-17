-- Migration 022: Fix execute_barter_swap (missing from 017's uuid-cast sweep) and
-- surface a useful error when the ownership check fails.
--
-- Two issues being addressed:
--   1. The function compares `player_cards.owner_id` (uuid) with `p_giver_id`
--      / `p_receiver_id` (text) without explicit casts, same bug 017 fixed
--      across the other RPCs. Depending on the Postgres version this either
--      errors out or mis-evaluates.
--   2. The previous NOT_OWNER error returned only the card id, with no hint
--      about which user was checked or who actually owns the card — making
--      stale-counter scenarios (proposer sold a card between counter and
--      accept) impossible to diagnose from the frontend.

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
    IF v_card.owner_id <> p_giver_id::uuid THEN
      RETURN jsonb_build_object(
        'error', format('Card %s not owned by expected giver (expected %s, actual owner %s)',
          cid, p_giver_id, v_card.owner_id),
        'code', 'NOT_OWNER',
        'card_id', cid,
        'expected_owner', p_giver_id,
        'actual_owner', v_card.owner_id
      );
    END IF;
  END LOOP;

  -- Verify receiver owns all receive cards
  FOR cid IN SELECT unnest(p_receive_card_ids) LOOP
    SELECT id, owner_id INTO v_card FROM player_cards WHERE id = cid::uuid FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', format('Card %s not found', cid), 'code', 'CARD_NOT_FOUND');
    END IF;
    IF v_card.owner_id <> p_receiver_id::uuid THEN
      RETURN jsonb_build_object(
        'error', format('Card %s not owned by expected receiver (expected %s, actual owner %s)',
          cid, p_receiver_id, v_card.owner_id),
        'code', 'NOT_OWNER',
        'card_id', cid,
        'expected_owner', p_receiver_id,
        'actual_owner', v_card.owner_id
      );
    END IF;
  END LOOP;

  -- Transfer give cards → receiver
  UPDATE player_cards
     SET owner_id = p_receiver_id::uuid, acquired_at = now(), is_listed = false, list_price = null
   WHERE id = ANY(SELECT unnest(p_give_card_ids)::uuid);

  -- Transfer receive cards → giver
  UPDATE player_cards
     SET owner_id = p_giver_id::uuid, acquired_at = now(), is_listed = false, list_price = null
   WHERE id = ANY(SELECT unnest(p_receive_card_ids)::uuid);

  -- Mark barter as accepted
  UPDATE open_barter_offers SET status = 'accepted' WHERE id = p_offer_id::uuid;

  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE EXECUTE ON FUNCTION execute_barter_swap FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_barter_swap TO service_role;
