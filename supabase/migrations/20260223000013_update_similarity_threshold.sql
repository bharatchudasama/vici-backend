-- ============================================================
-- Migration: 20260223000013_update_similarity_threshold
-- Lower default similarity threshold from 0.85 → 0.80 so
-- slightly less similar activities (e.g. "run 5k" vs "jog 5km")
-- still resolve to the same cache entry.
-- ============================================================

CREATE OR REPLACE FUNCTION match_activities(
  query_embedding    vector(1536),
  similarity_threshold float  DEFAULT 0.80,
  match_count        int      DEFAULT 1
)
RETURNS TABLE (
  id                       uuid,
  activity_name_normalized text,
  level_jump_value         integer,
  similarity               float
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    id,
    activity_name_normalized,
    level_jump_value,
    (1 - (embedding <=> query_embedding))::float AS similarity
  FROM activity_level_cache
  WHERE embedding IS NOT NULL
    AND (1 - (embedding <=> query_embedding)) > similarity_threshold
  ORDER BY embedding <=> query_embedding
  LIMIT match_count;
$$;
