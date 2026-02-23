-- ============================================================
-- Migration: 20260223000005_init_memory
-- Tables: memory_requests (audit log), memory_store (local shadow of mem0)
-- ============================================================

-- ── Memory Tier Enum ───────────────────────────────────────────────────────
CREATE TYPE memory_tier AS ENUM ('core', 'active', 'archived');

-- ── memory_requests ────────────────────────────────────────────────────────
-- Audit log of every memory write attempt. Never deleted — used for debugging
-- and re-processing. source_type mirrors MemorySourceType in TypeScript.
CREATE TABLE memory_requests (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_type     TEXT        NOT NULL,  -- 'goal_created' | 'task_completed' | 'habit_logged' | 'milestone' | 'profile_update' | 'integration_sync'
  source_id       UUID,                  -- FK to the originating row (goal id, task id, etc.)
  raw_content     TEXT        NOT NULL,  -- what was passed in for extraction
  extracted_facts JSONB,                 -- array of {content, tier} after LLM extraction
  mem0_ids        TEXT[],                -- mem0 memory IDs returned after storage
  status          TEXT        NOT NULL DEFAULT 'pending'
                                CHECK (status IN ('pending', 'stored', 'skipped', 'failed')),
  skip_reason     TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_memory_requests_user
  ON memory_requests(user_id, created_at DESC);

CREATE INDEX idx_memory_requests_status
  ON memory_requests(status)
  WHERE status IN ('pending', 'failed');

-- ── memory_store ───────────────────────────────────────────────────────────
-- VICI's local shadow of mem0. Used for tiering, expiry enforcement, and
-- degraded-mode retrieval when mem0 is unavailable.
CREATE TABLE memory_store (
  id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mem0_id      TEXT         UNIQUE,           -- mem0's ID for this memory (null if mem0 failed)
  content      TEXT         NOT NULL,         -- ultra-compressed fact, e.g. "lost 5kg may 2026"
  tier         memory_tier  NOT NULL DEFAULT 'active',
  source_type  TEXT         NOT NULL,
  tags         TEXT[],                        -- e.g. ['goal_created', 'goal:uuid']
  goal_id      UUID         REFERENCES user_goals(id) ON DELETE SET NULL,
  expires_at   TIMESTAMPTZ,                   -- NULL = never (core tier)
  is_deleted   BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_memory_store_user_active
  ON memory_store(user_id, tier, expires_at)
  WHERE is_deleted = FALSE;

CREATE INDEX idx_memory_store_goal
  ON memory_store(goal_id)
  WHERE goal_id IS NOT NULL;

CREATE TRIGGER memory_store_updated_at
  BEFORE UPDATE ON memory_store
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ── Row-Level Security ─────────────────────────────────────────────────────
ALTER TABLE memory_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE memory_store    ENABLE ROW LEVEL SECURITY;

-- service_role bypasses RLS for all server-side writes
CREATE POLICY "service_role_bypass_memory_requests"
  ON memory_requests FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "service_role_bypass_memory_store"
  ON memory_store FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Users can read their own memories (future: mobile client direct queries)
CREATE POLICY "users_read_own_memory_store"
  ON memory_store FOR SELECT
  USING (auth.uid() = user_id);
