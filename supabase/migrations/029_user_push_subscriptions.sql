-- Migration 029: user push subscriptions
--
-- Stores Web Push PushSubscription objects per user. One user can have
-- multiple subscriptions (different browsers / devices). A subscription
-- is identified by its endpoint (URL). Disabling a subscription flips
-- disabled_at rather than deleting — lets the dispatcher skip it while
-- keeping the history.
--
-- p256dh + auth are the keys needed to encrypt push payloads. They come
-- from the browser's PushManager.subscribe() result.
--
-- Apply manually in the Supabase SQL editor.

CREATE TABLE IF NOT EXISTS user_push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  disabled_at TIMESTAMPTZ,
  UNIQUE (endpoint)
);

-- Common query: "active subscriptions for this user".
CREATE INDEX IF NOT EXISTS idx_push_subs_user_active
  ON user_push_subscriptions (user_id)
  WHERE disabled_at IS NULL;

ALTER TABLE user_push_subscriptions ENABLE ROW LEVEL SECURITY;

-- Users can read their own subscriptions (to show the "you're subscribed
-- on N devices" indicator in settings).
DROP POLICY IF EXISTS "push_subs_own_read" ON user_push_subscriptions;
CREATE POLICY "push_subs_own_read"
  ON user_push_subscriptions FOR SELECT
  TO authenticated
  USING (
    user_id IN (SELECT id FROM users WHERE privy_id = auth.uid()::text)
  );

-- All writes happen server-side (service role) via /api/push/*.
DROP POLICY IF EXISTS "push_subs_service_write" ON user_push_subscriptions;
CREATE POLICY "push_subs_service_write"
  ON user_push_subscriptions FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);

COMMENT ON TABLE user_push_subscriptions IS
  'Web Push subscription per device. Dispatcher (src/lib/push-server.ts) fans out notifyUser() calls to every active subscription.';
