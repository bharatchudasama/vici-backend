-- ============================================================
-- Migration: 20260223000009_personalization
-- Personalization Engine — Sprint 2 Day 8-9
--
-- Changes:
--   1. ALTER user_profiles.skill_level TEXT → INTEGER 0-100
--      Maps existing: beginner=10, intermediate=50, expert=80
--   2. CREATE activity_level_cache — normalised lookup table for
--      milestone-to-skill-jump values (prevents duplicate LLM calls)
--   3. CREATE increment_skill_level() Postgres function —
--      atomic clamped update (0 ≤ skill_level ≤ 100) in one round-trip
-- ============================================================

-- ── 1. skill_level: TEXT enum → INTEGER 0-100 ───────────────────────────────
-- Must: (a) drop default, (b) drop check constraint, (c) ALTER TYPE with USING,
--       (d) add new check, (e) set new integer default — all in this exact order.

-- (a) Drop old text default ('intermediate') before type change
ALTER TABLE user_profiles
  ALTER COLUMN skill_level DROP DEFAULT;

-- (b) Drop the old text check constraint (generated name)
ALTER TABLE user_profiles
  DROP CONSTRAINT IF EXISTS user_profiles_skill_level_check;

-- (c) Convert existing text values to integer percentiles, then change column type
ALTER TABLE user_profiles
  ALTER COLUMN skill_level TYPE INTEGER
  USING CASE skill_level
    WHEN 'beginner'     THEN 10
    WHEN 'intermediate' THEN 50
    WHEN 'expert'       THEN 80
    ELSE 0
  END;

-- (d) New constraint: 0–100 inclusive
ALTER TABLE user_profiles
  ADD CONSTRAINT user_profiles_skill_level_check
  CHECK (skill_level BETWEEN 0 AND 100);

-- (e) Set integer default
ALTER TABLE user_profiles
  ALTER COLUMN skill_level SET DEFAULT 0;

-- ── 2. activity_level_cache ──────────────────────────────────────────────────
-- Stores the LLM-evaluated skill-jump for normalised activity names so
-- identical milestones never trigger a second LLM call.

CREATE TABLE activity_level_cache (
  id                       UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_name_normalized TEXT        UNIQUE NOT NULL,
  level_jump_value         INTEGER     NOT NULL CHECK (level_jump_value BETWEEN 1 AND 10),
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE activity_level_cache ENABLE ROW LEVEL SECURITY;

-- Service role: full access (cache writes happen server-side only)
CREATE POLICY "Service role can manage activity_level_cache"
  ON activity_level_cache FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Authenticated users: read-only (useful for debugging / transparency)
CREATE POLICY "Authenticated users can read activity_level_cache"
  ON activity_level_cache FOR SELECT
  TO authenticated
  USING (true);

-- ── 3. increment_skill_level() — atomic clamped update ──────────────────────
-- Called from SkillTrackerService to apply a level jump in a single
-- round-trip without a read-modify-write race condition.
-- Result is always clamped to [0, 100].

CREATE OR REPLACE FUNCTION increment_skill_level(p_user_id UUID, p_jump INTEGER)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  UPDATE user_profiles
  SET skill_level = LEAST(100, GREATEST(0, skill_level + p_jump))
  WHERE user_id = p_user_id;
END;
$$;
