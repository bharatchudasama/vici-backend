-- ============================================================
-- Migration: 20260223000004_update_goal_domain
-- Replaces the 7-value goal_domain enum with a clean 11-value set.
-- Old → New mapping:
--   ACADEMIA           → ACADEMIA
--   SOFTWARE_ENGINEERING → ENGINEERING
--   STARTUP            → ENTREPRENEURSHIP
--   FITNESS            → FITNESS
--   EXAM_PREP          → EXAM_PREP
--   CREATIVE           → CREATIVE
--   OTHER              → OTHER
-- New values added: ENGINEERING, ENTREPRENEURSHIP, CAREER, LEARNING, FINANCE, PRODUCTIVITY
-- ============================================================

-- 1. Create the replacement enum type
CREATE TYPE goal_domain_v2 AS ENUM (
  'ENGINEERING',
  'ENTREPRENEURSHIP',
  'CAREER',
  'LEARNING',
  'EXAM_PREP',
  'ACADEMIA',
  'FITNESS',
  'CREATIVE',
  'FINANCE',
  'PRODUCTIVITY',
  'OTHER'
);

-- 2. Migrate the column — map old values to new via CASE
ALTER TABLE user_goals
  ALTER COLUMN domain TYPE goal_domain_v2
  USING (
    CASE domain::text
      WHEN 'SOFTWARE_ENGINEERING' THEN 'ENGINEERING'
      WHEN 'STARTUP'              THEN 'ENTREPRENEURSHIP'
      WHEN 'ACADEMIA'             THEN 'ACADEMIA'
      WHEN 'FITNESS'              THEN 'FITNESS'
      WHEN 'EXAM_PREP'            THEN 'EXAM_PREP'
      WHEN 'CREATIVE'             THEN 'CREATIVE'
      ELSE 'OTHER'
    END
  )::goal_domain_v2;

-- 3. Drop the old type and rename new one to canonical name
DROP TYPE goal_domain;
ALTER TYPE goal_domain_v2 RENAME TO goal_domain;
