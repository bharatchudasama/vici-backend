-- Migration: behavioral_profiles
-- Stores computed behavioral patterns per user.
-- Updated weekly by ProactiveSchedulerService (Sunday 06:00 UTC).

CREATE TABLE IF NOT EXISTS behavioral_profiles (
  user_id                  UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  preferred_hours          INTEGER[]   NOT NULL DEFAULT '{}',
  skip_hours               INTEGER[]   NOT NULL DEFAULT '{}',
  skip_days                INTEGER[]   NOT NULL DEFAULT '{}',
  high_energy_viable       BOOLEAN     NOT NULL DEFAULT true,
  avg_completion_day_offset FLOAT      NOT NULL DEFAULT 0,
  habit_streaks            JSONB       NOT NULL DEFAULT '{}',
  sample_size              INTEGER     NOT NULL DEFAULT 0,
  last_computed_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_synthesized_at      TIMESTAMPTZ
);

ALTER TABLE behavioral_profiles ENABLE ROW LEVEL SECURITY;

-- Service role bypass (used by all NestJS services)
CREATE POLICY "srole_bp" ON behavioral_profiles
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Users can read their own profile
CREATE POLICY "user_own_bp" ON behavioral_profiles
  FOR SELECT TO authenticated USING (user_id = auth.uid());
