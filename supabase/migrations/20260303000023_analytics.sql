-- ============================================================
-- Day 19: Analytics + Growth Score
-- ============================================================

-- daily_analytics: one row per user per day, computed on-demand or by cron.
-- Stores a full snapshot so historical trends are cheap to query.
CREATE TABLE IF NOT EXISTS daily_analytics (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  date                 DATE NOT NULL,

  -- Activity counts for the day
  tasks_completed      INTEGER NOT NULL DEFAULT 0,
  tasks_planned        INTEGER NOT NULL DEFAULT 0,  -- tasks due that day (for completion rate)
  habits_logged        INTEGER NOT NULL DEFAULT 0,
  milestones_completed INTEGER NOT NULL DEFAULT 0,

  -- Skill snapshot (value at time of computation)
  skill_level_snapshot INTEGER NOT NULL DEFAULT 10 CHECK (skill_level_snapshot BETWEEN 0 AND 100),

  -- Streak: consecutive active days ending on this date
  active_streak_days   INTEGER NOT NULL DEFAULT 0,

  -- Composite growth score 0-100
  growth_score         NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (growth_score BETWEEN 0 AND 100),

  computed_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (user_id, date)
);

-- RLS: users can only see their own analytics
ALTER TABLE daily_analytics ENABLE ROW LEVEL SECURITY;

CREATE POLICY "users see own analytics" ON daily_analytics
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "service_role bypass analytics" ON daily_analytics
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

-- Indexes for efficient date-range queries
CREATE INDEX IF NOT EXISTS idx_daily_analytics_user_date
  ON daily_analytics (user_id, date DESC);

-- growth_snapshots view: 7-day rolling average for trend
CREATE OR REPLACE VIEW growth_trend AS
SELECT
  user_id,
  date,
  growth_score,
  AVG(growth_score) OVER (
    PARTITION BY user_id
    ORDER BY date
    ROWS BETWEEN 6 PRECEDING AND CURRENT ROW
  ) AS rolling_7day_avg
FROM daily_analytics;
