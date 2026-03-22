-- Migration: direct DM RPC + posts TIMESTAMPTZ fix

-- ── 1. find_dm_circle RPC ──────────────────────────────────────────────────
-- Returns the circle_id of an existing DM circle shared by user_a and user_b,
-- or NULL if none exists. Used by CircleService.createDirectDm() for idempotency.
CREATE OR REPLACE FUNCTION find_dm_circle(user_a UUID, user_b UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT cm1.circle_id
  FROM circle_members cm1
  JOIN circle_members cm2 ON cm1.circle_id = cm2.circle_id
  JOIN circles c ON c.circle_id = cm1.circle_id
  WHERE cm1.user_id = user_a
    AND cm2.user_id = user_b
    AND c.is_dm = true
  LIMIT 1;
$$;

-- ── 2. Fix posts.created_at to TIMESTAMPTZ ─────────────────────────────────
-- The column was created as TIMESTAMP (no timezone). Converting to TIMESTAMPTZ
-- ensures Supabase PostgREST returns an ISO-8601 string with +00:00, which
-- JavaScript's Date constructor parses correctly regardless of client locale.
ALTER TABLE posts
  ALTER COLUMN created_at TYPE TIMESTAMPTZ
  USING created_at AT TIME ZONE 'UTC';

-- Also fix cohort_messages and circle_messages for consistency
ALTER TABLE circle_messages
  ALTER COLUMN created_at TYPE TIMESTAMPTZ
  USING created_at AT TIME ZONE 'UTC';

ALTER TABLE cohort_messages
  ALTER COLUMN created_at TYPE TIMESTAMPTZ
  USING created_at AT TIME ZONE 'UTC';
