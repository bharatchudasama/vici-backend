-- Migration: Agent-recommended tasks/habits
-- Tasks created by the agent with is_recommended=true appear in a Recommendations
-- inbox. User can accept (converts to normal active task) or reject (soft-dismiss).

ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS is_recommended BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS recommendation_dismissed_at TIMESTAMPTZ;

-- Widen the status CHECK to include CANCELLED (used when rejecting a recommendation)
ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_status_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_status_check
  CHECK (status IN ('TODO', 'IN_PROGRESS', 'BLOCKED', 'REVIEW', 'DONE', 'CANCELLED'));

-- Fast lookup for pending recommendations (used by badge count poll and recommendations panel)
CREATE INDEX IF NOT EXISTS idx_tasks_recommendations
  ON tasks(user_id, created_at DESC)
  WHERE is_recommended = TRUE
    AND status NOT IN ('CANCELLED', 'DONE')
    AND recommendation_dismissed_at IS NULL;

COMMENT ON COLUMN tasks.is_recommended IS 'True = agent-suggested, pending user accept/reject. False = active task.';
COMMENT ON COLUMN tasks.recommendation_dismissed_at IS 'Set when user rejects; status also set to CANCELLED.';
