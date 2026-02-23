-- ============================================================
-- Migration: 20260223000012_activity_cache_embeddings
-- Upgrades activity_level_cache from exact-string matching to
-- semantic similarity via pgvector.
--
-- "Run 5k", "Run 5 kilometers", "Run 3 miles" all resolve to
-- the same cache entry because their embeddings are close.
--
-- Changes:
--   1. Enable pgvector extension
--   2. Add embedding vector(1536) to activity_level_cache
--      (nullable — existing rows without embeddings are excluded
--       from semantic search via WHERE embedding IS NOT NULL)
--   3. HNSW index for fast cosine similarity (no rebuild on insert,
--      better recall than IVFFlat for small-to-medium tables)
--   4. match_activities() function — returns closest cache entry
--      above a similarity threshold using cosine distance
-- ============================================================

-- ── 1. pgvector extension ────────────────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS vector;

-- ── 2. embedding column ──────────────────────────────────────────────────────
-- text-embedding-3-small outputs 1536 dimensions.
-- Nullable so pre-existing rows are not affected.
ALTER TABLE activity_level_cache
  ADD COLUMN IF NOT EXISTS embedding vector(1536);

-- ── 3. HNSW index (cosine distance) ─────────────────────────────────────────
-- HNSW is preferred for dynamic datasets: no lists parameter, no rebuild
-- needed after inserts, good recall at high throughput.
CREATE INDEX IF NOT EXISTS idx_activity_cache_embedding
  ON activity_level_cache
  USING hnsw (embedding vector_cosine_ops);

-- ── 4. match_activities() ────────────────────────────────────────────────────
-- Returns the closest matching cache entry whose cosine similarity to
-- query_embedding exceeds similarity_threshold (default 0.85).
--
-- Cosine similarity = 1 - cosine_distance  (operator <=>)
-- Returns at most match_count rows ordered by descending similarity.
-- Rows without embeddings are excluded automatically (IS NOT NULL).
--
-- Called from SkillTrackerService.resolveJump() via supabase.admin.rpc().

CREATE OR REPLACE FUNCTION match_activities(
  query_embedding    vector(1536),
  similarity_threshold float  DEFAULT 0.85,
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
  ORDER BY embedding <=> query_embedding   -- ascending distance = descending similarity
  LIMIT match_count;
$$;
