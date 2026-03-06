-- Add agent_email_handle to user_profiles
-- Each user gets a unique @assistant.vici.to sending identity

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS agent_email_handle TEXT UNIQUE;

-- Backfill existing users with a unique slug derived from their name.
-- When multiple users share the same slug (e.g. seed archetypes), append _2, _3, etc.
WITH ranked AS (
  SELECT
    up.user_id,
    lower(regexp_replace(trim(coalesce(u.name, 'user')), '[^a-zA-Z0-9]+', '_', 'g')) AS base_slug,
    ROW_NUMBER() OVER (
      PARTITION BY lower(regexp_replace(trim(coalesce(u.name, 'user')), '[^a-zA-Z0-9]+', '_', 'g'))
      ORDER BY up.user_id
    ) AS rn
  FROM user_profiles up
  LEFT JOIN users u ON u.id = up.user_id
  WHERE up.agent_email_handle IS NULL
)
UPDATE user_profiles up
SET agent_email_handle = CASE
  WHEN r.rn = 1 THEN left(r.base_slug, 24)
  ELSE left(r.base_slug, 20) || '_' || r.rn::text
END
FROM ranked r
WHERE up.user_id = r.user_id;

-- Fallback for any remaining nulls
UPDATE user_profiles
SET agent_email_handle = 'user_' || left(replace(user_id::text, '-', ''), 8)
WHERE agent_email_handle IS NULL;
