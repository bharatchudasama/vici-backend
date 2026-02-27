-- ============================================================
-- Migration: tasks, habit_logs, task_handoffs
-- Creates the intraweek planning layer: milestones → tasks/habits
-- ============================================================

-- ── tasks ─────────────────────────────────────────────────────────────────────
-- Intraweek execution units. Generated from milestones OR manually added.
-- task_type='TASK'  → mark done (binary)
-- task_type='HABIT' → logged via habit_logs (value + unit per occurrence)
-- ──────────────────────────────────────────────────────────────────────────────
CREATE TABLE tasks (
  task_id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  goal_id                UUID        REFERENCES user_goals(id) ON DELETE CASCADE,
  milestone_id           UUID        REFERENCES milestones(id) ON DELETE SET NULL,
  parent_task_id         UUID        REFERENCES tasks(task_id) ON DELETE CASCADE,
  root_task_id           UUID        REFERENCES tasks(task_id) ON DELETE CASCADE,

  task_type              TEXT        NOT NULL DEFAULT 'TASK'
                                     CHECK (task_type IN ('TASK', 'HABIT')),

  status                 TEXT        NOT NULL DEFAULT 'TODO'
                                     CHECK (status IN ('TODO', 'IN_PROGRESS', 'BLOCKED', 'REVIEW', 'DONE')),

  priority               INTEGER     NOT NULL DEFAULT 3 CHECK (priority BETWEEN 1 AND 5),

  title                  TEXT        NOT NULL,
  description            TEXT,

  -- Scheduling (optional — user can leave blank and do it "when they get time")
  week_start             DATE,          -- which planning week this task belongs to
  due_at                 TIMESTAMPTZ,   -- soft deadline (optional)
  start_at               TIMESTAMPTZ,   -- earliest start time (optional)

  -- Effort hints (for LLM-generated tasks)
  expected_duration_minutes INTEGER,
  energy_level_required  TEXT        CHECK (energy_level_required IN ('low', 'medium', 'high')),
  optimal_time_of_day    TEXT        CHECK (optimal_time_of_day IN ('morning', 'afternoon', 'evening', 'night')),

  -- Habit recurrence (only for task_type='HABIT')
  recurrence_rule        JSONB,        -- e.g. {"frequency":"daily","interval":1} or {"frequency":"weekly","days":["mon","wed","fri"]}
  recurrence_ends_at     DATE,         -- when the habit stops (nullable = indefinite)

  -- Auto-verification ("hard lock-in") for future integrations
  -- When enabled, an external integration can auto-complete/log this task
  auto_verify_enabled    BOOLEAN     NOT NULL DEFAULT false,
  integration_source     TEXT,         -- 'apple_health', 'github', 'strava', 'manual', etc.
  integration_config     JSONB,        -- integration-specific config (repo name, metric key, etc.)
  verified_at            TIMESTAMPTZ,  -- populated by integration when auto-verified

  -- Misc
  content                JSONB,        -- checklists, AI context, extra metadata
  completed_at           TIMESTAMPTZ,  -- set when status=DONE
  created_at             TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_tasks_user_status  ON tasks(user_id, status);
CREATE INDEX idx_tasks_goal         ON tasks(goal_id);
CREATE INDEX idx_tasks_milestone    ON tasks(milestone_id);
CREATE INDEX idx_tasks_parent       ON tasks(parent_task_id);
CREATE INDEX idx_tasks_week         ON tasks(user_id, week_start);
CREATE INDEX idx_tasks_due          ON tasks(due_at) WHERE due_at IS NOT NULL;
CREATE INDEX idx_tasks_type         ON tasks(user_id, task_type);

-- ── habit_logs ────────────────────────────────────────────────────────────────
-- One row per habit completion (logged by user or auto-verified by integration).
-- For binary habits (did you or didn't you): value=1, unit=null.
-- For quantitative habits (run 5k, drink 3L): value=actual amount, unit='km'|'L'|etc.
-- ──────────────────────────────────────────────────────────────────────────────
CREATE TABLE habit_logs (
  log_id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id        UUID        NOT NULL REFERENCES tasks(task_id) ON DELETE CASCADE,
  user_id        UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  logged_date    DATE        NOT NULL DEFAULT CURRENT_DATE,
  logged_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Quantitative logging
  value          NUMERIC,      -- actual amount (e.g. 4.8 for a 4.8km run)
  unit           TEXT,         -- 'km', 'L', 'reps', 'min', etc. (nullable for binary habits)
  target_value   NUMERIC,      -- expected amount (e.g. 5.0 for a 5k target)
  target_unit    TEXT,

  -- Source of this log
  auto_verified  BOOLEAN     NOT NULL DEFAULT false,
  source         TEXT        NOT NULL DEFAULT 'manual'
                             CHECK (source IN ('manual', 'apple_health', 'github', 'strava', 'garmin', 'fitbit', 'other')),

  notes          TEXT,

  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Prevent duplicate logs for the same habit on the same date
  UNIQUE (task_id, logged_date)
);

CREATE INDEX idx_habit_logs_task    ON habit_logs(task_id);
CREATE INDEX idx_habit_logs_user    ON habit_logs(user_id, logged_date DESC);

-- ── task_handoffs ─────────────────────────────────────────────────────────────
-- Audit trail for task delegation/reassignment.
-- ──────────────────────────────────────────────────────────────────────────────
CREATE TABLE task_handoffs (
  handoff_id    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id       UUID        NOT NULL REFERENCES tasks(task_id) ON DELETE CASCADE,
  from_user     UUID        REFERENCES users(id) ON DELETE SET NULL,
  to_user       UUID        REFERENCES users(id) ON DELETE SET NULL,
  reason        TEXT,
  handed_off_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_handoffs_task ON task_handoffs(task_id);

-- ── Link scheduled_blocks → tasks (optional, nullable) ───────────────────────
-- A calendar block can now reference the task it is implementing.
-- task_id is nullable: existing blocks without a task remain valid.
ALTER TABLE scheduled_blocks
  ADD COLUMN IF NOT EXISTS task_id UUID REFERENCES tasks(task_id) ON DELETE SET NULL;

CREATE INDEX idx_scheduled_blocks_task ON scheduled_blocks(task_id) WHERE task_id IS NOT NULL;

-- ── updated_at trigger for tasks ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION update_tasks_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_tasks_updated_at
  BEFORE UPDATE ON tasks
  FOR EACH ROW EXECUTE FUNCTION update_tasks_updated_at();

-- ── RLS ───────────────────────────────────────────────────────────────────────
ALTER TABLE tasks         ENABLE ROW LEVEL SECURITY;
ALTER TABLE habit_logs    ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_handoffs ENABLE ROW LEVEL SECURITY;

-- service_role bypass (required — hosted Supabase RLS applies to service_role unless bypassed)
CREATE POLICY "service_role_tasks"         ON tasks         FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_habit_logs"    ON habit_logs    FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_task_handoffs" ON task_handoffs FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Users can read/write their own tasks
CREATE POLICY "users_own_tasks" ON tasks
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "users_own_habit_logs" ON habit_logs
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "users_own_task_handoffs" ON task_handoffs
  FOR ALL TO authenticated
  USING (from_user = auth.uid() OR to_user = auth.uid());
