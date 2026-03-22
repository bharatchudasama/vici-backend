-- Migration: goal_velocity_snapshots
-- Daily velocity snapshots for every active goal.

CREATE TABLE IF NOT EXISTS goal_velocity_snapshots (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  goal_id              UUID        NOT NULL REFERENCES user_goals(id) ON DELETE CASCADE,
  snapshot_date        DATE        NOT NULL DEFAULT CURRENT_DATE,
  computed_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  scheduled_per_week   FLOAT       NOT NULL DEFAULT 0,
  actual_per_week      FLOAT       NOT NULL DEFAULT 0,
  pace_delta_percent   FLOAT       NOT NULL DEFAULT 0,
  milestones_remaining INTEGER     NOT NULL DEFAULT 0,
  weeks_remaining      FLOAT       NOT NULL DEFAULT 0,
  weeks_needed_at_pace FLOAT       NOT NULL DEFAULT 0,
  is_on_track          BOOLEAN     NOT NULL DEFAULT TRUE,
  days_ahead_or_behind FLOAT       NOT NULL DEFAULT 0,
  deadline_viable      BOOLEAN     NOT NULL DEFAULT TRUE,
  confidence_percent   FLOAT       NOT NULL DEFAULT 0,
  UNIQUE (goal_id, snapshot_date)
);

CREATE INDEX IF NOT EXISTS idx_velocity_user_goal
  ON goal_velocity_snapshots (user_id, goal_id, computed_at DESC);

ALTER TABLE goal_velocity_snapshots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "srole_gvs" ON goal_velocity_snapshots
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "user_own_gvs" ON goal_velocity_snapshots
  FOR SELECT TO authenticated USING (user_id = auth.uid());
