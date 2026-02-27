-- ============================================================
-- Migration: add proper datetime scheduling to tasks
-- scheduled_at / scheduled_end_at = actual booked time slot
-- (optional — tasks without these are "do it when you get time")
-- ============================================================

ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS scheduled_at     TIMESTAMPTZ,  -- actual start: 2026-03-03T14:00:00Z
  ADD COLUMN IF NOT EXISTS scheduled_end_at TIMESTAMPTZ;  -- actual end:   2026-03-03T15:30:00Z

-- Index for calendar-view queries: "what's on my schedule for Monday?"
CREATE INDEX IF NOT EXISTS idx_tasks_scheduled
  ON tasks(user_id, scheduled_at)
  WHERE scheduled_at IS NOT NULL;
