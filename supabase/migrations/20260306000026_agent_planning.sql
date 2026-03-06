-- ============================================================
-- Migration 20260306000026 — Agent Planning System
-- Phases A-D: intent, graph, discovery, critic, audit, playbooks
-- ============================================================

-- ── Task graph nodes (Phase C DAG planner) ──────────────────────────────────
CREATE TABLE IF NOT EXISTS task_graph_nodes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  UUID NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
  node_id     TEXT NOT NULL,
  label       TEXT NOT NULL,
  depends_on  TEXT[] DEFAULT '{}',
  capability  TEXT NOT NULL,
  tool_hint   TEXT,
  status      TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','running','done','failed','skipped')),
  risk_tier   INTEGER NOT NULL DEFAULT 0 CHECK (risk_tier BETWEEN 0 AND 3),
  is_deliverable BOOLEAN DEFAULT FALSE,
  input_data  JSONB DEFAULT '{}',
  output_data JSONB,
  started_at  TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS task_graph_nodes_session_idx ON task_graph_nodes(session_id);
ALTER TABLE task_graph_nodes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "svc_bypass_task_graph_nodes" ON task_graph_nodes
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ── Capability wins (Phase B discovery cache) ────────────────────────────────
CREATE TABLE IF NOT EXISTS capability_wins (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  query       TEXT NOT NULL,
  query_embedding vector(1536),
  tool_name   TEXT NOT NULL,
  source      TEXT NOT NULL DEFAULT 'internal',  -- 'internal'|'npm'|'pypi'|'skills_sh'|'llm'
  user_id     UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  session_id  UUID REFERENCES agent_sessions(id) ON DELETE SET NULL,
  success     BOOLEAN DEFAULT TRUE,
  probe_output TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS capability_wins_embedding_idx
  ON capability_wins USING hnsw (query_embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
ALTER TABLE capability_wins ENABLE ROW LEVEL SECURITY;
CREATE POLICY "svc_bypass_capability_wins" ON capability_wins
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Semantic search over past capability wins
CREATE OR REPLACE FUNCTION match_capability_wins(
  query_embedding vector(1536), match_count INT DEFAULT 5, threshold FLOAT DEFAULT 0.7
) RETURNS TABLE(tool_name TEXT, source TEXT, success BOOLEAN, similarity FLOAT)
LANGUAGE sql STABLE AS $$
  SELECT tool_name, source, success,
    (1 - (query_embedding <=> cw.query_embedding)) AS similarity
  FROM capability_wins cw
  WHERE success = TRUE
    AND (1 - (query_embedding <=> cw.query_embedding)) >= threshold
  ORDER BY similarity DESC
  LIMIT match_count;
$$;

-- ── Capability playbooks (Phase D learning) ──────────────────────────────────
CREATE TABLE IF NOT EXISTS capability_playbooks (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  domain        TEXT NOT NULL,
  task_pattern  TEXT NOT NULL,
  task_embedding vector(1536),
  tool_sequence TEXT[] NOT NULL,
  steps_json    JSONB DEFAULT '[]',
  success_rate  FLOAT DEFAULT 1.0,
  uses          INTEGER DEFAULT 1,
  last_used_at  TIMESTAMPTZ DEFAULT NOW(),
  created_at    TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS playbooks_embedding_idx
  ON capability_playbooks USING hnsw (task_embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
ALTER TABLE capability_playbooks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "svc_bypass_capability_playbooks" ON capability_playbooks
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION match_playbooks(
  query_embedding vector(1536), p_user_id UUID,
  match_count INT DEFAULT 3, threshold FLOAT DEFAULT 0.65
) RETURNS TABLE(
  id UUID, domain TEXT, task_pattern TEXT, tool_sequence TEXT[],
  steps_json JSONB, success_rate FLOAT, uses INT, similarity FLOAT
)
LANGUAGE sql STABLE AS $$
  SELECT id, domain, task_pattern, tool_sequence, steps_json,
    success_rate, uses,
    (1 - (task_embedding <=> query_embedding)) AS similarity
  FROM capability_playbooks
  WHERE user_id = p_user_id
    AND (1 - (task_embedding <=> query_embedding)) >= threshold
  ORDER BY similarity DESC, success_rate DESC
  LIMIT match_count;
$$;

-- ── Full audit trail (Phase A) ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS audit_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  UUID REFERENCES agent_sessions(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type  TEXT NOT NULL,
    -- 'session_start'|'session_end'|'intent_parsed'|'graph_planned'
    -- 'tool_call'|'tool_result'|'tool_error'
    -- 'capability_discovered'|'discovery_failed'
    -- 'critic_check'|'critic_fail'|'critic_retry'
    -- 'approval_required'|'approval_granted'|'approval_rejected'
    -- 'loop_detected'|'context_overflow'|'max_turns'
    -- 'playbook_used'|'playbook_recorded'
  tool_name   TEXT,
  risk_tier   INTEGER,
  params      JSONB,
  result_summary TEXT,
  rationale   TEXT,
  tokens_used INTEGER DEFAULT 0,
  duration_ms INTEGER,
  meta        JSONB DEFAULT '{}',
  created_at  TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS audit_events_session_idx ON audit_events(session_id);
CREATE INDEX IF NOT EXISTS audit_events_user_time_idx ON audit_events(user_id, created_at DESC);
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "svc_bypass_audit_events" ON audit_events
  FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "users_see_own_audit" ON audit_events
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- ── Extend agent_sessions with intent + graph fields ─────────────────────────
ALTER TABLE agent_sessions
  ADD COLUMN IF NOT EXISTS intent        JSONB,
  ADD COLUMN IF NOT EXISTS graph         JSONB,
  ADD COLUMN IF NOT EXISTS playbook_id   UUID REFERENCES capability_playbooks(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS critic_retries INTEGER DEFAULT 0;

-- ── Extend agentic_permissions with tier 2 auto-approve ──────────────────────
ALTER TABLE agentic_permissions
  ADD COLUMN IF NOT EXISTS tier2_auto_approve        BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS tier2_delay_seconds       INTEGER DEFAULT 60,
  ADD COLUMN IF NOT EXISTS tier3_require_explicit    BOOLEAN DEFAULT TRUE;

-- ── Upsert playbook (success rate rolling average) ───────────────────────────
CREATE OR REPLACE FUNCTION upsert_playbook(
  p_user_id UUID, p_domain TEXT, p_task_pattern TEXT,
  p_task_embedding vector(1536), p_tool_sequence TEXT[], p_steps_json JSONB
) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE
  existing_id UUID;
BEGIN
  SELECT id INTO existing_id
  FROM capability_playbooks
  WHERE user_id = p_user_id AND task_pattern = p_task_pattern
  LIMIT 1;

  IF existing_id IS NOT NULL THEN
    UPDATE capability_playbooks SET
      uses = uses + 1,
      success_rate = (success_rate * uses + 1.0) / (uses + 1),
      last_used_at = NOW(),
      tool_sequence = p_tool_sequence,
      steps_json = p_steps_json
    WHERE id = existing_id;
    RETURN existing_id;
  ELSE
    INSERT INTO capability_playbooks(user_id, domain, task_pattern, task_embedding, tool_sequence, steps_json)
    VALUES (p_user_id, p_domain, p_task_pattern, p_task_embedding, p_tool_sequence, p_steps_json)
    RETURNING id INTO existing_id;
    RETURN existing_id;
  END IF;
END; $$;
