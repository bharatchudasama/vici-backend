-- Migration: proactive_nudges
-- Deduplication table for scheduled nudge jobs (milestone_slipping, daily_brief, weekly_review).
-- Prevents the ProactiveSchedulerService from re-nudging the same user about the same item.

CREATE TABLE IF NOT EXISTS proactive_nudges (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  nudge_type     text NOT NULL,   -- 'milestone_slipping' | 'daily_brief' | 'weekly_review'
  reference_id   uuid,            -- milestone_id / goal_id / NULL for daily types
  sent_at        timestamptz NOT NULL DEFAULT now(),

  -- One nudge per user per type per reference per day (upsert uses this key)
  CONSTRAINT proactive_nudges_unique UNIQUE (user_id, nudge_type, reference_id)
);

CREATE INDEX IF NOT EXISTS idx_proactive_nudges_user ON proactive_nudges (user_id, nudge_type);

ALTER TABLE proactive_nudges ENABLE ROW LEVEL SECURITY;

-- Service role bypass (same pattern as every other table in this project)
CREATE POLICY "service_role_all" ON proactive_nudges
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);
