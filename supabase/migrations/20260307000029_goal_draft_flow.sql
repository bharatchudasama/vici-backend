-- ============================================================
-- Migration: Goal draft flow
-- Adds 'draft' status to user_goals so goals can be saved
-- before the user approves the generated plan.
-- ============================================================

-- ── 1. Add 'draft' to status enum ────────────────────────────────────────
ALTER TABLE user_goals
  DROP CONSTRAINT IF EXISTS user_goals_status_check;

ALTER TABLE user_goals
  ADD CONSTRAINT user_goals_status_check
  CHECK (status IN ('draft', 'active', 'completed', 'paused', 'abandoned'));

-- ── 2. Add plan_draft JSONB to store proposed phases before approval ──────
ALTER TABLE user_goals
  ADD COLUMN IF NOT EXISTS plan_draft JSONB;

-- ── 3. Partial index: exclude drafts from the active goals unique index ───
-- (existing idx_user_goals_active only counts active goals for quota)
-- No change needed — the quota check filters by status='active' explicitly.

-- ── 4. Cleanup: delete draft goals older than 24h (keep DB clean) ─────────
-- This is enforced at application level; no DB trigger needed.
