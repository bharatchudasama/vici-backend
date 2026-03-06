-- ============================================================
-- Migration 20260306000025 — Agent Sessions & Tool Registry
-- Replaces skill_registry with central tool_registry.
-- Adds agent_sessions for persistent loop state.
-- ============================================================

-- Drop old skill system
DROP TABLE IF EXISTS skill_registry CASCADE;
DROP FUNCTION IF EXISTS match_skills CASCADE;
DROP FUNCTION IF EXISTS increment_skill_success CASCADE;
DROP FUNCTION IF EXISTS increment_skill_used CASCADE;
DROP FUNCTION IF EXISTS deactivate_low_quality_skills CASCADE;

-- ── Central tool registry ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS tool_registry (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tool_name           TEXT NOT NULL UNIQUE,
  description         TEXT NOT NULL,
  input_schema        JSONB NOT NULL DEFAULT '{}',
  execution_type      TEXT NOT NULL
    CHECK (execution_type IN ('builtin','lambda_python','lambda_js','http_api')),
  execution_config    JSONB DEFAULT '{}',
  is_reversible       BOOLEAN NOT NULL DEFAULT TRUE,
  requires_permission TEXT,
  category            TEXT DEFAULT 'general',
  tags                TEXT[] DEFAULT '{}',
  embedding           vector(1536),
  quality_score       FLOAT DEFAULT 1.0,
  times_used          INTEGER DEFAULT 0,
  times_succeeded     INTEGER DEFAULT 0,
  is_active           BOOLEAN DEFAULT TRUE,
  meta_data           JSONB DEFAULT '{}',
  created_at          TIMESTAMPTZ DEFAULT NOW(),
  updated_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS tool_registry_embedding_idx
  ON tool_registry USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

ALTER TABLE tool_registry ENABLE ROW LEVEL SECURITY;

CREATE POLICY "svc_bypass_tool_registry" ON tool_registry
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Semantic search function
CREATE OR REPLACE FUNCTION match_tools(
  query_embedding vector(1536),
  match_count     INT DEFAULT 8,
  threshold       FLOAT DEFAULT 0.3
) RETURNS TABLE(
  id                  UUID,
  tool_name           TEXT,
  description         TEXT,
  input_schema        JSONB,
  execution_type      TEXT,
  execution_config    JSONB,
  is_reversible       BOOLEAN,
  requires_permission TEXT,
  quality_score       FLOAT,
  similarity          FLOAT,
  final_score         FLOAT
)
LANGUAGE sql STABLE AS $$
  SELECT
    id, tool_name, description, input_schema, execution_type, execution_config,
    is_reversible, requires_permission, quality_score,
    (1 - (embedding <=> query_embedding)) AS similarity,
    (0.7 * (1 - (embedding <=> query_embedding)) + 0.3 * quality_score) AS final_score
  FROM tool_registry
  WHERE is_active = TRUE
    AND (1 - (embedding <=> query_embedding)) >= threshold
  ORDER BY final_score DESC
  LIMIT match_count;
$$;

-- Usage recording function
CREATE OR REPLACE FUNCTION record_tool_used(p_name TEXT, p_success BOOLEAN)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  UPDATE tool_registry SET
    times_used      = times_used + 1,
    times_succeeded = times_succeeded + (CASE WHEN p_success THEN 1 ELSE 0 END),
    quality_score   = CASE
      WHEN (times_used + 1) >= 5
        THEN (times_succeeded + (CASE WHEN p_success THEN 1 ELSE 0 END))::FLOAT / (times_used + 1)
      ELSE quality_score
    END,
    updated_at = NOW()
  WHERE tool_name = p_name;
END;
$$;

-- ── Agent sessions ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS agent_sessions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agentic_task_id   UUID REFERENCES agentic_tasks(agentic_task_id) ON DELETE SET NULL,
  trigger_type      TEXT NOT NULL DEFAULT 'manual'
    CHECK (trigger_type IN ('manual','scheduled','brief','task')),
  trigger_data      JSONB DEFAULT '{}',
  messages          JSONB NOT NULL DEFAULT '[]',
  tool_call_history JSONB NOT NULL DEFAULT '[]',
  status            TEXT NOT NULL DEFAULT 'running'
    CHECK (status IN ('running','suspended','completed','failed','cancelled')),
  pending_approval  JSONB,
  artifacts         JSONB NOT NULL DEFAULT '[]',
  total_tokens_used INTEGER DEFAULT 0,
  turns_used        INTEGER DEFAULT 0,
  error_message     TEXT,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS agent_sessions_user_status_idx
  ON agent_sessions(user_id, status);

ALTER TABLE agent_sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "svc_bypass_agent_sessions" ON agent_sessions
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "users_see_own_sessions" ON agent_sessions
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- ── Extend agentic_permissions ───────────────────────────────────────────────
ALTER TABLE agentic_permissions
  ADD COLUMN IF NOT EXISTS web_search_enabled  BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS file_access_enabled BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS task_write_enabled  BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS calendar_enabled    BOOLEAN DEFAULT FALSE;

-- ── Extend agentic_tasks ─────────────────────────────────────────────────────
ALTER TABLE agentic_tasks
  ADD COLUMN IF NOT EXISTS session_id UUID REFERENCES agent_sessions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS tools_used TEXT[];
