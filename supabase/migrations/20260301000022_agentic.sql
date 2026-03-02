-- ============================================================
-- Day 19: Agentic Execution — skill_registry, agentic_tasks,
--         agentic_permissions, daily_briefs
-- ============================================================

-- pgvector must already be enabled (done in migration 000012)

-- ============================================
-- SKILL REGISTRY (shared capability library)
-- ============================================

CREATE TABLE IF NOT EXISTS skill_registry (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  skill_name      TEXT UNIQUE NOT NULL,
  description     TEXT NOT NULL,
  content         TEXT NOT NULL,
  embedding       vector(1536) NOT NULL,
  source          TEXT NOT NULL DEFAULT 'built-in'
    CHECK (source IN ('built-in', 'skills.sh', 'self-generated', 'community')),
  package_name    TEXT,
  author_user_id  UUID REFERENCES users(id) ON DELETE SET NULL,
  quality_score   NUMERIC(3,2) DEFAULT 0.50 CHECK (quality_score >= 0 AND quality_score <= 1),
  times_used      INTEGER DEFAULT 0,
  times_succeeded INTEGER DEFAULT 0,
  is_active       BOOLEAN DEFAULT TRUE,
  meta_data       JSONB DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_skill_registry_embedding
  ON skill_registry USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS idx_skill_registry_active
  ON skill_registry(is_active) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_skill_registry_metadata
  ON skill_registry USING gin(meta_data);

-- Quality-weighted semantic search function
CREATE OR REPLACE FUNCTION match_skills(
  query_embedding vector(1536),
  match_count INT DEFAULT 5,
  match_threshold FLOAT DEFAULT 0.3
) RETURNS TABLE (
  id UUID,
  skill_name TEXT,
  description TEXT,
  content TEXT,
  quality_score NUMERIC,
  similarity FLOAT,
  final_score FLOAT,
  meta_data JSONB
) AS $$
  SELECT
    sr.id,
    sr.skill_name,
    sr.description,
    sr.content,
    sr.quality_score,
    (1 - (sr.embedding <=> query_embedding))::FLOAT AS similarity,
    ((1 - (sr.embedding <=> query_embedding)) * 0.7 + sr.quality_score * 0.3)::FLOAT AS final_score,
    sr.meta_data
  FROM skill_registry sr
  WHERE sr.is_active = TRUE
    AND (1 - (sr.embedding <=> query_embedding)) > match_threshold
  ORDER BY final_score DESC
  LIMIT match_count;
$$ LANGUAGE sql STABLE;

-- Skill quality update — record success
CREATE OR REPLACE FUNCTION increment_skill_success(p_skill_name TEXT)
RETURNS void AS $$
  UPDATE skill_registry
  SET
    times_used = times_used + 1,
    times_succeeded = times_succeeded + 1,
    quality_score = CASE
      WHEN times_used + 1 >= 10 THEN
        LEAST(1.0, (times_succeeded + 1)::NUMERIC / (times_used + 1)::NUMERIC)
      ELSE quality_score
    END
  WHERE skill_name = p_skill_name;
$$ LANGUAGE sql;

-- Skill quality update — record use (no success)
CREATE OR REPLACE FUNCTION increment_skill_used(p_skill_name TEXT)
RETURNS void AS $$
  UPDATE skill_registry
  SET
    times_used = times_used + 1,
    quality_score = CASE
      WHEN times_used + 1 >= 10 THEN
        LEAST(1.0, times_succeeded::NUMERIC / (times_used + 1)::NUMERIC)
      ELSE quality_score
    END
  WHERE skill_name = p_skill_name;
$$ LANGUAGE sql;

-- Deactivate low-quality skills (call periodically)
CREATE OR REPLACE FUNCTION deactivate_low_quality_skills()
RETURNS void AS $$
  UPDATE skill_registry
  SET is_active = FALSE
  WHERE times_used >= 20
    AND quality_score < 0.20;
$$ LANGUAGE sql;

-- RLS
ALTER TABLE skill_registry ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public read skill_registry" ON skill_registry
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Service role bypass skill_registry" ON skill_registry
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ============================================
-- AGENTIC TASKS (execution log)
-- ============================================

CREATE TABLE IF NOT EXISTS agentic_tasks (
  agentic_task_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID REFERENCES users(id) ON DELETE CASCADE NOT NULL,
  goal_id          UUID REFERENCES user_goals(id) ON DELETE SET NULL,
  task_id          UUID REFERENCES tasks(task_id) ON DELETE SET NULL,
  task_type        TEXT NOT NULL
    CHECK (task_type IN (
      'research', 'email_draft', 'email_send', 'document_create',
      'schedule_suggest', 'checklist_create', 'data_analysis',
      'travel_plan', 'appointment_book', 'code_execution', 'generic'
    )),
  classification   TEXT NOT NULL
    CHECK (classification IN ('FULL_EXECUTE', 'PARTIAL', 'PREPARE_ONLY', 'BLOCKED')),
  status           TEXT DEFAULT 'pending'
    CHECK (status IN (
      'pending', 'executing', 'awaiting_approval',
      'approved', 'completed', 'failed', 'cancelled'
    )),
  input_data       JSONB NOT NULL,
  draft_output     JSONB,
  final_output     JSONB,
  skills_used      TEXT[],
  tokens_used      INTEGER DEFAULT 0,
  tool_calls_count INTEGER DEFAULT 0,
  execution_time_ms INTEGER,
  error_message    TEXT,
  friction_report  JSONB,
  input_file_paths TEXT[],
  output_file_paths TEXT[],
  approved_at      TIMESTAMPTZ,
  started_at       TIMESTAMPTZ,
  completed_at     TIMESTAMPTZ,
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agentic_tasks_user
  ON agentic_tasks(user_id, status);
CREATE INDEX IF NOT EXISTS idx_agentic_tasks_goal
  ON agentic_tasks(goal_id) WHERE goal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_agentic_tasks_task
  ON agentic_tasks(task_id) WHERE task_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_agentic_tasks_pending
  ON agentic_tasks(status)
  WHERE status IN ('pending', 'executing', 'awaiting_approval');

ALTER TABLE agentic_tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role bypass agentic_tasks" ON agentic_tasks
  FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Users see own agentic tasks" ON agentic_tasks
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- ============================================
-- AGENTIC PERMISSIONS
-- ============================================

CREATE TABLE IF NOT EXISTS agentic_permissions (
  user_id                UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email_enabled          BOOLEAN DEFAULT FALSE,
  document_enabled       BOOLEAN DEFAULT FALSE,
  research_enabled       BOOLEAN DEFAULT TRUE,
  scheduling_enabled     BOOLEAN DEFAULT FALSE,
  code_execution_enabled BOOLEAN DEFAULT FALSE,
  auto_approve           BOOLEAN DEFAULT FALSE,
  sender_email           TEXT,
  sender_name            TEXT,
  daily_token_budget     INTEGER DEFAULT 50000,
  updated_at             TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE agentic_permissions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role bypass agentic_permissions" ON agentic_permissions
  FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Users manage own permissions" ON agentic_permissions
  FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ============================================
-- DAILY BRIEFS (cached results)
-- ============================================

CREATE TABLE IF NOT EXISTS daily_briefs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID REFERENCES users(id) ON DELETE CASCADE NOT NULL,
  brief_date  DATE NOT NULL,
  summary     TEXT NOT NULL,
  brief_data  JSONB NOT NULL,
  job_id      TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, brief_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_briefs_user
  ON daily_briefs(user_id, brief_date DESC);

ALTER TABLE daily_briefs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role bypass daily_briefs" ON daily_briefs
  FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Users see own briefs" ON daily_briefs
  FOR SELECT TO authenticated USING (user_id = auth.uid());
