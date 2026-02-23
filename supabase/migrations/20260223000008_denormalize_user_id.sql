-- ============================================================
-- Migration: 20260223000008_denormalize_user_id
-- Adds user_id directly to goal_phases and milestones for
-- scalable RLS. Replaces correlated EXISTS subqueries (expensive
-- at 100K+ rows) with simple equality checks (O(1) always).
--
-- Backfills existing rows via join before adding NOT NULL constraint.
-- ============================================================

-- ── goal_phases: add + backfill user_id ────────────────────────────────────
ALTER TABLE goal_phases ADD COLUMN user_id UUID REFERENCES users(id) ON DELETE CASCADE;

UPDATE goal_phases gp
SET user_id = g.user_id
FROM user_goals g
WHERE gp.goal_id = g.id;

ALTER TABLE goal_phases ALTER COLUMN user_id SET NOT NULL;

CREATE INDEX idx_goal_phases_user ON goal_phases(user_id);

-- ── milestones: add + backfill user_id ─────────────────────────────────────
ALTER TABLE milestones ADD COLUMN user_id UUID REFERENCES users(id) ON DELETE CASCADE;

UPDATE milestones m
SET user_id = g.user_id
FROM goal_phases gp
JOIN user_goals g ON g.id = gp.goal_id
WHERE m.phase_id = gp.id;

ALTER TABLE milestones ALTER COLUMN user_id SET NOT NULL;

CREATE INDEX idx_milestones_user ON milestones(user_id);

-- ── Replace RLS policies with simple equality checks ───────────────────────

-- goal_phases: drop old policies, add scalable ones
DROP POLICY IF EXISTS "Users can read own phases"   ON goal_phases;
DROP POLICY IF EXISTS "Users can insert own phases" ON goal_phases;
DROP POLICY IF EXISTS "Users can update own phases" ON goal_phases;

CREATE POLICY "Users can read own phases"
  ON goal_phases FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own phases"
  ON goal_phases FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own phases"
  ON goal_phases FOR UPDATE
  USING (auth.uid() = user_id);

-- milestones: drop old policies, add scalable ones
DROP POLICY IF EXISTS "Users can read own milestones"   ON milestones;
DROP POLICY IF EXISTS "Users can insert own milestones" ON milestones;
DROP POLICY IF EXISTS "Users can update own milestones" ON milestones;

CREATE POLICY "Users can read own milestones"
  ON milestones FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own milestones"
  ON milestones FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own milestones"
  ON milestones FOR UPDATE
  USING (auth.uid() = user_id);
