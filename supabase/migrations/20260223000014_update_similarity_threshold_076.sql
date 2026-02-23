-- Migration: 20260223000014_update_similarity_threshold_076
-- Lower default similarity threshold 0.80 → 0.76 so that
-- semantically equivalent activities expressed with different
-- metrics (time vs pace) still resolve to the same cache entry.

CREATE OR REPLACE FUNCTION match_activities(
  query_embedding    vector(1536),
  similarity_threshold float  DEFAULT 0.76,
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
