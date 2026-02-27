-- ============================================================
-- Day 15: E2EE Stubs + VICI invocation columns
-- All columns default to NULL/false — crypto NOT implemented yet.
-- ============================================================

CREATE TABLE user_keys (
  user_id          UUID PRIMARY KEY REFERENCES users(id),
  identity_pubkey  TEXT NOT NULL,
  signed_prekey    TEXT,
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE user_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role bypass user_keys" ON user_keys FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Anyone can read public keys" ON user_keys FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users can insert own keys" ON user_keys FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "Users can update own keys" ON user_keys FOR UPDATE TO authenticated USING (user_id = auth.uid());

ALTER TABLE circle_messages ADD COLUMN IF NOT EXISTS encrypted_content TEXT;
ALTER TABLE circle_messages ADD COLUMN IF NOT EXISTS ephemeral_pubkey  TEXT;
ALTER TABLE circle_messages ADD COLUMN IF NOT EXISTS nonce             TEXT;
ALTER TABLE circle_messages ADD COLUMN IF NOT EXISTS e2ee              BOOLEAN DEFAULT FALSE;
ALTER TABLE circles ADD COLUMN IF NOT EXISTS e2ee_enabled BOOLEAN DEFAULT FALSE;

ALTER TABLE circle_messages ADD COLUMN IF NOT EXISTS is_vici_request BOOLEAN DEFAULT FALSE;
ALTER TABLE circle_messages ADD COLUMN IF NOT EXISTS vici_query      TEXT;
ALTER TABLE circle_messages ADD COLUMN IF NOT EXISTS vici_response   TEXT;

ALTER TABLE cohort_messages ADD COLUMN IF NOT EXISTS is_vici_request BOOLEAN DEFAULT FALSE;
ALTER TABLE cohort_messages ADD COLUMN IF NOT EXISTS vici_response   TEXT;
