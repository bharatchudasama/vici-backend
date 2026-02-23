-- ============================================================
-- Migration: 20260223000010_domain_skill_levels
-- Replaces the single global skill_level with per-domain/subdomain
-- skill levels. A user working on ENGINEERING and FITNESS goals
-- has independent 0-100 skill scores for each.
--
-- Changes:
--   1. DROP skill_level column from user_profiles (was global integer)
--   2. DROP old increment_skill_level(UUID, INTEGER) function
--   3. CREATE user_skill_levels table (user_id, domain, subdomain, skill_level)
--   4. CREATE increment_domain_skill_level() — atomic upsert with clamp
-- ============================================================

-- ── 1. Drop global skill_level from user_profiles ────────────────────────────
ALTER TABLE user_profiles
  DROP COLUMN IF EXISTS skill_level;

-- ── 2. Drop old function (wrong signature) ───────────────────────────────────
DROP FUNCTION IF EXISTS increment_skill_level(UUID, INTEGER);

-- ── 3. user_skill_levels table ───────────────────────────────────────────────
-- One row per (user_id, domain, subdomain) pair.
-- subdomain defaults to '' so domain-level rows have a stable key.
-- skill_level is 0-100; clamped on write by the upsert function below.

CREATE TABLE user_skill_levels (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  domain       TEXT        NOT NULL,   -- GoalDomain enum value (ENGINEERING, FITNESS, …)
  subdomain    TEXT        NOT NULL DEFAULT '',  -- LLM-inferred free text; '' = domain-level
  skill_level  INTEGER     NOT NULL DEFAULT 0
                 CHECK (skill_level BETWEEN 0 AND 100),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (user_id, domain, subdomain)
);

CREATE INDEX idx_user_skill_levels_user ON user_skill_levels(user_id);

CREATE TRIGGER user_skill_levels_updated_at
  BEFORE UPDATE ON user_skill_levels
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE user_skill_levels ENABLE ROW LEVEL SECURITY;

-- ── 4. increment_domain_skill_level() ────────────────────────────────────────
-- Single-query atomic upsert: inserts on first completion, increments on
-- subsequent ones. Result is always clamped to [0, 100].
-- Called from SkillTrackerService — never directly from application code.

CREATE OR REPLACE FUNCTION increment_domain_skill_level(
  p_user_id   UUID,
  p_domain    TEXT,
  p_subdomain TEXT,
  p_jump      INTEGER
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  INSERT INTO user_skill_levels (user_id, domain, subdomain, skill_level)
    VALUES (
      p_user_id,
      p_domain,
      p_subdomain,
      LEAST(100, GREATEST(0, p_jump))
    )
  ON CONFLICT (user_id, domain, subdomain)
  DO UPDATE SET
    skill_level = LEAST(100, GREATEST(0, user_skill_levels.skill_level + p_jump)),
    updated_at  = NOW();
END;
$$;
