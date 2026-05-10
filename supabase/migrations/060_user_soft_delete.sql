-- Migration 060: soft-delete columns on users
--
-- Self-serve account deletion lands in /settings via DELETE
-- /api/user/account. Two columns make the flow tractable without
-- touching every privy_id lookup site:
--
--   deleted_at         — NULL until the user requests deletion;
--                         timestamp set when their account is wiped.
--                         Marker for admin queries + downstream
--                         clean-up jobs.
--
--   deleted_privy_id   — preserves the original Privy id for audit
--                         (support cases, regulatory queries, etc.)
--                         after privy_id itself rotates to a
--                         sentinel.
--
-- The deletion strategy: rotate users.privy_id to 'deleted:<uuid>'
-- so existing eq("privy_id", X) lookups across the codebase
-- naturally return zero rows for the deleted user (no widespread
-- filter migration needed). The original Privy id moves to
-- deleted_privy_id so support can still trace requests. PII columns
-- (display_name, wallet_address, avatar_url) are cleared / set to a
-- sentinel by the same UPDATE — see /api/user/account route.
--
-- If a deleted user re-authenticates with the same Privy id later,
-- the auth-sync /api/user POST sees no existing row (privy_id was
-- rotated) and creates a fresh row — they effectively start a new
-- account. Old rows + cards stay isolated under the deleted user
-- id with deleted_at set.
--
-- Apply manually in the Supabase SQL editor.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'users'
       AND column_name = 'deleted_at'
  ) THEN
    ALTER TABLE users
      ADD COLUMN deleted_at TIMESTAMPTZ,
      ADD COLUMN deleted_privy_id TEXT;
  END IF;
END $$;

COMMENT ON COLUMN users.deleted_at IS
  'Timestamp set when a user requested account deletion via /api/user/account. NULL = active account. Combined with rotated privy_id sentinel, signals soft-delete state.';
COMMENT ON COLUMN users.deleted_privy_id IS
  'Original Privy id preserved for audit when privy_id rotates to a deleted:<uuid> sentinel. NULL on active accounts.';

-- Partial index so admin queries / clean-up jobs that filter on
-- deleted_at IS NULL stay fast as the deleted-row tail grows.
CREATE INDEX IF NOT EXISTS idx_users_active
  ON users (id)
  WHERE deleted_at IS NULL;
