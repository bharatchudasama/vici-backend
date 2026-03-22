-- ============================================================
-- Migration: Task enhancements — source, cohort_id, blocking_task_id
-- ============================================================

-- ── 1. Add source field ───────────────────────────────────────────────────
ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'personal'
    CHECK (source IN ('personal', 'cohort', 'agent', 'system'));

-- ── 2. Add cohort_id foreign key ──────────────────────────────────────────
ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS cohort_id UUID REFERENCES cohorts(cohort_id) ON DELETE SET NULL;

-- ── 3. Add blocking_task_id for explicit dependencies ─────────────────────
ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS blocking_task_id UUID REFERENCES tasks(task_id) ON DELETE SET NULL;

-- ── 4. Indexes ────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_tasks_source   ON tasks(user_id, source);
CREATE INDEX IF NOT EXISTS idx_tasks_cohort   ON tasks(cohort_id) WHERE cohort_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_blocking ON tasks(blocking_task_id) WHERE blocking_task_id IS NOT NULL;

-- ── 5. RLS: cohort members can view cohort tasks ──────────────────────────
-- Allow service_role to manage all tasks (already covered by BYPASSRLS)
-- Allow cohort members to read tasks that belong to their cohort
CREATE POLICY "Cohort members read cohort tasks"
  ON tasks FOR SELECT
  USING (
    cohort_id IS NOT NULL
    AND cohort_id IN (
      SELECT cohort_id FROM cohort_members WHERE user_id = auth.uid()
    )
  );
