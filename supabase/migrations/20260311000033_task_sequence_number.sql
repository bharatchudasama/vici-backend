-- ============================================================
-- Migration: Add sequence_number to tasks for ordered execution
-- ============================================================
-- Tasks must execute in a fixed order (e.g. step 1 before step 2).
-- priority is for UX sorting only; sequence_number drives agent chain order.

ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS sequence_number INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_tasks_sequence
  ON tasks(goal_id, user_id, sequence_number ASC);
