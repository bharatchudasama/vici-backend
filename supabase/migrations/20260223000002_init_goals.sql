-- ============================================================
-- Migration: 20260223000002_init_goals
-- Tables: user_goals, goal_phases, milestones
-- New: goal_domain enum, proposed_reshuffle_json shadow column,
--      effort_score on milestones, phase_number limit 1-52
-- ============================================================

-- ── Domain Enum ────────────────────────────────────────────────────────────
-- Strict enum; LLM infers the correct value — user never selects manually.
CREATE TYPE goal_domain AS ENUM (
  'ACADEMIA',
  'SOFTWARE_ENGINEERING',
  'STARTUP',
  'FITNESS',
  'EXAM_PREP',
  'CREATIVE',
  'OTHER'
);

-- ── user_goals ─────────────────────────────────────────────────────────────
CREATE TABLE user_goals (
  id                      UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                 UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title                   TEXT        NOT NULL,
  description             TEXT,
  domain                  goal_domain NOT NULL,
  subdomain               TEXT,        -- AI-inferred, auto-corrected for typos
  target_date             DATE        NOT NULL,
  status                  TEXT        NOT NULL DEFAULT 'active'
                            CHECK (status IN ('active', 'completed', 'paused', 'abandoned')),
  -- Shadow column: stores pending AI-generated reshuffle proposals.
  -- Used in Sprint 2 for user approval flow before committing plan changes.
  proposed_reshuffle_json JSONB,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_user_goals_active
  ON user_goals(user_id, status)
  WHERE status = 'active';

CREATE INDEX idx_user_goals_user
  ON user_goals(user_id, created_at DESC);

CREATE TRIGGER user_goals_updated_at
  BEFORE UPDATE ON user_goals
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ── goal_phases ────────────────────────────────────────────────────────────
-- Phases are strictly sequential within a goal (phase_number 1..52).
-- Max 52 phases supports year-long weekly goals.
CREATE TABLE goal_phases (
  id                     UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  goal_id                UUID        NOT NULL REFERENCES user_goals(id) ON DELETE CASCADE,
  phase_number           INTEGER     NOT NULL CHECK (phase_number BETWEEN 1 AND 52),
  title                  TEXT        NOT NULL,
  description            TEXT,
  estimated_duration_days INTEGER    NOT NULL CHECK (estimated_duration_days > 0),
  start_date             DATE,
  end_date               DATE,
  status                 TEXT        NOT NULL DEFAULT 'pending'
                           CHECK (status IN ('pending', 'active', 'completed', 'skipped')),
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (goal_id, phase_number) -- enforce strict sequential ordering
);

CREATE INDEX idx_goal_phases_goal
  ON goal_phases(goal_id, phase_number ASC);

CREATE TRIGGER goal_phases_updated_at
  BEFORE UPDATE ON goal_phases
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ── milestones ─────────────────────────────────────────────────────────────
-- effort_score: AI-generated pre-score (1=trivial, 5=very hard).
-- Used by Sprint 2 scheduling and burnout-prevention logic.
CREATE TABLE milestones (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  phase_id     UUID        NOT NULL REFERENCES goal_phases(id) ON DELETE CASCADE,
  title        TEXT        NOT NULL,
  description  TEXT,
  effort_score INTEGER     NOT NULL DEFAULT 3
                 CHECK (effort_score BETWEEN 1 AND 5),
  completed    BOOLEAN     NOT NULL DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_milestones_phase
  ON milestones(phase_id, completed);

-- ── Row-Level Security ─────────────────────────────────────────────────────
ALTER TABLE user_goals  ENABLE ROW LEVEL SECURITY;
ALTER TABLE goal_phases ENABLE ROW LEVEL SECURITY;
ALTER TABLE milestones  ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can CRUD own goals"
  ON user_goals FOR ALL USING (auth.uid() = user_id);

CREATE POLICY "Users can read own phases"
  ON goal_phases FOR SELECT
  USING (EXISTS (SELECT 1 FROM user_goals g WHERE g.id = goal_id AND g.user_id = auth.uid()));

CREATE POLICY "Users can read own milestones"
  ON milestones FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM goal_phases p
    JOIN user_goals g ON g.id = p.goal_id
    WHERE p.id = phase_id AND g.user_id = auth.uid()
  ));
