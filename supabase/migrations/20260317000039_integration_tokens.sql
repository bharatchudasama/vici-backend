-- Migration: integration_tokens
-- Stores OAuth access/refresh tokens for external integrations.
-- Tokens are stored AES-256-GCM encrypted (application-layer).

CREATE TABLE IF NOT EXISTS integration_tokens (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider         TEXT        NOT NULL,  -- 'github' | 'strava' | 'google_calendar' | 'notion' | 'linear'
  access_token     TEXT        NOT NULL,  -- AES-256-GCM encrypted ciphertext (hex)
  refresh_token    TEXT,                  -- AES-256-GCM encrypted ciphertext (hex), nullable
  token_expiry     TIMESTAMPTZ,
  scopes           TEXT[]      NOT NULL DEFAULT '{}',
  provider_user_id TEXT,
  connected_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_synced_at   TIMESTAMPTZ,
  UNIQUE(user_id, provider)
);

ALTER TABLE integration_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY "srole_it" ON integration_tokens
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "user_own_it" ON integration_tokens
  FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE INDEX IF NOT EXISTS idx_integration_tokens_user
  ON integration_tokens (user_id, provider);
